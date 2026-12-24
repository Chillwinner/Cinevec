from __future__ import annotations

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from pydantic import BaseModel

from app.domain.errors import AppError
from app.presentation.routers.common import _c, _privacy_unlocked, _require_face_svc

router = APIRouter()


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


class LexicalSearchIn(BaseModel):
    query: str
    source_id: str | None = None


def _metadata_search(request: Request, query: str, source_id: str | None = None) -> dict:
    lexical = _c(request).lexical
    if lexical is None:
        raise AppError("invalid", "普通搜索尚未装配。")
    return lexical.search(query, source_id)


def _search_overrides(body: SearchIn) -> dict:
    return {
        "top_n": body.top_n,
        "counting_mode": body.counting_mode,
        "fusion": body.fusion,
        "subtitle_agg": body.subtitle_agg,
        "score_threshold": body.score_threshold,
    }


@router.post("/search/lexical")
def search_lexical(request: Request, body: LexicalSearchIn) -> dict:
    return _metadata_search(request, body.query, body.source_id)


@router.get("/search/metadata")
def search_metadata_get(request: Request, q: str = Query(...), source_id: str | None = None) -> dict:
    return _metadata_search(request, q, source_id)


@router.post("/search/metadata")
def search_metadata_post(request: Request, body: LexicalSearchIn) -> dict:
    return _metadata_search(request, body.query, body.source_id)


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
