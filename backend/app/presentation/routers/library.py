from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field

from app.domain.errors import AppError, NotFoundError
from app.presentation.helpers import parse_bool_param
from app.presentation.routers.common import _c, _cover_assets, _privacy_unlocked

router = APIRouter()


class TagIn(BaseModel):
    tag: str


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


class CollectionCreateIn(BaseModel):
    name: str
    description: str = ""


class CollectionPatchIn(BaseModel):
    name: str | None = None
    description: str | None = None


class CollectionItemsIn(BaseModel):
    asset_ids: list[str]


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


# ---- Tags ----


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


@router.post("/tags/cleanup")
def cleanup_orphan_tags(request: Request) -> dict:
    removed = _c(request).imports._metadata.cleanup_orphan_tags()
    return {"ok": True, "removed": removed}


@router.patch("/tags/{tag_name}")
def patch_tag_definition(request: Request, tag_name: str, body: TagDefPatchIn) -> dict:
    return _c(request).imports._metadata.upsert_tag_definition(
        tag_name,
        canonical_name=body.canonical_name,
        parent_tag=body.parent_tag,
        color=body.color,
    )


# ---- Bookmarks & Clips ----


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


@router.delete("/bookmarks/{bookmark_id}")
def delete_asset_bookmark(request: Request, bookmark_id: str) -> dict:
    ok = _c(request).imports._metadata.delete_bookmark(bookmark_id)
    if not ok:
        raise NotFoundError("书签不存在")
    return {"ok": True}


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


# ---- Collections ----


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


# ---- Smart Collections ----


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
