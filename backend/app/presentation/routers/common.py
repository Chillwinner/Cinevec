from __future__ import annotations

import hashlib as _hashlib
import time as _time

from fastapi import Request

from app.application.lifecycle_service import lifecycle_flags
from app.application.search_aggregate import preview_locator
from app.domain.errors import AppError
from app.domain.models import Asset, Job, Source, asset_source_url
from app.presentation.deps import Container
from app.presentation.helpers import cover_locator_for

_PRIVACY_SESSIONS: dict[str, float] = {}
_PRIVACY_TTL_SECONDS = 3600.0


def _c(request: Request) -> Container:
    return request.app.state.container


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


def _require_face_svc(request: Request):
    svc = getattr(_c(request), "faces", None)
    if svc is None:
        raise AppError("face_unavailable", "人脸服务尚未装配。")
    return svc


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
