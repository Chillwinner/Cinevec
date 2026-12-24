from __future__ import annotations

import threading
from typing import Any

from fastapi import APIRouter, File, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.application.lifecycle_service import lifecycle_flags
from app.domain.errors import AppError, NotFoundError
from app.domain.models import Asset, asset_source_url
from app.presentation.helpers import (
    apply_asset_patch,
    cover_image_response,
    media_range_response,
    parse_bool_param,
    preview_image_response,
)
from app.presentation.routers.common import (
    _c,
    _cover_assets,
    _privacy_unlocked,
    _require_face_svc,
    asset_out,
    job_out,
)

router = APIRouter()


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


class CatalogIn(BaseModel):
    query: str
    source_id: str | None = None


class DuplicateMergeIn(BaseModel):
    primary_id: str
    duplicate_ids: list[str]


class DuplicateStackIn(BaseModel):
    primary_id: str
    member_ids: list[str]


class DuplicateIgnoreIn(BaseModel):
    asset_a: str
    asset_b: str


class ResolvePlayIn(BaseModel):
    start_seconds: float = 0.0


class ProgressIn(BaseModel):
    position_seconds: float = Field(ge=0.0)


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
    if action == "delete":
        for asset_id in ids:
            results.append(_c(request).lifecycle.permanent_delete_asset(asset_id))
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


@router.post("/assets/recycle-bin/empty")
def empty_recycle_bin(request: Request) -> dict:
    return _c(request).lifecycle.empty_recycle_bin()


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


@router.delete("/assets/{asset_id}")
def delete_asset(request: Request, asset_id: str) -> dict:
    return _c(request).lifecycle.permanent_delete_asset(asset_id)


@router.post("/assets/{asset_id}/vectorize", status_code=201)
def enqueue_vectorize(request: Request, asset_id: str) -> dict:
    job = _c(request).imports.enqueue_index(asset_id)
    asset = _c(request).imports._metadata.get_asset(asset_id)
    tags = _c(request).tags.list_for_asset(asset_id) if _c(request).tags and asset else []
    return {"asset": asset_out(asset, tags) if asset else None, "job": job_out(job)}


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


@router.post("/assets/{asset_id}/exclude")
def exclude_asset(request: Request, asset_id: str) -> dict:
    asset, job = _c(request).lifecycle.exclude_asset(asset_id)
    flags = lifecycle_flags(asset)
    return {"asset": asset_out(asset), "job": job_out(job), "fully_deleted": flags["fully_deleted"]}


@router.post("/assets/{asset_id}/restore")
def restore_asset(request: Request, asset_id: str) -> dict:
    asset = _c(request).lifecycle.restore_asset(asset_id)
    return {"asset": asset_out(asset)}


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
        try:
            resolved_local = c.plugin_host.resolve_play(plugin_id, asset, start_seconds=start_sec)
        except AppError as exc:
            # 被动检测：仅对「未保存本地原片」的外链资产在确认永久 404 时标记失效
            if (
                exc.code == "not_found"
                and exc.status_code == 404
                and getattr(asset, "origin", "external") != "hosted"
            ):
                try:
                    c.imports._metadata.update_asset(
                        asset.id,
                        lifecycle="missing",
                        source_deleted=True,
                    )
                except Exception:
                    pass
            raise
        if resolved_local and (resolved_local.get("play_url") or resolved_local.get("external_url")):
            if getattr(asset, "source_deleted", False) or getattr(asset, "lifecycle", "") == "missing":
                try:
                    c.imports._metadata.update_asset(
                        asset.id,
                        lifecycle="active",
                        source_deleted=False,
                    )
                except Exception:
                    pass
            return {
                "mode": "plugin_runner_resolved",
                "play_url": resolved_local.get("play_url"),
                "external_url": resolved_local.get("external_url") or source_url,
                "ttl": resolved_local.get("ttl"),
            }
    params = ext_ref.get("params") if isinstance(ext_ref, dict) and isinstance(ext_ref.get("params"), dict) else {}
    resolve_url = str(params.get("resolve_url") or "").strip()
    if resolve_url and resolve_url.startswith(("http://", "https://")):
        import json as _json
        import urllib.request as _ureq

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


@router.get("/previews/{asset_id}/{kind}/{unit_index}")
def authorized_preview(request: Request, asset_id: str, kind: str, unit_index: int):
    return preview_image_response(_c(request), asset_id, kind, unit_index)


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


# =============================================================================
# 3D Semantic Galaxy (PCA projection + cosine constellation links, 0 new ML)
# =============================================================================

_GALAXY_CACHE_LOCK = threading.Lock()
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
    with _GALAXY_CACHE_LOCK:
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
    with _GALAXY_CACHE_LOCK:
        _GALAXY_CACHE[cache_key] = (now, payload)
        # Keep cache bounded
        if len(_GALAXY_CACHE) > 24:
            oldest = min(_GALAXY_CACHE.items(), key=lambda kv: kv[1][0])[0]
            _GALAXY_CACHE.pop(oldest, None)
    return payload
