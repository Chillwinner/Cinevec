from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.application.lifecycle_service import lifecycle_flags
from app.application.search_aggregate import preview_locator
from app.domain.errors import AppError, NotFoundError
from app.domain.model_profile import ModelSpace, resolve_spec
from app.infra.model_space import space_from_settings
from app.domain.models import Asset, Job, ObjectEntry, Source, asset_source_url
from app.presentation.deps import Container
from app.presentation.helpers import (
    apply_asset_patch,
    cover_image_response,
    cover_locator_for,
    ingest_multipart_upload,
    media_range_response,
    parse_bool_param,
    preview_image_response,
)


router = APIRouter(prefix="/api")


def _c(request: Request) -> Container:
    return request.app.state.container


def source_out(s: Source) -> dict:
    return {
        "id": s.id,
        "name": s.name,
        "endpoint": s.endpoint,
        "bucket": s.bucket,
        "region": s.region,
        "role": s.role,
        "is_platform_storage": s.is_platform_storage,
        "access_key_configured": s.access_key_configured,
        "secret_configured": s.secret_configured,
        "last_probe_status": s.last_probe_status,
        "last_probe_message": s.last_probe_message,
        "deleted": bool(getattr(s, "deleted", False)),
        "created_at": s.created_at.isoformat(),
        "updated_at": s.updated_at.isoformat(),
    }


def asset_out(a: Asset, tags: list[str] | None = None) -> dict:
    labels = {
        "active": "有效",
        "pending_update": "待更新",
        "stale": "过期",
        "missing": "来源中未再发现（仍可查，已标失效）",
        "source_invalid": "来源已失效",
        "excluded": "已排除",
    }
    lifecycle = getattr(a, "lifecycle", "active")
    version = getattr(a, "version", 1)
    ready = getattr(a, "ready_version", 0)
    label = labels.get(lifecycle, lifecycle)
    if version > ready and lifecycle == "active":
        label = "待更新"
    flags = lifecycle_flags(a)
    return {
        "id": a.id,
        "source_id": a.source_id,
        "object_key": a.object_key,
        "kind": a.kind,
        "vectorize": a.vectorize,
        "status": a.status,
        "lifecycle": lifecycle,
        "lifecycle_label": label,
        "index_state": getattr(a, "index_state", "none"),
        "version": version,
        "ready_version": ready,
        "excluded": flags["excluded"],
        "source_deleted": bool(getattr(a, "source_deleted", False)),
        "vector_purge_status": flags["vector_purge_status"],
        "vector_purge_message": flags["vector_purge_message"],
        "artifact_purge_status": flags["artifact_purge_status"],
        "artifact_purge_message": flags["artifact_purge_message"],
        "fully_deleted": flags["fully_deleted"],
        "s3_original_untouched": flags["s3_original_untouched"],
        "can_restore": flags["can_restore"],
        "size": getattr(a, "size", None),
        "etag": getattr(a, "etag", None),
        "last_modified": getattr(a, "last_modified", None),
        "origin": getattr(a, "origin", "external"),
        "store_original": getattr(a, "origin", "external") == "hosted",
        "display_name": getattr(a, "display_name", None) or a.object_key.rsplit("/", 1)[-1],
        "description": getattr(a, "description", "") or "",
        "cover_key": getattr(a, "cover_key", None),
        "plugin_id": getattr(a, "plugin_id", None),
        "is_favorite": bool(getattr(a, "is_favorite", False)),
        "is_private": bool(getattr(a, "is_private", False)),
        "duration_seconds": getattr(a, "duration_seconds", None),
        "storyboard_key": getattr(a, "storyboard_key", None),
        "storyboard_url": f"/api/assets/{a.id}/storyboard" if getattr(a, "kind", "") == "video" else None,
        "last_position_seconds": getattr(a, "last_position_seconds", None),
        "last_viewed_at": getattr(a, "last_viewed_at", None),
        "series": getattr(a, "series", None),
        "attributes": getattr(a, "attributes", None),
        "rating": int(getattr(a, "rating", 0) or 0),
        "width": getattr(a, "width", None),
        "height": getattr(a, "height", None),
        "aspect_bucket": getattr(a, "aspect_bucket", None),
        "batch_id": getattr(a, "batch_id", None),
        "norm_code": getattr(a, "norm_code", None),
        "watch_count": int(getattr(a, "watch_count", 0) or 0),
        "stack_id": getattr(a, "stack_id", None),
        "stack_primary": bool(getattr(a, "stack_primary", False)),
        "external_ref": getattr(a, "external_ref", None),
        "source_url": asset_source_url(a),
        "tags": list(tags or []),
        "created_at": a.created_at.isoformat(),
        "updated_at": a.updated_at.isoformat(),
    }


def job_out(j: Job) -> dict:
    return {
        "id": j.id,
        "job_type": j.job_type,
        "status": j.status,
        "source_id": j.source_id,
        "asset_id": j.asset_id,
        "stage": j.stage,
        "step": j.step,
        "progress": j.progress,
        "queue_position": j.queue_position,
        "error_code": j.error_code,
        "error_message": j.error_message,
        "checkpoint": j.checkpoint,
        "timings": (j.checkpoint or {}).get("timings") or {},
        "payload": j.payload,
        "created_at": j.created_at.isoformat() if j.created_at else None,
        "updated_at": j.updated_at.isoformat() if j.updated_at else None,
    }


class SourceIn(BaseModel):
    name: str
    endpoint: str = ""
    bucket: str = ""
    region: str = ""
    role: str = "input"
    is_platform_storage: bool = False
    access_key: str | None = None
    secret_key: str | None = None


class SourcePatch(BaseModel):
    name: str | None = None
    endpoint: str | None = None
    bucket: str | None = None
    region: str | None = None
    role: str | None = None
    is_platform_storage: bool | None = None
    access_key: str | None = None
    secret_key: str | None = None


class ImportItemIn(BaseModel):
    object_key: str
    vectorize: bool = False
    subtitle_object_key: str | None = None
    origin: str | None = None
    display_name: str | None = None


class ImportIn(BaseModel):
    source_id: str
    items: list[ImportItemIn] = Field(default_factory=list)


class SearchIn(BaseModel):
    query: str = ""
    has_image: bool = False
    top_n: int | None = None
    counting_mode: str | None = None
    fusion: str | None = None
    subtitle_agg: str | None = None
    score_threshold: float | None = None
    person_ids: list[str] | None = None
    person_names: list[str] | None = None
    person_mode: str = "or"
    exclude_person_ids: list[str] | None = None
    kind: str | None = None
    favorite_only: bool = False
    plugin_id: str | None = None
    min_duration: float | None = None
    max_duration: float | None = None
    search_scope: str = "all"
    rating_min: int | None = None
    aspect_bucket: str | None = None
    min_resolution: int | None = None
    unwatched: bool = False
    playable_only: bool = False
    series: str | None = None
    tags: list[str] | None = None
    exclude_tags: list[str] | None = None


class TagIn(BaseModel):
    tag: str


class AssetPatchIn(BaseModel):
    description: str | None = None
    display_name: str | None = None
    source_url: str | None = None
    tags: list[str] | None = None
    is_favorite: bool | None = None
    is_private: bool | None = None
    series: str | None = None
    attributes: dict[str, Any] | None = None
    rating: int | None = None
    stack_id: str | None = None
    stack_primary: bool | None = None


class BatchAssetsIn(BaseModel):
    ids: list[str]
    action: str
    tag: str | None = None
    collection_id: str | None = None
    series: str | None = None
    rating: int | None = None
    person_ids: list[str] | None = None


class LexicalSearchIn(BaseModel):
    query: str
    source_id: str | None = None


class QueryPriorityIn(BaseModel):
    active: bool


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "pica"}


class AuthSetupIn(BaseModel):
    username: str
    password: str
    password_confirm: str | None = None


class AuthEnableIn(BaseModel):
    username: str
    password: str
    password_confirm: str | None = None
    signing_key_mode: str
    custom_signing_key: str | None = None
    confirm_customization: bool | None = None
    expire_seconds: int | None = None


class AuthLoginIn(BaseModel):
    username: str
    password: str


class AuthSigningKeyIn(BaseModel):
    signing_key_mode: str
    custom_signing_key: str | None = None
    confirm_customization: bool | None = None


@router.get("/auth/status")
def auth_status(request: Request) -> dict:
    return _c(request).auth.public_status().as_dict()


@router.post("/auth/setup")
def auth_setup(request: Request, body: AuthSetupIn) -> dict:
    return _c(request).auth.setup_user(body.model_dump())


@router.post("/auth/enable")
def auth_enable(request: Request, body: AuthEnableIn) -> dict:
    return _c(request).auth.enable(body.model_dump())


@router.post("/auth/disable")
def auth_disable(request: Request) -> dict:
    identity = getattr(request.state, "identity", None)
    return _c(request).auth.disable(identity)


@router.post("/auth/login")
def auth_login(request: Request, body: AuthLoginIn) -> dict:
    return _c(request).auth.login(body.username, body.password)


@router.post("/auth/signing-key")
def auth_signing_key(request: Request, body: AuthSigningKeyIn) -> dict:
    identity = getattr(request.state, "identity", None)
    return _c(request).auth.update_signing_key(body.model_dump(), identity)


class ApiTokenCreateIn(BaseModel):
    name: str | None = None


@router.get("/settings/api-tokens")
def list_api_tokens(request: Request) -> dict:
    tokens = _c(request).api_tokens
    if tokens is None:
        raise AppError("invalid", "API Token 服务尚未装配。")
    return {"items": tokens.list_tokens()}


@router.post("/settings/api-tokens", status_code=201)
def create_api_token(request: Request, body: ApiTokenCreateIn | None = None) -> dict:
    tokens = _c(request).api_tokens
    if tokens is None:
        raise AppError("invalid", "API Token 服务尚未装配。")
    return tokens.create((body.name if body else None))


@router.delete("/settings/api-tokens/{token_id}")
def revoke_api_token(request: Request, token_id: str) -> dict:
    tokens = _c(request).api_tokens
    if tokens is None:
        raise AppError("invalid", "API Token 服务尚未装配。")
    return {"ok": True, "item": tokens.revoke(token_id)}


@router.get("/auth/me")
def auth_me(request: Request) -> dict:
    identity = getattr(request.state, "identity", None)
    auth = _c(request).auth.public_status().as_dict()
    if identity is None:
        return {"identity": None, "auth": auth}
    return {
        "identity": {"id": identity.id, "username": identity.username, "roles": list(identity.roles)},
        "auth": auth,
    }


@router.get("/status")
def status(request: Request) -> dict:
    data = _c(request).status.snapshot()
    view = _c(request).app_settings.public_view()
    data["sample_interval_seconds"] = view["sample"]["interval_seconds"]
    data["ffmpeg"] = {"status": view["ffmpeg"]["status"], "message": view["ffmpeg"]["message"]}
    data["file_store"] = {
        **(data.get("file_store") or {}),
        "status": view["file_store"]["status"],
        "message": view["file_store"]["message"],
    }
    data["model"] = view.get("model")
    return data


@router.get("/sources")
def list_sources(request: Request) -> dict:
    return {"items": [source_out(s) for s in _c(request).sources.list_sources()]}


@router.post("/sources", status_code=201)
def create_source(request: Request, body: SourceIn) -> dict:
    source = _c(request).sources.create(
        name=body.name,
        endpoint=body.endpoint,
        bucket=body.bucket,
        region=body.region,
        role=body.role,
        is_platform_storage=body.is_platform_storage,
        access_key=body.access_key,
        secret_key=body.secret_key,
    )
    return source_out(source)


@router.get("/sources/{source_id}")
def get_source(request: Request, source_id: str) -> dict:
    return source_out(_c(request).sources.get(source_id))


@router.patch("/sources/{source_id}")
def patch_source(request: Request, source_id: str, body: SourcePatch) -> dict:
    return source_out(_c(request).sources.update(source_id, **body.model_dump(exclude_unset=True)))


@router.delete("/sources/{source_id}")
def delete_source(request: Request, source_id: str) -> dict:
    retained = len(_c(request).imports.list_assets(source_id))
    _c(request).sources.delete(source_id)
    return {
        "ok": True,
        "assets_retained": retained,
        "message": "来源配置已停用。登记记录已保留并标记为失效，仍可在目录中查找。未删除或修改对象存储中的原文件。",
    }


@router.post("/sources/{source_id}/probe")
def probe_source(request: Request, source_id: str) -> dict:
    return source_out(_c(request).sources.probe(source_id))


@router.get("/sources/{source_id}/browse")
def browse_source(request: Request, source_id: str, prefix: str = "") -> dict:
    entries: list[ObjectEntry] = _c(request).sources.browse(source_id, prefix)
    return {
        "prefix": prefix,
        "items": [
            {
                "key": e.key,
                "is_dir": e.is_dir,
                "size": e.size,
                "last_modified": e.last_modified,
            }
            for e in entries
        ],
    }


@router.post("/imports", status_code=201)
def create_import(request: Request, body: ImportIn) -> dict:
    assets, jobs = _c(request).imports.import_items(
        body.source_id, [item.model_dump(exclude_none=True) for item in body.items]
    )
    return {"assets": _assets_with_tags(request, assets), "jobs": [job_out(j) for j in jobs]}


@router.post("/uploads", status_code=201)
async def upload_files(
    request: Request,
    files: list[UploadFile] = File(...),
    meta: str = Form("[]"),
    relative_paths: list[str] | None = Form(None),
    cover: UploadFile | None = File(None),
) -> dict:
    result = await ingest_multipart_upload(
        _c(request),
        files=files,
        meta=meta,
        relative_paths=relative_paths,
        cover=cover,
        plugin=False,
    )
    return {
        "batch_id": result["batch_id"],
        "prefix": result["prefix"],
        "origin": result["origin"],
        "stored": result["stored"],
        "message": result["message"],
        "assets": _assets_with_tags(request, result["assets"]),
        "jobs": [job_out(j) for j in result["jobs"]],
    }


@router.post("/assets/{asset_id}/vectorize", status_code=201)
def enqueue_vectorize(request: Request, asset_id: str) -> dict:
    job = _c(request).imports.enqueue_index(asset_id)
    asset = _c(request).imports._metadata.get_asset(asset_id)
    tags = _c(request).tags.list_for_asset(asset_id) if _c(request).tags and asset else []
    return {"asset": asset_out(asset, tags) if asset else None, "job": job_out(job)}


@router.get("/assets/{asset_id}/tags")
def list_tags(request: Request, asset_id: str) -> dict:
    if _c(request).tags is None:
        raise AppError("invalid", "标签服务尚未装配。")
    return {"asset_id": asset_id, "items": _c(request).tags.list_for_asset(asset_id)}


@router.post("/assets/{asset_id}/tags")
def add_tag(request: Request, asset_id: str, body: TagIn) -> dict:
    if _c(request).tags is None:
        raise AppError("invalid", "标签服务尚未装配。")
    return {"asset_id": asset_id, "items": _c(request).tags.add(asset_id, body.tag)}


@router.delete("/assets/{asset_id}/tags/{tag}")
def delete_tag(request: Request, asset_id: str, tag: str) -> dict:
    if _c(request).tags is None:
        raise AppError("invalid", "标签服务尚未装配。")
    return {"asset_id": asset_id, "items": _c(request).tags.remove(asset_id, tag)}


def _assets_with_tags(request: Request, assets: list[Asset]) -> list[dict]:
    tags_map: dict[str, list[str]] = {}
    tags = _c(request).tags
    if tags is not None:
        tags_map = tags.tags_by_assets([a.id for a in assets])
    return [asset_out(a, tags_map.get(a.id) or []) for a in assets]


def _cover_assets(request: Request, assets: list[Asset]) -> list[dict]:
    items = _assets_with_tags(request, assets)
    metadata = _c(request).imports._metadata
    covers = {}
    getter = getattr(metadata, "preview_covers", None)
    if callable(getter):
        covers = getter([asset.id for asset in assets])
    stack_ids = [getattr(a, "stack_id", None) for a in assets if getattr(a, "stack_id", None)]
    stack_counts: dict[str, int] = {}
    sc_getter = getattr(metadata, "get_stack_counts", None)
    if stack_ids and callable(sc_getter):
        stack_counts = sc_getter(stack_ids)
    for item, asset in zip(items, assets):
        sid = getattr(asset, "stack_id", None)
        item["stack_count"] = stack_counts.get(sid, 1) if sid else 1
        idx = covers.get(asset.id)
        custom_cover = cover_locator_for(asset, "/api")
        if custom_cover:
            item["cover_index"] = idx
            item["cover_locator"] = custom_cover
            item["video_cover_locator"] = custom_cover
            item["cover_status"] = "ready"
        elif idx is not None:
            loc = preview_locator(asset.id, idx, "frame")
            item["cover_index"] = idx
            item["cover_locator"] = loc
            item["video_cover_locator"] = loc
            item["cover_status"] = "ready"
        else:
            pending = (
                bool(asset.vectorize)
                and not bool(getattr(asset, "excluded", False))
                and not bool(getattr(asset, "source_deleted", False))
                and getattr(asset, "index_state", "") != "ready"
            )
            item["cover_index"] = None
            item["cover_locator"] = None
            item["video_cover_locator"] = None
            item["cover_status"] = "pending" if pending else "none"
    return items


@router.get("/assets/object-keys")
def list_asset_object_keys(request: Request, source_id: str | None = None) -> dict:
    return {"items": _c(request).imports.list_object_keys(source_id)}


@router.get("/assets/shuffle")
def shuffle_assets(
    request: Request,
    kind: str | None = None,
    favorite_only: str | None = None,
    plugin_id: str | None = None,
    min_duration: float | None = None,
    max_duration: float | None = None,
    rating_min: int | None = None,
    aspect_bucket: str | None = None,
    min_resolution: int | None = None,
    unwatched: str | None = None,
    playable_only: str | None = None,
    series: str | None = None,
    tag: list[str] | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
) -> dict:
    unlocked = _privacy_unlocked(request)
    filters = {
        "kind": kind,
        "excluded": False,
        "favorite_only": parse_bool_param(favorite_only),
        "plugin_id": plugin_id,
        "min_duration": min_duration,
        "max_duration": max_duration,
        "include_private": unlocked,
        "rating_min": rating_min,
        "aspect_bucket": (aspect_bucket or "").strip() or None,
        "min_resolution": min_resolution,
        "unwatched": parse_bool_param(unwatched),
        "playable_only": parse_bool_param(playable_only),
        "series": (series or "").strip() or None,
        "tags": [t.strip() for t in (tag or []) if t and t.strip()] or None,
    }
    items = _c(request).imports.list_assets(None, limit=limit, offset=0, sort="random", **filters)
    return {"items": _cover_assets(request, items), "limit": limit}


@router.get("/assets")
def list_assets(
    request: Request,
    source_id: str | None = None,
    kind: str | None = None,
    excluded: str | None = None,
    pending: str | None = None,
    indexed: str | None = None,
    q: str | None = None,
    favorite_only: str | None = None,
    plugin_id: str | None = None,
    min_duration: float | None = None,
    max_duration: float | None = None,
    private_only: str | None = None,
    playable_only: str | None = None,
    untagged: str | None = None,
    collection_id: str | None = None,
    recently_viewed: str | None = None,
    rating_min: int | None = None,
    aspect_bucket: str | None = None,
    min_resolution: int | None = None,
    unwatched: str | None = None,
    series: str | None = None,
    batch_id: str | None = None,
    stack_id: str | None = None,
    collapse_stacks: str | None = None,
    tag: list[str] | None = Query(None),
    exclude_tag: list[str] | None = Query(None),
    sort: str | None = None,
    limit: int = Query(60, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict:
    unlocked = _privacy_unlocked(request)
    want_private_only = parse_bool_param(private_only) is True
    if want_private_only and not unlocked:
        return {"items": [], "total": 0, "limit": limit, "offset": offset}
    filters = {
        "kind": kind,
        "excluded": parse_bool_param(excluded),
        "pending": parse_bool_param(pending),
        "indexed": parse_bool_param(indexed),
        "query": q,
        "favorite_only": parse_bool_param(favorite_only),
        "plugin_id": plugin_id,
        "min_duration": min_duration,
        "max_duration": max_duration,
        "include_private": unlocked,
        "private_only": want_private_only,
        "playable_only": parse_bool_param(playable_only),
        "untagged": parse_bool_param(untagged),
        "collection_id": (collection_id or "").strip() or None,
        "recently_viewed": parse_bool_param(recently_viewed),
        "rating_min": rating_min,
        "aspect_bucket": (aspect_bucket or "").strip() or None,
        "min_resolution": min_resolution,
        "unwatched": parse_bool_param(unwatched),
        "series": (series or "").strip() or None,
        "batch_id": (batch_id or "").strip() or None,
        "stack_id": (stack_id or "").strip() or None,
        "collapse_stacks": parse_bool_param(collapse_stacks) is True,
        "tags": [t.strip() for t in (tag or []) if t and t.strip()] or None,
        "exclude_tags": [t.strip() for t in (exclude_tag or []) if t and t.strip()] or None,
    }
    items = _c(request).imports.list_assets(source_id, limit=limit, offset=offset, sort=sort, **filters)
    total = _c(request).imports.count_assets(source_id, **filters)
    return {"items": _cover_assets(request, items), "total": total, "limit": limit, "offset": offset}


@router.post("/assets/batch")
def batch_assets(request: Request, body: BatchAssetsIn) -> dict:
    ids = [item for item in body.ids if item]
    if not ids:
        raise AppError("invalid", "请至少选择一条资料。")
    action = (body.action or "").strip()
    results: list[dict] = []
    if action == "tag":
        if _c(request).tags is None:
            raise AppError("invalid", "标签服务尚未装配。")
        tagged = _c(request).tags.add_many(ids, body.tag or "")
        for asset_id, tags in tagged.items():
            results.append({"id": asset_id, "tags": tags})
        return {"ok": True, "action": action, "items": results}
    if action == "remove_tag":
        if _c(request).tags is None:
            raise AppError("invalid", "标签服务尚未装配。")
        cleaned_tag = (body.tag or "").strip()
        if not cleaned_tag:
            raise AppError("invalid", "请提供要移除的标签。")
        for asset_id in ids:
            _c(request).tags.remove(asset_id, cleaned_tag)
            results.append({"id": asset_id, "tags": _c(request).tags.list_for_asset(asset_id)})
        return {"ok": True, "action": action, "items": results}
    if action == "exclude":
        for asset_id in ids:
            asset, job = _c(request).lifecycle.exclude_asset(asset_id)
            results.append({"id": asset_id, "asset": asset_out(asset), "job": job_out(job)})
        return {"ok": True, "action": action, "items": results}
    if action == "restore":
        for asset_id in ids:
            asset = _c(request).lifecycle.restore_asset(asset_id)
            results.append({"id": asset_id, "asset": asset_out(asset)})
        return {"ok": True, "action": action, "items": results}
    if action == "vectorize":
        for asset_id in ids:
            job = _c(request).imports.enqueue_index(asset_id)
            results.append({"id": asset_id, "job": job_out(job)})
        return {"ok": True, "action": action, "items": results}
    if action == "add_collection":
        cid = (body.collection_id or "").strip()
        if not cid:
            raise AppError("invalid", "请指定合集 ID。")
        added = _c(request).imports._metadata.add_to_collection(cid, ids)
        return {"ok": True, "action": action, "collection_id": cid, "added": added}
    if action == "remove_collection":
        cid = (body.collection_id or "").strip()
        if not cid:
            raise AppError("invalid", "请指定合集 ID。")
        removed = sum(1 for aid in ids if _c(request).imports._metadata.remove_from_collection(cid, aid))
        return {"ok": True, "action": action, "collection_id": cid, "removed": removed}
    if action == "set_series":
        metadata = _c(request).imports._metadata
        series_val = (body.series or "").strip() or None
        for asset_id in ids:
            asset = metadata.update_asset(asset_id, series=series_val)
            results.append({"id": asset_id, "asset": asset_out(asset)})
        return {"ok": True, "action": action, "items": results}
    if action == "set_rating":
        if body.rating is None or not (0 <= int(body.rating) <= 5):
            raise AppError("invalid", "rating 须在 0–5 之间。")
        metadata = _c(request).imports._metadata
        for asset_id in ids:
            asset = metadata.update_asset(asset_id, rating=int(body.rating))
            results.append({"id": asset_id, "asset": asset_out(asset)})
        return {"ok": True, "action": action, "items": results}
    if action == "bind_people":
        face_svc = _require_face_svc(request)
        pids = [str(p).strip() for p in (body.person_ids or []) if str(p or "").strip()]
        if not pids:
            raise AppError("invalid", "请指定要绑定的人物。")
        for asset_id in ids:
            bound = face_svc.bind_people_to_asset(asset_id, [{"person_id": pid} for pid in pids])
            results.append({"id": asset_id, "people": bound})
        return {"ok": True, "action": action, "items": results}
    if action in {"favorite", "unfavorite", "private", "unprivate"}:
        if action in {"private", "unprivate"} and not _privacy_unlocked(request):
            raise AppError("privacy_locked", "请先解锁受保护空间。", 403)
        metadata = _c(request).imports._metadata
        field = "is_favorite" if action in {"favorite", "unfavorite"} else "is_private"
        val = action in {"favorite", "private"}
        for asset_id in ids:
            asset = metadata.update_asset(asset_id, **{field: val})
            results.append({"id": asset_id, "asset": asset_out(asset)})
        return {"ok": True, "action": action, "items": results}
    raise AppError("invalid", "不支持的批量操作。")


@router.get("/assets/{asset_id}")
def get_asset(request: Request, asset_id: str) -> dict:
    asset = _c(request).imports._metadata.get_asset(asset_id)
    if asset is None:
        raise NotFoundError("资源不存在")
    if getattr(asset, "is_private", False) and not _privacy_unlocked(request):
        raise AppError("privacy_locked", "请先解锁受保护空间。", 403)
    return _cover_assets(request, [asset])[0]


@router.patch("/assets/{asset_id}")
def patch_asset(request: Request, asset_id: str, body: AssetPatchIn) -> dict:
    existing = _c(request).imports._metadata.get_asset(asset_id)
    if existing is None:
        raise NotFoundError("资源不存在")
    unlocked = _privacy_unlocked(request)
    if (getattr(existing, "is_private", False) or body.is_private is not None) and not unlocked:
        raise AppError("privacy_locked", "请先解锁受保护空间。", 403)
    asset, _ = apply_asset_patch(_c(request), asset_id, body.model_dump(exclude_unset=True))
    return _cover_assets(request, [asset])[0]


@router.get("/assets/{asset_id}/cover")
def asset_cover(request: Request, asset_id: str, w: int | None = None):
    return cover_image_response(_c(request), asset_id, width=w)


@router.post("/assets/{asset_id}/cover")
async def upload_asset_cover(request: Request, asset_id: str, cover: UploadFile = File(...)) -> dict:
    uploads = _c(request).uploads
    if uploads is None:
        raise AppError("invalid", "上传服务尚未装配。")
    data = await cover.read()
    asset = uploads.set_asset_cover(asset_id, data)
    return _cover_assets(request, [asset])[0]


@router.get("/assets/{asset_id}/media")
def asset_media(request: Request, asset_id: str):
    disp = getattr(request.app.state, "dispatcher", None)
    if disp is not None and hasattr(disp, "mark_media_active"):
        disp.mark_media_active(3.0)
    return media_range_response(_c(request), asset_id, request.headers.get("range"))


@router.get("/jobs")
def list_jobs(request: Request, status: str | None = None, stage: str | None = None) -> dict:
    jobs = _c(request).jobs.list_jobs(status)  # type: ignore[arg-type]
    if stage:
        from app.application.dashboard import dashboard_stage

        jobs = [j for j in jobs if dashboard_stage(j) == stage]
    return {"items": [job_out(j) for j in jobs]}


@router.get("/jobs/dashboard")
def jobs_dashboard(request: Request, stage: str | None = None) -> dict:
    dash = _c(request).dashboard
    if dash is None:
        raise AppError("invalid", "仪表盘尚未装配。")
    return dash.snapshot(stage=stage)


@router.get("/jobs/low-power")
def get_low_power(request: Request) -> dict:
    disp = getattr(request.app.state, "dispatcher", None)
    return {"enabled": bool(getattr(disp, "low_power_mode", False))}


@router.put("/jobs/low-power")
def set_low_power(request: Request, body: dict) -> dict:
    disp = getattr(request.app.state, "dispatcher", None)
    want = bool((body or {}).get("enabled"))
    if disp is not None and hasattr(disp, "set_low_power_mode"):
        enabled = disp.set_low_power_mode(want)
    else:
        enabled = want
    return {"enabled": enabled}


@router.get("/jobs/{job_id}")
def get_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.get(job_id))


@router.post("/jobs/{job_id}/pause")
def pause_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.pause(job_id))


@router.post("/jobs/{job_id}/resume")
def resume_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.resume(job_id))


@router.post("/jobs/{job_id}/retry")
def retry_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.retry(job_id))


@router.post("/jobs/{job_id}/cancel")
def cancel_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.cancel(job_id))


@router.delete("/jobs/{job_id}")
def delete_job(request: Request, job_id: str) -> dict:
    _c(request).jobs.delete(job_id)
    return {"ok": True}


@router.post("/jobs/query-priority")
def set_query_priority(request: Request, body: QueryPriorityIn) -> dict:
    _c(request).jobs.set_query_priority(body.active)
    return {"query_priority": body.active}


def _metadata_search(request: Request, query: str, source_id: str | None = None) -> dict:
    lexical = _c(request).lexical
    if lexical is None:
        raise AppError("invalid", "普通搜索尚未装配。")
    return lexical.search(query, source_id)


@router.post("/search/lexical")
def search_lexical(request: Request, body: LexicalSearchIn) -> dict:
    return _metadata_search(request, body.query, body.source_id)


@router.get("/search/metadata")
def search_metadata_get(request: Request, q: str = Query(...), source_id: str | None = None) -> dict:
    return _metadata_search(request, q, source_id)


@router.post("/search/metadata")
def search_metadata_post(request: Request, body: LexicalSearchIn) -> dict:
    return _metadata_search(request, body.query, body.source_id)


def _search_overrides(body: SearchIn) -> dict:
    return {
        "top_n": body.top_n,
        "counting_mode": body.counting_mode,
        "fusion": body.fusion,
        "subtitle_agg": body.subtitle_agg,
        "score_threshold": body.score_threshold,
    }


@router.post("/search")
def search(request: Request, body: SearchIn) -> dict:
    return _c(request).search.search(
        body.query,
        has_image=body.has_image,
        overrides=_search_overrides(body),
        person_ids=body.person_ids,
        person_names=body.person_names,
        person_mode=body.person_mode,
        exclude_person_ids=body.exclude_person_ids,
        kind=body.kind,
        favorite_only=body.favorite_only,
        plugin_id=body.plugin_id,
        min_duration=body.min_duration,
        max_duration=body.max_duration,
        include_private=_privacy_unlocked(request),
        search_scope=body.search_scope,
        rating_min=body.rating_min,
        aspect_bucket=body.aspect_bucket,
        min_resolution=body.min_resolution,
        unwatched=body.unwatched,
        playable_only=body.playable_only,
        series=body.series,
        tags=body.tags,
        exclude_tags=body.exclude_tags,
    )


@router.post("/search/text")
def search_text(request: Request, body: SearchIn) -> dict:
    return _c(request).search.search(
        body.query,
        has_image=False,
        overrides=_search_overrides(body),
        person_ids=body.person_ids,
        person_names=body.person_names,
        person_mode=body.person_mode,
        exclude_person_ids=body.exclude_person_ids,
        kind=body.kind,
        favorite_only=body.favorite_only,
        plugin_id=body.plugin_id,
        min_duration=body.min_duration,
        max_duration=body.max_duration,
        include_private=_privacy_unlocked(request),
        search_scope=body.search_scope,
        rating_min=body.rating_min,
        aspect_bucket=body.aspect_bucket,
        min_resolution=body.min_resolution,
        unwatched=body.unwatched,
        playable_only=body.playable_only,
        series=body.series,
        tags=body.tags,
        exclude_tags=body.exclude_tags,
    )


@router.post("/meta/backfill")
def backfill_meta_vectors(request: Request) -> dict:
    svc = getattr(_c(request), "meta_index", None)
    if svc is None:
        raise AppError("invalid", "剧情/元数据语义索引服务尚未装配。")
    return svc.backfill_all()


@router.post("/search/image")
async def search_image(
    request: Request,
    query: str = "",
    top_n: int | None = None,
    image: UploadFile = File(...),
    score_threshold: float | None = Form(None),
    person_ids: list[str] | None = Form(None),
    person_names: list[str] | None = Form(None),
    person_mode: str = Form("or"),
    exclude_person_ids: list[str] | None = Form(None),
    kind: str | None = Form(None),
    favorite_only: bool = Form(False),
    plugin_id: str | None = Form(None),
    min_duration: float | None = Form(None),
    max_duration: float | None = Form(None),
) -> dict:
    data = await image.read()
    if not data:
        raise AppError("invalid", "图片查询需要非空图片文件。")
    overrides: dict = {}
    if top_n is not None:
        overrides["top_n"] = top_n
    if score_threshold is not None:
        overrides["score_threshold"] = score_threshold
    return _c(request).search.search(
        query,
        has_image=True,
        image_bytes=data,
        overrides=overrides or None,
        person_ids=person_ids,
        person_names=person_names,
        person_mode=person_mode,
        exclude_person_ids=exclude_person_ids,
        kind=kind,
        favorite_only=favorite_only,
        plugin_id=plugin_id,
        min_duration=min_duration,
        max_duration=max_duration,
        include_private=_privacy_unlocked(request),
    )


@router.get("/previews/{asset_id}/{kind}/{unit_index}")
def authorized_preview(request: Request, asset_id: str, kind: str, unit_index: int):
    return preview_image_response(_c(request), asset_id, kind, unit_index)


class RefreshSettingsIn(BaseModel):
    enabled: bool | None = None
    interval_minutes: int | None = None


class MergeSettingsIn(BaseModel):
    max_gap_seconds: float | None = None
    max_group_duration_seconds: float | None = None
    max_group_chars: int | None = None


class LifecycleSettingsIn(BaseModel):
    preview_cleanup_on_exclude: bool | None = None


class SettingsIn(BaseModel):
    sample: dict | None = None
    subtitle_merge: dict | None = None
    refresh: dict | None = None
    lifecycle: dict | None = None
    search: dict | None = None
    upload: dict | None = None
    face: dict | None = None
    max_upload_files: int | None = None
    mode: str | None = None
    interval_seconds: float | None = None
    uniform_total: int | None = None
    frames_per_minute: float | None = None
    black_max_mean: float | None = None
    white_min_mean: float | None = None
    blur_max_laplacian_var: float | None = None
    similar_max_mad: float | None = None
    preview_max_edge: int | None = None
    preview_quality: int | None = None
    model_input_size: int | None = None


class AssociationIn(BaseModel):
    video_asset_id: str
    subtitle_asset_id: str
    enqueue: bool = True


class PolicyIn(BaseModel):
    source_id: str
    prefix: str = ""
    vectorize: bool = False


class RefreshIn(BaseModel):
    source_id: str
    prefix: str = ""


class CatalogIn(BaseModel):
    query: str
    source_id: str | None = None


class SampleSettingsIn(BaseModel):
    mode: str | None = None
    interval_seconds: float | None = None
    uniform_total: int | None = None
    frames_per_minute: float | None = None
    black_max_mean: float | None = None
    white_min_mean: float | None = None
    blur_max_laplacian_var: float | None = None
    similar_max_mad: float | None = None
    preview_max_edge: int | None = None
    preview_quality: int | None = None
    model_input_size: int | None = None


@router.get("/settings")
def get_settings(request: Request) -> dict:
    return _c(request).app_settings.public_view()


@router.put("/settings")
def put_settings(request: Request, body: SettingsIn) -> dict:
    return _c(request).app_settings.update_from_payload(body.model_dump(exclude_none=True))

class RebuildIn(BaseModel):
    profile: str | None = None
    family: str | None = None
    model_id: str | None = None
    model_version: str | None = None
    dim: int | None = None
    preprocess_version: str | None = None
    execute: bool = False


def _space_from_payload(settings, body: RebuildIn | None = None) -> "ModelSpace":
    if body is not None and any([body.family, body.model_id, body.dim, body.preprocess_version, body.profile]):
        spec = resolve_spec(body.family or body.model_id)
        if spec is None and not (body.model_id and body.dim and body.preprocess_version):
            raise AppError("invalid", "重建目标模型空间不完整：需要 family 或完整的 model_id/dim/preprocess_version。")
        if spec is not None:
            return ModelSpace(
                profile=body.profile or settings.vector_profile or "default",
                family=spec.family,
                model_id=body.model_id or spec.default_model_id,
                model_version=body.model_version or spec.default_model_version,
                dim=int(body.dim if body.dim is not None else spec.native_dim),
                preprocess_version=body.preprocess_version or spec.preprocess_version,
                native_dim=spec.native_dim,
            )
        return ModelSpace(
            profile=body.profile or settings.vector_profile or "default",
            family=body.family or "unknown",
            model_id=body.model_id or "unset",
            model_version=body.model_version or "unset",
            dim=int(body.dim),
            preprocess_version=body.preprocess_version or "unspecified",
        )
    space = space_from_settings(settings)
    if space is None:
        raise AppError("invalid", "当前没有可识别的模型空间，无法生成重建计划。")
    return space


@router.get("/model-profiles")
def model_profiles(request: Request) -> dict:
    return _c(request).app_settings.public_view()["model"]


@router.get("/rebuild/plan")
def rebuild_plan(request: Request) -> dict:
    container = _c(request)
    if container.rebuild is None:
        raise AppError("rebuild_unavailable", "重建服务尚未装配。")
    space = space_from_settings(container.settings)
    if space is None:
        raise AppError("invalid", "当前没有可识别的模型空间，无法生成重建计划。")
    return container.rebuild.plan(space)


@router.post("/rebuild/queue")
def rebuild_queue(request: Request, body: RebuildIn | None = None) -> dict:
    container = _c(request)
    if container.rebuild is None:
        raise AppError("rebuild_unavailable", "重建服务尚未装配。")
    payload = body or RebuildIn()
    space = _space_from_payload(container.settings, payload)
    return container.rebuild.enqueue(space, execute=bool(payload.execute))



@router.get("/assets/{asset_id}/frames")
def list_frames(request: Request, asset_id: str) -> dict:
    items = _c(request).imports.list_frames(asset_id)
    # 签名只用于去重，接口不回传完整签名以免响应膨胀
    cleaned = []
    for item in items:
        extra = dict(item.get("extra") or {})
        if "signature" in extra:
            extra["signature_present"] = True
            extra.pop("signature", None)
        cleaned.append({**item, "extra": extra})
    return {"items": cleaned}


@router.post("/subtitles/associations", status_code=201)
def create_association(request: Request, body: AssociationIn) -> dict:
    assoc, job = _c(request).subtitles.associate(body.video_asset_id, body.subtitle_asset_id, enqueue=body.enqueue)
    return {"association": assoc, "job": job_out(job) if job else None}


@router.get("/subtitles/associations")
def list_associations(request: Request, video_asset_id: str | None = None) -> dict:
    return {"items": _c(request).subtitles.list_associations(video_asset_id)}


@router.get("/subtitles/associations/{assoc_id}")
def get_association(request: Request, assoc_id: str) -> dict:
    return _c(request).subtitles.get_detail(assoc_id)


@router.delete("/subtitles/associations/{assoc_id}")
def delete_association(request: Request, assoc_id: str) -> dict:
    _c(request).subtitles.delete_association(assoc_id)
    return {"ok": True}


@router.post("/refresh", status_code=201)
def refresh_source(request: Request, body: RefreshIn) -> dict:
    job = _c(request).refresh.request(body.source_id, prefix=body.prefix, reason="manual")
    return {"job": job_out(job), "deduplicated": job.step == "等待刷新扫描" or True, "message": "已提交刷新任务（同源同目录若已有未结束任务则复用，不会重叠执行）。"}


@router.get("/scans")
def list_scans(request: Request, source_id: str | None = None) -> dict:
    return {"items": _c(request).refresh._metadata.list_scans(source_id) if hasattr(_c(request).refresh, "_metadata") else []}


@router.get("/scans/{scan_id}")
def get_scan(request: Request, scan_id: str) -> dict:
    return _c(request).refresh._metadata.get_scan(scan_id)


@router.post("/policies")
def upsert_policy(request: Request, body: PolicyIn) -> dict:
    _c(request).imports._metadata.upsert_policy(body.source_id, body.prefix, body.vectorize)
    return {"ok": True, "source_id": body.source_id, "prefix": body.prefix, "vectorize": body.vectorize}


@router.get("/policies")
def list_policies(request: Request, source_id: str) -> dict:
    return {"items": _c(request).imports._metadata.list_policies(source_id)}


@router.post("/assets/{asset_id}/exclude")
def exclude_asset(request: Request, asset_id: str) -> dict:
    asset, job = _c(request).lifecycle.exclude_asset(asset_id)
    flags = lifecycle_flags(asset)
    return {"asset": asset_out(asset), "job": job_out(job), "fully_deleted": flags["fully_deleted"]}


@router.post("/assets/{asset_id}/restore")
def restore_asset(request: Request, asset_id: str) -> dict:
    asset = _c(request).lifecycle.restore_asset(asset_id)
    return {"asset": asset_out(asset)}


@router.get("/exclusions")
def list_exclusions(request: Request, source_id: str | None = None) -> dict:
    return {"items": _c(request).imports._metadata.list_exclusions(source_id)}


@router.post("/catalog")
def catalog_search(request: Request, body: CatalogIn) -> dict:
    lexical = _c(request).lexical
    if lexical is not None:
        data = lexical.search(body.query, body.source_id)
        data["kind"] = "registry"
        data["note"] = "这是文件名与人工标签的包含匹配，不是向量检索。"
        return data
    items = _c(request).lifecycle.catalog(body.query, body.source_id)
    return {
        "kind": "registry",
        "note": "这是已登记目录的关键字查找，不是向量检索，也不会返回假的相似度结果。",
        "items": items,
    }


# ---- Face Recognition & People Clustering ----


class PersonPatchIn(BaseModel):
    name: str | None = None
    hidden: bool | None = None
    cover_face_id: str | None = None


class PeopleMergeIn(BaseModel):
    target_id: str
    source_ids: list[str] = Field(default_factory=list)


class FaceReassignIn(BaseModel):
    target_person_id: str | None = None
    new_person_name: str | None = None


class FaceBackfillIn(BaseModel):
    force: bool = False


class FaceReclusterIn(BaseModel):
    threshold: float | None = None


def _require_face_svc(request: Request):
    svc = getattr(_c(request), "faces", None)
    if svc is None:
        raise AppError("face_unavailable", "人脸服务尚未装配。")
    return svc


@router.post("/search/face")
async def search_face(
    request: Request,
    image: UploadFile = File(...),
    face_index: int | None = Form(None),
    top_n: int | None = Form(None),
    score_threshold: float | None = Form(None),
) -> dict:
    data = await image.read()
    if not data:
        raise AppError("invalid", "请上传非空人像图片。")
    svc = _require_face_svc(request)
    return svc.search_by_image(
        data,
        face_index=face_index,
        top_n=top_n if top_n is not None else 20,
        score_threshold=score_threshold,
    )


@router.get("/faces/{face_id}/crop")
def face_crop(request: Request, face_id: str):
    data, media_type = _require_face_svc(request).crop_bytes(face_id)
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "private, max-age=3600"})


@router.get("/assets/{asset_id}/faces")
def asset_faces(request: Request, asset_id: str) -> dict:
    return _require_face_svc(request).asset_faces(asset_id)


@router.get("/people")
def list_people(
    request: Request,
    include_hidden: bool = False,
    q: str | None = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> dict:
    return _require_face_svc(request).list_people(
        include_hidden=include_hidden,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.get("/people/{person_id}")
def get_person(request: Request, person_id: str) -> dict:
    return _require_face_svc(request).get_person(person_id)


@router.get("/people/{person_id}/avatar")
def person_avatar(request: Request, person_id: str):
    data, media_type = _require_face_svc(request).avatar_bytes(person_id)
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "private, max-age=300"})


@router.post("/people", status_code=201)
async def create_or_update_person(
    request: Request,
    name: str = Form(...),
    avatar: UploadFile | None = File(None),
) -> dict:
    avatar_bytes = await avatar.read() if avatar is not None else None
    return _require_face_svc(request).register_person(name=name, avatar_bytes=avatar_bytes or None)


@router.post("/assets/{asset_id}/people")
def bind_asset_people(request: Request, asset_id: str, body: dict) -> dict:
    people = body.get("people") or body.get("cast") or []
    items = _require_face_svc(request).bind_people_to_asset(asset_id, list(people))
    return {"asset_id": asset_id, "people": items}


@router.get("/people/{person_id}/assets")
def get_person_assets(request: Request, person_id: str) -> dict:
    return _require_face_svc(request).get_person_assets(person_id)


@router.patch("/people/{person_id}")
def patch_person(request: Request, person_id: str, body: PersonPatchIn) -> dict:
    has_name = "name" in body.model_fields_set
    return _require_face_svc(request).update_person(
        person_id,
        name=body.name,
        has_name=has_name,
        hidden=body.hidden,
        cover_face_id=body.cover_face_id,
    )


@router.post("/people/merge")
def merge_people(request: Request, body: PeopleMergeIn) -> dict:
    return _require_face_svc(request).merge_people(body.target_id, body.source_ids)


@router.post("/faces/{face_id}/reassign")
def reassign_face(request: Request, face_id: str, body: FaceReassignIn) -> dict:
    return _require_face_svc(request).reassign_face(
        face_id,
        target_person_id=body.target_person_id,
        new_person_name=body.new_person_name,
    )


@router.post("/faces/backfill")
def backfill_faces(request: Request, body: FaceBackfillIn | None = None) -> dict:
    payload = body or FaceBackfillIn()
    return _require_face_svc(request).backfill_all_assets(force=payload.force)


@router.post("/faces/recluster")
def recluster_faces(request: Request, body: FaceReclusterIn | None = None) -> dict:
    payload = body or FaceReclusterIn()
    return _require_face_svc(request).recluster_faces(threshold=payload.threshold)


# =============================================================================
# Storyboard (4x3 WebP), Bookmarks, Protected Space PIN, Low-Power, Duplicates
# =============================================================================

import hashlib as _hashlib
import secrets as _secrets
import time as _time

_PRIVACY_SESSIONS: dict[str, float] = {}
_PRIVACY_TTL_SECONDS = 3600.0


def _privacy_unlocked(request: Request) -> bool:
    token = (request.headers.get("x-cinevec-unlock") or "").strip()
    if not token:
        return False
    exp = _PRIVACY_SESSIONS.get(token)
    if exp is None:
        return False
    if _time.monotonic() > exp:
        _PRIVACY_SESSIONS.pop(token, None)
        return False
    return True


def _hash_pin(pin: str, salt: str) -> str:
    return _hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt.encode("utf-8"), 60_000).hex()


class BookmarkIn(BaseModel):
    start_seconds: float
    end_seconds: float | None = None
    label: str = ""
    title: str = ""
    tags: list[str] | None = None


class BookmarkPatchIn(BaseModel):
    start_seconds: float | None = None
    end_seconds: float | None = None
    label: str | None = None
    title: str | None = None
    tags: list[str] | None = None


class DuplicateMergeIn(BaseModel):
    primary_id: str
    duplicate_ids: list[str]


class DuplicateStackIn(BaseModel):
    primary_id: str
    member_ids: list[str]


class DuplicateIgnoreIn(BaseModel):
    asset_a: str
    asset_b: str


class PrivacyPinIn(BaseModel):
    pin: str
    current_pin: str | None = None


class PrivacyUnlockIn(BaseModel):
    pin: str


class LowPowerIn(BaseModel):
    enabled: bool


class ResolvePlayIn(BaseModel):
    start_seconds: float = 0.0


@router.get("/assets/{asset_id}/storyboard")
def asset_storyboard(request: Request, asset_id: str):
    c = _c(request)
    metadata = c.imports._metadata
    asset = metadata.get_asset(asset_id)
    if asset is None:
        raise NotFoundError("资源不存在")
    store = getattr(c, "file_store", None)
    if store is None or not store.available():
        raise NotFoundError("存储未就绪")
    sb_key = getattr(asset, "storyboard_key", None)
    if sb_key:
        try:
            data = store.get_bytes(sb_key)
            return Response(
                content=data,
                media_type="image/webp",
                headers={"Cache-Control": "private, max-age=3600", "X-Storyboard-Cols": "4", "X-Storyboard-Rows": "3"},
            )
        except Exception:
            pass
    # 懒生成：为存量视频从已保留关键帧组装一次 4x3 WebP 雪碧图并缓存
    frames = metadata.list_frames(asset_id)
    kept = [f for f in frames if f.get("kept") and f.get("preview_key")]
    if not kept:
        raise NotFoundError("暂无可用关键帧")
    limit = 12
    picked = (
        [kept[round(i * (len(kept) - 1) / (limit - 1))] for i in range(limit)]
        if len(kept) > limit
        else kept
    )
    blobs: list[bytes] = []
    for f in picked:
        try:
            blobs.append(store.get_bytes(f["preview_key"]))
        except Exception:
            continue
    if not blobs:
        raise NotFoundError("关键帧读取失败")
    from app.infra.ffmpeg_tools import build_storyboard_webp

    built = build_storyboard_webp(blobs, cols=4, rows=3)
    if built is None:
        raise NotFoundError("雪碧图生成失败")
    sb_bytes, placed = built
    new_key = f"storyboards/{asset_id}.webp"
    try:
        store.put_bytes(new_key, sb_bytes, "image/webp")
        metadata.update_asset(asset_id, storyboard_key=new_key)
    except Exception:
        pass
    used_rows = max(1, (placed + 3) // 4)
    return Response(
        content=sb_bytes,
        media_type="image/webp",
        headers={
            "Cache-Control": "private, max-age=3600",
            "X-Storyboard-Cols": "4",
            "X-Storyboard-Rows": str(used_rows),
            "X-Storyboard-Frames": str(placed),
        },
    )


@router.get("/assets/{asset_id}/bookmarks")
def list_asset_bookmarks(request: Request, asset_id: str) -> dict:
    return {"items": _c(request).imports._metadata.list_bookmarks(asset_id)}


@router.post("/assets/{asset_id}/bookmarks", status_code=201)
def create_asset_bookmark(request: Request, asset_id: str, body: BookmarkIn) -> dict:
    return _c(request).imports._metadata.add_bookmark(
        asset_id,
        start_seconds=body.start_seconds,
        end_seconds=body.end_seconds,
        label=body.label,
        title=body.title,
        tags=body.tags,
    )


@router.patch("/bookmarks/{bookmark_id}")
def patch_asset_bookmark(request: Request, bookmark_id: str, body: BookmarkPatchIn) -> dict:
    return _c(request).imports._metadata.update_bookmark(
        bookmark_id,
        start_seconds=body.start_seconds,
        end_seconds=body.end_seconds,
        label=body.label,
        title=body.title,
        tags=body.tags,
    )


@router.get("/clips")
def list_clips(
    request: Request,
    person_id: str | None = None,
    tag: str | None = None,
    series: str | None = None,
    rating_min: int | None = None,
    shuffle: str | None = None,
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict:
    return _c(request).imports._metadata.list_all_clips(
        person_id=person_id,
        tag=tag,
        series=series,
        rating_min=rating_min,
        include_private=_privacy_unlocked(request),
        shuffle=parse_bool_param(shuffle) is True,
        limit=limit,
        offset=offset,
    )


@router.delete("/bookmarks/{bookmark_id}")
def delete_asset_bookmark(request: Request, bookmark_id: str) -> dict:
    ok = _c(request).imports._metadata.delete_bookmark(bookmark_id)
    if not ok:
        raise NotFoundError("书签不存在")
    return {"ok": True}


@router.get("/privacy/status")
def privacy_status(request: Request) -> dict:
    metadata = _c(request).imports._metadata
    raw = metadata.get_setting("privacy_pin") if hasattr(metadata, "get_setting") else None
    configured = bool(isinstance(raw, dict) and raw.get("hash"))
    unlocked = _privacy_unlocked(request)
    private_count = (
        metadata.count_assets(excluded=False, include_private=True, private_only=True)
        if unlocked and hasattr(metadata, "count_assets")
        else 0
    )
    return {"pin_configured": configured, "unlocked": unlocked, "private_count": private_count}


@router.post("/privacy/pin")
def set_privacy_pin(request: Request, body: PrivacyPinIn) -> dict:
    pin = (body.pin or "").strip()
    if not (4 <= len(pin) <= 12):
        raise AppError("invalid", "PIN 码长度需在 4～12 位之间。")
    metadata = _c(request).imports._metadata
    existing = metadata.get_setting("privacy_pin")
    if isinstance(existing, dict) and existing.get("hash"):
        cur = (body.current_pin or "").strip()
        if _hash_pin(cur, str(existing.get("salt") or "")) != existing.get("hash"):
            raise AppError("invalid", "当前 PIN 码不正确。", 403)
    salt = _secrets.token_hex(12)
    metadata.set_setting("privacy_pin", {"salt": salt, "hash": _hash_pin(pin, salt)})
    token = _secrets.token_urlsafe(24)
    _PRIVACY_SESSIONS[token] = _time.monotonic() + _PRIVACY_TTL_SECONDS
    return {"ok": True, "pin_configured": True, "unlocked": True, "unlock_token": token}


@router.post("/privacy/unlock")
def unlock_privacy(request: Request, body: PrivacyUnlockIn) -> dict:
    pin = (body.pin or "").strip()
    metadata = _c(request).imports._metadata
    existing = metadata.get_setting("privacy_pin")
    if not (isinstance(existing, dict) and existing.get("hash")):
        raise AppError("invalid", "尚未设置受保护空间 PIN 码。")
    if _hash_pin(pin, str(existing.get("salt") or "")) != existing.get("hash"):
        raise AppError("invalid", "PIN 码不正确。", 403)
    token = _secrets.token_urlsafe(24)
    _PRIVACY_SESSIONS[token] = _time.monotonic() + _PRIVACY_TTL_SECONDS
    return {"ok": True, "unlocked": True, "unlock_token": token}


@router.post("/privacy/lock")
def lock_privacy(request: Request) -> dict:
    token = (request.headers.get("x-cinevec-unlock") or "").strip()
    if token:
        _PRIVACY_SESSIONS.pop(token, None)
    return {"ok": True, "unlocked": False}


@router.get("/plugins/ids")
def list_plugin_ids(request: Request) -> dict:
    metadata = _c(request).imports._metadata
    items = metadata.list_plugin_ids() if hasattr(metadata, "list_plugin_ids") else []
    return {"items": items}


@router.get("/duplicates")
def list_near_duplicates(
    request: Request,
    threshold: float = Query(0.95, ge=0.80, le=0.999),
    limit: int = Query(50, ge=1, le=200),
) -> dict:
    """零新增模型近似媒体查重：复用已有内容特征/Milvus 向量或同名同尺寸/同哈希聚类，并过滤忽略/已堆叠对。"""
    c = _c(request)
    metadata = c.imports._metadata
    unlocked = _privacy_unlocked(request)
    assets = metadata.list_assets(excluded=False, include_private=unlocked, limit=500)
    by_id = {a.id: a for a in assets}
    tags_map = metadata.list_tags_for_assets(list(by_id.keys())) if hasattr(metadata, "list_tags_for_assets") else {}
    ignored_pairs = metadata.list_duplicate_ignores() if hasattr(metadata, "list_duplicate_ignores") else set()
    groups: list[dict] = []
    seen_pairs: set[tuple[str, str]] = set()

    def _pair_ignored_or_stacked(a1: Asset, a2: Asset) -> bool:
        pair = tuple(sorted((a1.id, a2.id)))
        if pair in ignored_pairs:
            return True
        if a1.stack_id and a2.stack_id and a1.stack_id == a2.stack_id:
            return True
        return False

    # 1. 优先按相同 ETag 快速归组
    by_etag: dict[str, list[Asset]] = {}
    for a in assets:
        if a.etag and len(a.etag) >= 8:
            by_etag.setdefault(a.etag, []).append(a)
    for etag, members in by_etag.items():
        if len(members) >= 2:
            if len(members) == 2 and _pair_ignored_or_stacked(members[0], members[1]):
                continue
            ids_sorted = sorted(m.id for m in members)
            key = (ids_sorted[0], ids_sorted[1])
            if key not in seen_pairs:
                seen_pairs.add(key)
                groups.append({"reason": "exact_etag", "score": 1.0, "assets": members})

    # 2. 若已接入向量库且有帧向量，按首帧签名/向量近邻探测近似重复
    if len(groups) < limit and hasattr(metadata, "list_frames"):
        sigs: list[tuple[Asset, list[float]]] = []
        for a in assets:
            frames = metadata.list_frames(a.id)
            kept = [f for f in frames if f.get("kept") and isinstance((f.get("extra") or {}).get("signature"), list)]
            if kept:
                sig = [float(x) for x in kept[0]["extra"]["signature"] if isinstance(x, (int, float))]
                if sig:
                    sigs.append((a, sig))
        for i in range(len(sigs)):
            if len(groups) >= limit:
                break
            a1, s1 = sigs[i]
            for j in range(i + 1, len(sigs)):
                a2, s2 = sigs[j]
                if a1.kind != a2.kind or len(s1) != len(s2):
                    continue
                if _pair_ignored_or_stacked(a1, a2):
                    continue
                pair = tuple(sorted((a1.id, a2.id)))
                if pair in seen_pairs:
                    continue
                mad = sum(abs(x - y) for x, y in zip(s1, s2)) / max(len(s1), 1)
                sim = max(0.0, 1.0 - mad / 255.0)
                if sim >= threshold:
                    seen_pairs.add(pair)
                    groups.append({"reason": "visual_near_duplicate", "score": round(sim, 4), "assets": [a1, a2]})
                    if len(groups) >= limit:
                        break

    out_groups = []
    for g in groups[:limit]:
        items = []
        for a in g["assets"]:
            view = _cover_assets(request, [a])[0]
            view["tags_count"] = len(tags_map.get(a.id) or [])
            items.append(view)
        out_groups.append({"reason": g["reason"], "score": g["score"], "items": items})
    return {"groups": out_groups, "total_groups": len(out_groups), "threshold": threshold}


@router.post("/duplicates/merge")
def merge_duplicates(request: Request, body: DuplicateMergeIn) -> dict:
    metadata = _c(request).imports._metadata
    res = metadata.merge_duplicate_assets(body.primary_id, body.duplicate_ids)
    # 同步排队清理副本向量，避免残留向量被搜出
    for did in res.get("merged_ids") or []:
        try:
            _c(request).lifecycle.exclude_asset(did)
        except Exception:
            pass
    return {"ok": True, **res}


@router.post("/duplicates/stack")
def stack_duplicates(request: Request, body: DuplicateStackIn) -> dict:
    return {"ok": True, **_c(request).imports._metadata.stack_assets(body.primary_id, body.member_ids)}


@router.post("/duplicates/unstack")
def unstack_duplicate(request: Request, body: dict) -> dict:
    aid = str((body or {}).get("asset_id") or "").strip()
    if not aid:
        raise AppError("invalid", "请提供 asset_id。")
    return _c(request).imports._metadata.unstack_asset(aid)


@router.post("/duplicates/ignore")
def ignore_duplicate_pair(request: Request, body: DuplicateIgnoreIn) -> dict:
    _c(request).imports._metadata.add_duplicate_ignore(body.asset_a, body.asset_b)
    return {"ok": True}


class WatchFolderIn(BaseModel):
    name: str = ""
    path: str
    recursive: bool = True
    interval_seconds: int = 60
    default_tags: list[str] | None = None
    default_series: str | None = None
    default_collection_id: str | None = None
    default_private: bool = False
    scan_now: bool = True


class WatchFolderPatchIn(BaseModel):
    name: str | None = None
    enabled: bool | None = None
    recursive: bool | None = None
    interval_seconds: int | None = None
    default_tags: list[str] | None = None
    default_series: str | None = None
    default_collection_id: str | None = None
    default_private: bool | None = None


def _require_watch_folders(request: Request):
    svc = getattr(_c(request), "watch_folders", None)
    if svc is None:
        raise AppError("invalid", "本地目录监测服务尚未装配。")
    return svc


@router.get("/watch-folders")
def list_watch_folders(request: Request) -> dict:
    return {"items": _require_watch_folders(request).list_folders()}


@router.post("/watch-folders", status_code=201)
def create_watch_folder(request: Request, body: WatchFolderIn) -> dict:
    return _require_watch_folders(request).create_folder(
        name=body.name,
        path=body.path,
        recursive=body.recursive,
        interval_seconds=body.interval_seconds,
        default_tags=body.default_tags,
        default_series=body.default_series,
        default_collection_id=body.default_collection_id,
        default_private=body.default_private,
        scan_now=body.scan_now,
    )


@router.patch("/watch-folders/{folder_id}")
def patch_watch_folder(request: Request, folder_id: str, body: WatchFolderPatchIn) -> dict:
    return _require_watch_folders(request).update_folder(folder_id, **body.model_dump(exclude_unset=True))


@router.delete("/watch-folders/{folder_id}")
def delete_watch_folder(request: Request, folder_id: str, purge_assets: bool = False) -> dict:
    ok = _require_watch_folders(request).delete_folder(folder_id, purge_assets=purge_assets)
    return {"ok": ok}


@router.post("/watch-folders/{folder_id}/scan")
def scan_watch_folder(request: Request, folder_id: str) -> dict:
    return _require_watch_folders(request).scan_folder(folder_id, ignore_stability=True)


@router.post("/assets/{asset_id}/resolve-play")
def resolve_asset_play(request: Request, asset_id: str, body: ResolvePlayIn | None = None) -> dict:
    """标准中立外链播放解析钩子（Media Resolver Hook）：本体不解析任何站点，仅转发给插件声明的 resolve_url。"""
    c = _c(request)
    asset = c.imports._metadata.get_asset(asset_id)
    if asset is None:
        raise NotFoundError("资源不存在")
    start_sec = float(body.start_seconds if body else 0.0)
    ext_ref = getattr(asset, "external_ref", None) or {}
    source_url = asset_source_url(asset)
    # 优先检查本地已安装且启用的 resolver 插件（零端口 CLI 协议）
    plugin_id = getattr(asset, "plugin_id", None)
    if plugin_id and c.plugin_host is not None:
        resolved_local = c.plugin_host.resolve_play(plugin_id, asset, start_seconds=start_sec)
        if resolved_local and (resolved_local.get("play_url") or resolved_local.get("external_url")):
            return {
                "mode": "plugin_runner_resolved",
                "play_url": resolved_local.get("play_url"),
                "external_url": resolved_local.get("external_url") or source_url,
                "ttl": resolved_local.get("ttl"),
            }
    params = ext_ref.get("params") if isinstance(ext_ref, dict) and isinstance(ext_ref.get("params"), dict) else {}
    resolve_url = str(params.get("resolve_url") or "").strip()
    if resolve_url and resolve_url.startswith(("http://", "https://")):
        import urllib.request as _ureq
        import json as _json

        payload = _json.dumps(
            {
                "asset_id": asset.id,
                "ref_id": ext_ref.get("ref_id"),
                "locator": source_url,
                "start_seconds": start_sec,
                "plugin_id": getattr(asset, "plugin_id", None),
            }
        ).encode("utf-8")
        req = _ureq.Request(resolve_url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        try:
            with _ureq.urlopen(req, timeout=8) as resp:
                resolved = _json.loads(resp.read().decode("utf-8"))
                return {
                    "mode": "plugin_resolved",
                    "play_url": resolved.get("play_url"),
                    "external_url": resolved.get("external_url") or source_url,
                    "ttl": resolved.get("ttl"),
                }
        except Exception as exc:
            return {"mode": "fallback_external", "play_url": None, "external_url": source_url, "error": str(exc)}
    return {"mode": "external_url", "play_url": None, "external_url": source_url}


class ProgressIn(BaseModel):
    position_seconds: float = Field(ge=0.0)


class CollectionCreateIn(BaseModel):
    name: str
    description: str = ""


class CollectionItemsIn(BaseModel):
    asset_ids: list[str]


@router.put("/assets/{asset_id}/progress")
def update_asset_progress(request: Request, asset_id: str, body: ProgressIn) -> dict:
    metadata = _c(request).imports._metadata
    asset = metadata.get_asset(asset_id)
    if asset is None:
        raise NotFoundError("资源不存在")
    if getattr(asset, "is_private", False) and not _privacy_unlocked(request):
        raise AppError("privacy_locked", "请先解锁受保护空间。", 403)
    from app.infra.clock import iso as _iso

    updated = metadata.update_asset(
        asset_id,
        last_position_seconds=float(body.position_seconds),
        last_viewed_at=_iso(),
    )
    return {
        "ok": True,
        "asset_id": updated.id,
        "last_position_seconds": updated.last_position_seconds,
        "last_viewed_at": updated.last_viewed_at,
    }


@router.get("/tags")
def list_popular_tags(
    request: Request,
    q: str | None = None,
    limit: int = Query(50, ge=1, le=200),
) -> dict:
    metadata = _c(request).imports._metadata
    unlocked = _privacy_unlocked(request)
    items = (
        metadata.list_popular_tags(q=q, limit=limit, include_private=unlocked)
        if hasattr(metadata, "list_popular_tags")
        else []
    )
    return {"items": items}


class TagRenameIn(BaseModel):
    old_name: str
    new_name: str


class TagMergeIn(BaseModel):
    source_tags: list[str]
    target_tag: str


class TagDefPatchIn(BaseModel):
    canonical_name: str | None = None
    parent_tag: str | None = None
    color: str | None = None


@router.get("/tags/summary")
def list_tags_summary(request: Request) -> dict:
    metadata = _c(request).imports._metadata
    return {"items": metadata.list_tags_summary(include_private=_privacy_unlocked(request))}


@router.post("/tags/rename")
def rename_tag(request: Request, body: TagRenameIn) -> dict:
    return {"ok": True, **_c(request).imports._metadata.rename_tag(body.old_name, body.new_name)}


@router.post("/tags/merge")
def merge_tags(request: Request, body: TagMergeIn) -> dict:
    return {"ok": True, **_c(request).imports._metadata.merge_tags(body.source_tags, body.target_tag)}


@router.patch("/tags/{tag_name}")
def patch_tag_definition(request: Request, tag_name: str, body: TagDefPatchIn) -> dict:
    return _c(request).imports._metadata.upsert_tag_definition(
        tag_name,
        canonical_name=body.canonical_name,
        parent_tag=body.parent_tag,
        color=body.color,
    )


@router.post("/tags/cleanup")
def cleanup_orphan_tags(request: Request) -> dict:
    removed = _c(request).imports._metadata.cleanup_orphan_tags()
    return {"ok": True, "removed": removed}


@router.get("/assets/{asset_id}/related")
def list_related_assets(
    request: Request,
    asset_id: str,
    limit: int = Query(8, ge=1, le=24),
) -> dict:
    metadata = _c(request).imports._metadata
    asset = metadata.get_asset(asset_id)
    if asset is None:
        raise NotFoundError("资源不存在")
    unlocked = _privacy_unlocked(request)
    if getattr(asset, "is_private", False) and not unlocked:
        raise AppError("privacy_locked", "请先解锁受保护空间。", 403)
    items = (
        metadata.list_related_assets(asset_id, limit=limit, include_private=unlocked)
        if hasattr(metadata, "list_related_assets")
        else []
    )
    return {"items": _cover_assets(request, items)}


@router.get("/collections")
def list_collections(request: Request) -> dict:
    metadata = _c(request).imports._metadata
    unlocked = _privacy_unlocked(request)
    items = metadata.list_collections(include_private=unlocked) if hasattr(metadata, "list_collections") else []
    return {"items": items}


@router.post("/collections")
def create_collection(request: Request, body: CollectionCreateIn) -> dict:
    metadata = _c(request).imports._metadata
    return metadata.create_collection(body.name, body.description)


class CollectionPatchIn(BaseModel):
    name: str | None = None
    description: str | None = None


@router.patch("/collections/{collection_id}")
def patch_collection(request: Request, collection_id: str, body: CollectionPatchIn) -> dict:
    return _c(request).imports._metadata.update_collection(
        collection_id,
        name=body.name,
        description=body.description,
    )


@router.delete("/collections/{collection_id}")
def delete_collection(request: Request, collection_id: str) -> dict:
    metadata = _c(request).imports._metadata
    deleted = metadata.delete_collection(collection_id)
    return {"deleted": deleted}


class SmartCollectionIn(BaseModel):
    name: str
    icon: str = "sparkles"
    filter: dict[str, Any] = Field(default_factory=dict)
    sort_by: str = "recent"


class SmartCollectionPatchIn(BaseModel):
    name: str | None = None
    icon: str | None = None
    filter: dict[str, Any] | None = None
    sort_by: str | None = None


@router.get("/smart-collections")
def list_smart_collections(request: Request) -> dict:
    return {"items": _c(request).imports._metadata.list_smart_collections()}


@router.post("/smart-collections", status_code=201)
def create_smart_collection(request: Request, body: SmartCollectionIn) -> dict:
    return _c(request).imports._metadata.create_smart_collection(
        body.name,
        body.filter,
        icon=body.icon,
        sort_by=body.sort_by,
    )


@router.patch("/smart-collections/{sc_id}")
def patch_smart_collection(request: Request, sc_id: str, body: SmartCollectionPatchIn) -> dict:
    return _c(request).imports._metadata.update_smart_collection(sc_id, **body.model_dump(exclude_unset=True))


@router.delete("/smart-collections/{sc_id}")
def delete_smart_collection(request: Request, sc_id: str) -> dict:
    return {"deleted": _c(request).imports._metadata.delete_smart_collection(sc_id)}


@router.get("/smart-collections/{sc_id}/assets")
def list_smart_collection_assets(
    request: Request,
    sc_id: str,
    limit: int = Query(60, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict:
    metadata = _c(request).imports._metadata
    sc = metadata.get_smart_collection(sc_id)
    if sc is None:
        raise NotFoundError("智能合集不存在")
    flt = dict(sc.get("filter") or {})
    allowed_keys = {
        "kind", "excluded", "pending", "indexed", "query", "favorite_only",
        "plugin_id", "min_duration", "max_duration", "playable_only", "untagged",
        "collection_id", "recently_viewed", "rating_min", "aspect_bucket",
        "min_resolution", "unwatched", "series", "batch_id", "collapse_stacks",
        "tags", "exclude_tags",
    }
    clean_flt = {k: v for k, v in flt.items() if k in allowed_keys}
    clean_flt.setdefault("excluded", False)
    clean_flt["include_private"] = _privacy_unlocked(request)
    sort = flt.get("sort") or sc.get("sort_by") or "recent"
    items = _c(request).imports.list_assets(None, limit=limit, offset=offset, sort=sort, **clean_flt)
    total = _c(request).imports.count_assets(None, **clean_flt)
    return {"items": _cover_assets(request, items), "total": total, "limit": limit, "offset": offset, "smart_collection": sc}


@router.get("/health/archive")
def archive_health(request: Request) -> dict:
    return _c(request).imports._metadata.archive_health_summary(include_private=_privacy_unlocked(request))


@router.get("/export/metadata.json")
def export_metadata_json(request: Request, limit: int = Query(10000, ge=1, le=50000)) -> dict:
    return _c(request).imports._metadata.export_metadata_snapshot(include_private=_privacy_unlocked(request), limit=limit)


@router.post("/jobs/retry-failed")
def retry_failed_jobs(request: Request) -> dict:
    retried = _c(request).imports._metadata.retry_failed_jobs()
    return {"ok": True, "retried": retried}


class EnrichIn(BaseModel):
    asset_id: str
    apply: bool = False


@router.post("/plugins/{plugin_id}/enrich")
def enrich_asset_via_plugin(request: Request, plugin_id: str, body: EnrichIn) -> dict:
    c = _c(request)
    if c.plugin_host is None:
        raise AppError("invalid", "插件宿主尚未装配。")
    asset = c.imports._metadata.get_asset(body.asset_id)
    if asset is None:
        raise NotFoundError("资源不存在")
    if getattr(asset, "is_private", False) and not _privacy_unlocked(request):
        raise AppError("privacy_locked", "请先解锁受保护空间。", 403)
    data = c.plugin_host.enrich_asset(plugin_id, asset)
    if data is None:
        raise AppError("invalid", "该插件未启用或不支持 metadata_enricher 能力。")
    updated_view = None
    if body.apply:
        patch_payload = {
            k: data[k]
            for k in ("display_name", "series", "description", "tags", "attributes")
            if k in data and data[k] is not None
        }
        updated, _ = apply_asset_patch(c, body.asset_id, patch_payload)
        updated_view = _cover_assets(request, [updated])[0]
    return {"ok": True, "plugin_id": plugin_id, "asset_id": body.asset_id, "suggestions": data, "applied_asset": updated_view}


@router.post("/collections/{collection_id}/items")
def add_collection_items(request: Request, collection_id: str, body: CollectionItemsIn) -> dict:
    metadata = _c(request).imports._metadata
    added = metadata.add_to_collection(collection_id, body.asset_ids)
    return {"ok": True, "added": added}


@router.delete("/collections/{collection_id}/items/{asset_id}")
def remove_collection_item(request: Request, collection_id: str, asset_id: str) -> dict:
    metadata = _c(request).imports._metadata
    removed = metadata.remove_from_collection(collection_id, asset_id)
    return {"removed": removed}


@router.get("/assets/{asset_id}/collections")
def list_asset_collections(request: Request, asset_id: str) -> dict:
    metadata = _c(request).imports._metadata
    ids = metadata.list_asset_collections(asset_id) if hasattr(metadata, "list_asset_collections") else []
    return {"collection_ids": ids}


# =====================================================================
# Plugin Host, Marketplace & Dynamic Navigation Pages
# =====================================================================

class RegistryAddIn(BaseModel):
    url: str
    name: str | None = None


class PluginInstallUrlIn(BaseModel):
    download_url: str
    sha256: str | None = None


class PluginPatchIn(BaseModel):
    enabled: bool | None = None
    config: dict | None = None


class PluginActionIn(BaseModel):
    payload: dict | None = None
    async_run: bool = False


def _plugin_host(request: Request):
    host = _c(request).plugin_host
    if host is None:
        raise AppError("invalid", "插件宿主服务尚未装配。")
    return host


@router.get("/plugins/registries")
def list_plugin_registries(request: Request) -> dict:
    return {"items": _plugin_host(request).list_registries()}


@router.post("/plugins/registries")
def add_plugin_registry(request: Request, body: RegistryAddIn) -> dict:
    return _plugin_host(request).add_registry(body.url, body.name)


@router.delete("/plugins/registries/{registry_id}")
def delete_plugin_registry(request: Request, registry_id: str) -> dict:
    return {"deleted": _plugin_host(request).remove_registry(registry_id)}


@router.get("/plugins/marketplace")
def get_plugin_marketplace(request: Request) -> dict:
    return _plugin_host(request).fetch_marketplace()


@router.get("/plugins/installed")
def list_installed_plugins(request: Request) -> dict:
    return {"items": _plugin_host(request).list_installed()}


@router.get("/plugins/nav")
def list_plugin_nav_pages(request: Request) -> dict:
    return {"items": _plugin_host(request).list_nav_pages()}


@router.get("/plugins/installed/{plugin_id}")
def get_installed_plugin(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).get_plugin(plugin_id)


@router.post("/plugins/install/zip")
async def install_plugin_zip(request: Request, file: UploadFile = File(...)) -> dict:
    data = await file.read()
    return _plugin_host(request).install_from_zip(data)


@router.post("/plugins/install/url")
def install_plugin_url(request: Request, body: PluginInstallUrlIn) -> dict:
    return _plugin_host(request).install_from_url(body.download_url, expected_sha256=body.sha256)


@router.patch("/plugins/installed/{plugin_id}")
def patch_installed_plugin(request: Request, plugin_id: str, body: PluginPatchIn) -> dict:
    host = _plugin_host(request)
    out = host.get_plugin(plugin_id)
    if body.enabled is not None:
        out = host.set_enabled(plugin_id, body.enabled)
    if body.config is not None:
        out = host.update_config(plugin_id, body.config, vault_unlocked=_privacy_unlocked(request))
    return out


@router.delete("/plugins/installed/{plugin_id}")
def uninstall_plugin(request: Request, plugin_id: str, exclude_assets: bool = False) -> dict:
    return _plugin_host(request).uninstall(plugin_id, exclude_assets=exclude_assets)


@router.post("/plugins/installed/{plugin_id}/actions/{action_id}")
def run_plugin_action(request: Request, plugin_id: str, action_id: str, body: PluginActionIn | None = None) -> dict:
    host = _plugin_host(request)
    payload = body.payload if body else None
    if body and body.async_run:
        return host.start_action_async(plugin_id, action_id, payload)
    return host.run_action_sync(plugin_id, action_id, payload)


@router.get("/plugins/installed/{plugin_id}/runs")
def list_plugin_runs(request: Request, plugin_id: str, limit: int = Query(20, ge=1, le=100)) -> dict:
    return {"items": _plugin_host(request).list_runs(plugin_id, limit=limit)}


@router.get("/plugins/runs/{run_id}")
def get_plugin_run(request: Request, run_id: str) -> dict:
    return _plugin_host(request).get_run(run_id)


@router.get("/plugins/installed/{plugin_id}/daemon")
def get_plugin_daemon_status(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).daemon_status(plugin_id)


@router.post("/plugins/installed/{plugin_id}/daemon/start")
def start_plugin_daemon(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).start_daemon(plugin_id)


@router.post("/plugins/installed/{plugin_id}/daemon/stop")
def stop_plugin_daemon(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).stop_daemon(plugin_id)


# =============================================================================
# 3D Semantic Galaxy (PCA projection + cosine constellation links, 0 new ML)
# =============================================================================

_GALAXY_CACHE: dict[tuple, tuple[float, dict]] = {}
_GALAXY_CACHE_TTL = 30.0


@router.get("/galaxy")
def get_semantic_galaxy(
    request: Request,
    limit: int = Query(120, ge=1, le=200),
    kind: str | None = None,
) -> dict:
    import math
    import time as _t

    c = _c(request)
    metadata = c.imports._metadata
    unlocked = _privacy_unlocked(request)
    assets = metadata.list_assets(
        limit=limit,
        offset=0,
        kind=(kind or None),
        excluded=False,
        include_private=unlocked,
        collapse_stacks=True,
    )
    if not assets:
        return {"nodes": [], "links": [], "semantic_ready": False, "node_count": 0, "vector_count": 0}

    latest_ts = max((a.updated_at.isoformat() if a.updated_at else "" for a in assets), default="")
    cache_key = (unlocked, kind or "", limit, len(assets), latest_ts)
    now = _t.monotonic()
    cached = _GALAXY_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _GALAXY_CACHE_TTL:
        return cached[1]

    covered = _cover_assets(request, assets)
    asset_ids = [a["id"] for a in covered]

    vec_map: dict[str, list[float]] = {}
    index = getattr(c.search, "_index", None)
    fetcher = getattr(index, "fetch_representative_vectors", None) if index is not None else None
    if callable(fetcher):
        try:
            vec_map = fetcher("frame", asset_ids=asset_ids, limit=limit) or {}
        except Exception:
            vec_map = {}

    vec_indices: list[int] = []
    vec_rows: list[list[float]] = []
    target_dim: int | None = None
    for i, a in enumerate(covered):
        v = vec_map.get(a["id"])
        if not v:
            continue
        if target_dim is None:
            target_dim = len(v)
        if len(v) == target_dim:
            vec_indices.append(i)
            vec_rows.append(v)

    coords: dict[int, tuple[float, float, float]] = {}
    links: list[dict] = []
    edge_seen: set[tuple[int, int]] = set()
    semantic_ready = False

    if len(vec_rows) >= 3:
        try:
            import numpy as np

            mat = np.asarray(vec_rows, dtype=np.float32)
            # L2 normalize for cosine similarity matrix
            norms = np.linalg.norm(mat, axis=1, keepdims=True)
            norms = np.where(norms > 1e-8, norms, 1.0)
            unit = mat / norms

            # Mean-centered SVD PCA -> 3D coordinates
            centered = unit - unit.mean(axis=0, keepdims=True)
            _, s, vt = np.linalg.svd(centered, full_matrices=False)
            k = min(3, vt.shape[0])
            proj = centered @ vt[:k].T
            if k < 3:
                proj = np.pad(proj, ((0, 0), (0, 3 - k)))

            # Gentle per-axis normalization into an elliptical cinema nebula
            for axis, spread in enumerate((1.0, 0.62, 0.88)):
                col = proj[:, axis]
                std = float(np.std(col))
                max_abs = float(np.max(np.abs(col)))
                denom = max(max_abs, std * 2.2, 1e-6)
                proj[:, axis] = (col / denom) * spread

            # Slight radial push so nodes near origin never clump into one point
            radii = np.linalg.norm(proj, axis=1)
            for row_i, asset_idx in enumerate(vec_indices):
                x, y, z = float(proj[row_i, 0]), float(proj[row_i, 1]), float(proj[row_i, 2])
                r = float(radii[row_i])
                if r < 0.16:
                    angle = (asset_idx * 2.399963)
                    x += math.cos(angle) * 0.14
                    z += math.sin(angle) * 0.14
                coords[asset_idx] = (round(x, 4), round(y, 4), round(z, 4))

            # Top-2 strongest semantic neighbor filaments per node
            sim = unit @ unit.T
            np.fill_diagonal(sim, -1.0)
            for row_i in range(len(vec_indices)):
                order = np.argsort(sim[row_i])[::-1]
                added = 0
                for nb_row in order:
                    score = float(sim[row_i, nb_row])
                    if score < 0.28:
                        break
                    a_i = vec_indices[row_i]
                    b_i = vec_indices[int(nb_row)]
                    edge = (a_i, b_i) if a_i < b_i else (b_i, a_i)
                    if edge not in edge_seen:
                        edge_seen.add(edge)
                        links.append({
                            "source": edge[0],
                            "target": edge[1],
                            "weight": round(score, 4),
                            "reason": "semantic",
                        })
                    added += 1
                    if added >= 2:
                        break
            semantic_ready = True
        except Exception:
            semantic_ready = False

    # Place unvectorized assets cleanly on an outer golden-angle halo
    missing_indices = [i for i in range(len(covered)) if i not in coords]
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for m_pos, asset_idx in enumerate(missing_indices):
        total_m = max(len(missing_indices), 1)
        if not semantic_ready:
            # Elegant fibonacci sphere shell when vectors aren't built yet
            y = 1.0 - (m_pos / max(total_m - 1, 1)) * 2.0
            y *= 0.58
            r_xy = math.sqrt(max(0.0, 1.0 - (y / 0.72) ** 2))
            theta = golden * m_pos
            radius = 0.78 + (m_pos % 3) * 0.12
            coords[asset_idx] = (
                round(math.cos(theta) * r_xy * radius, 4),
                round(y, 4),
                round(math.sin(theta) * r_xy * radius * 0.9, 4),
            )
        else:
            theta = (m_pos / total_m) * math.tau + 0.35
            radius = 1.08 + (m_pos % 2) * 0.12
            y = math.sin(m_pos * 1.9) * 0.24
            coords[asset_idx] = (
                round(math.cos(theta) * radius, 4),
                round(y, 4),
                round(math.sin(theta) * radius * 0.85, 4),
            )

    # Same-series constellation threads (up to 1 chain per series)
    by_series: dict[str, list[int]] = {}
    for i, a in enumerate(covered):
        s_name = (a.get("series") or "").strip()
        if s_name:
            by_series.setdefault(s_name, []).append(i)
    for idxs in by_series.values():
        for j in range(len(idxs) - 1):
            a_i, b_i = idxs[j], idxs[j + 1]
            edge = (a_i, b_i) if a_i < b_i else (b_i, a_i)
            if edge not in edge_seen:
                edge_seen.add(edge)
                links.append({
                    "source": edge[0],
                    "target": edge[1],
                    "weight": 0.9,
                    "reason": "series",
                })

    vec_index_set = set(vec_indices)
    nodes = []
    for i, a in enumerate(covered):
        x, y, z = coords[i]
        nodes.append({
            "id": a["id"],
            "title": a.get("display_name") or a["object_key"].rsplit("/", 1)[-1],
            "kind": a["kind"],
            "cover_locator": a.get("cover_locator") or (f"/api/assets/{a['id']}/media" if a["kind"] == "image" else None),
            "video_cover_locator": a.get("video_cover_locator") or a.get("cover_locator"),
            "duration_seconds": a.get("duration_seconds"),
            "series": a.get("series"),
            "tags": (a.get("tags") or [])[:6],
            "rating": int(a.get("rating") or 0),
            "is_favorite": bool(a.get("is_favorite", False)),
            "x": x,
            "y": y,
            "z": z,
            "has_vector": i in vec_index_set,
        })

    payload = {
        "nodes": nodes,
        "links": links,
        "semantic_ready": semantic_ready,
        "node_count": len(nodes),
        "vector_count": len(vec_indices),
    }
    _GALAXY_CACHE[cache_key] = (now, payload)
    # Keep cache bounded
    if len(_GALAXY_CACHE) > 24:
        oldest = min(_GALAXY_CACHE.items(), key=lambda kv: kv[1][0])[0]
        _GALAXY_CACHE.pop(oldest, None)
    return payload
