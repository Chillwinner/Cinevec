from __future__ import annotations

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.presentation.routers.common import _require_face_svc

router = APIRouter()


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


@router.post("/faces/backfill")
def backfill_faces(request: Request, body: FaceBackfillIn | None = None) -> dict:
    payload = body or FaceBackfillIn()
    return _require_face_svc(request).backfill_all_assets(force=payload.force)


@router.post("/faces/recluster")
def recluster_faces(request: Request, body: FaceReclusterIn | None = None) -> dict:
    payload = body or FaceReclusterIn()
    return _require_face_svc(request).recluster_faces(threshold=payload.threshold)


@router.get("/faces/{face_id}/crop")
def face_crop(request: Request, face_id: str):
    data, media_type = _require_face_svc(request).crop_bytes(face_id)
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "private, max-age=3600"})


@router.post("/faces/{face_id}/reassign")
def reassign_face(request: Request, face_id: str, body: FaceReassignIn) -> dict:
    return _require_face_svc(request).reassign_face(
        face_id,
        target_person_id=body.target_person_id,
        new_person_name=body.new_person_name,
    )


@router.get("/assets/{asset_id}/faces")
def asset_faces(request: Request, asset_id: str) -> dict:
    return _require_face_svc(request).asset_faces(asset_id)


@router.post("/assets/{asset_id}/people")
def bind_asset_people(request: Request, asset_id: str, body: dict) -> dict:
    people = body.get("people") or body.get("cast") or []
    items = _require_face_svc(request).bind_people_to_asset(asset_id, list(people))
    return {"asset_id": asset_id, "people": items}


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


@router.post("/people", status_code=201)
async def create_or_update_person(
    request: Request,
    name: str = Form(...),
    avatar: UploadFile | None = File(None),
) -> dict:
    avatar_bytes = await avatar.read() if avatar is not None else None
    return _require_face_svc(request).register_person(name=name, avatar_bytes=avatar_bytes or None)


@router.post("/people/merge")
def merge_people(request: Request, body: PeopleMergeIn) -> dict:
    return _require_face_svc(request).merge_people(body.target_id, body.source_ids)


@router.get("/people/{person_id}")
def get_person(request: Request, person_id: str) -> dict:
    return _require_face_svc(request).get_person(person_id)


@router.get("/people/{person_id}/avatar")
def person_avatar(request: Request, person_id: str):
    data, media_type = _require_face_svc(request).avatar_bytes(person_id)
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "private, max-age=300"})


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
