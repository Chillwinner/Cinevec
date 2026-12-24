from __future__ import annotations

from fastapi import APIRouter, File, Form, Request, UploadFile
from pydantic import BaseModel, Field

from app.domain.errors import AppError
from app.domain.models import ObjectEntry
from app.presentation.helpers import ingest_multipart_upload
from app.presentation.routers.common import _assets_with_tags, _c, job_out, source_out

router = APIRouter()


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


@router.get("/exclusions")
def list_exclusions(request: Request, source_id: str | None = None) -> dict:
    return {"items": _c(request).imports._metadata.list_exclusions(source_id)}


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
