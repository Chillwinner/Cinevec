from __future__ import annotations

import secrets as _secrets
import time as _time

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from app.domain.errors import AppError
from app.domain.model_profile import ModelSpace, resolve_spec
from app.infra.model_space import space_from_settings
from app.presentation.helpers import cover_locator_for
from app.presentation.routers.common import (
    _PRIVACY_SESSIONS,
    _PRIVACY_TTL_SECONDS,
    _c,
    _hash_pin,
    _privacy_unlocked,
)

router = APIRouter()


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


class ApiTokenCreateIn(BaseModel):
    name: str | None = None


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


class RebuildIn(BaseModel):
    profile: str | None = None
    family: str | None = None
    model_id: str | None = None
    model_version: str | None = None
    dim: int | None = None
    preprocess_version: str | None = None
    execute: bool = False


class PrivacyPinIn(BaseModel):
    pin: str
    current_pin: str | None = None


class PrivacyUnlockIn(BaseModel):
    pin: str


class VerifySourcesIn(BaseModel):
    plugin_ids: list[str] | None = None
    max_items_per_plugin: int = 200


def _space_from_payload(settings, body: RebuildIn | None = None) -> ModelSpace:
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


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "pica"}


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


@router.get("/settings")
def get_settings(request: Request) -> dict:
    return _c(request).app_settings.public_view()


@router.put("/settings")
def put_settings(request: Request, body: SettingsIn) -> dict:
    return _c(request).app_settings.update_from_payload(body.model_dump(exclude_none=True))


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


@router.get("/health/archive")
def archive_health(request: Request) -> dict:
    return _c(request).imports._metadata.archive_health_summary(include_private=_privacy_unlocked(request))


@router.post("/health/verify-sources")
def verify_plugin_sources(request: Request, body: VerifySourcesIn | None = None) -> dict:
    """按需低速检测外链插件来源是否失效；严格保护已保存本地原片（origin='hosted'）的资产不被标为失效。"""
    c = _c(request)
    if c.plugin_host is None:
        raise AppError("invalid", "插件宿主服务尚未装配。")
    meta = c.imports._metadata
    include_private = _privacy_unlocked(request)
    requested_ids = (body.plugin_ids if body and body.plugin_ids else ["cinealist", "cinegram"])
    cap = max(1, min(int(body.max_items_per_plugin if body else 200), 500))

    checked = 0
    alive_count = 0
    local_protected_count = 0
    missing_out: list[dict] = []
    uncertain_out: list[dict] = []
    aborted = False
    abort_reasons: list[str] = []

    for pid in requested_ids:
        pid_clean = str(pid or "").strip()
        if not pid_clean:
            continue
        try:
            plugin = c.plugin_host.get_plugin(pid_clean)
        except Exception:
            continue
        if not plugin.get("enabled"):
            continue

        all_assets = meta.list_assets(
            excluded=False,
            plugin_id=pid_clean,
            include_private=include_private,
            limit=2000,
            offset=0,
        )
        by_id = {a.id: a for a in all_assets}
        external_items: list[dict] = []
        for a in all_assets:
            # 核心保护：凡是已保存到本地存储的原片（origin == "hosted"），绝不参与远端失效清理
            if getattr(a, "origin", "external") == "hosted":
                local_protected_count += 1
                continue
            if len(external_items) >= cap:
                continue
            ext_ref = getattr(a, "external_ref", None) or {}
            external_items.append(
                {
                    "asset_id": a.id,
                    "ref_id": str(ext_ref.get("ref_id") or ""),
                    "locator": str(ext_ref.get("source_url") or ext_ref.get("locator") or ""),
                    "name": getattr(a, "display_name", None) or a.object_key,
                }
            )
        if not external_items:
            continue

        try:
            res = c.plugin_host.run_action_sync(
                pid_clean,
                "verify_sources",
                {"items": external_items},
                timeout=90,
            )
            data = res.get("data") if isinstance(res, dict) else None
            if not isinstance(data, dict):
                data = {}
        except AppError as exc:
            aborted = True
            abort_reasons.append(f"{plugin.get('name') or pid_clean}：{exc.message}")
            for it in external_items:
                a = by_id.get(it["asset_id"])
                uncertain_out.append(
                    {
                        "asset_id": it["asset_id"],
                        "title": it["name"],
                        "plugin_id": pid_clean,
                        "code": exc.code or "unreachable",
                        "reason": exc.message,
                        "cover_locator": cover_locator_for(a) if a else None,
                    }
                )
            continue

        checked += int(data.get("checked") or 0)
        for aid in data.get("alive") or []:
            alive_count += 1
            a = by_id.get(str(aid))
            if a and (getattr(a, "source_deleted", False) or getattr(a, "lifecycle", "") == "missing"):
                try:
                    meta.update_asset(a.id, lifecycle="active", source_deleted=False)
                except Exception:
                    pass

        for item in data.get("missing") or []:
            if not isinstance(item, dict):
                continue
            aid = str(item.get("asset_id") or "")
            a = by_id.get(aid)
            if a is None or getattr(a, "origin", "external") == "hosted":
                continue
            try:
                meta.update_asset(a.id, lifecycle="missing", source_deleted=True)
            except Exception:
                pass
            missing_out.append(
                {
                    "asset_id": a.id,
                    "title": getattr(a, "display_name", None) or a.object_key,
                    "plugin_id": pid_clean,
                    "reason": str(item.get("reason") or "原来源文件不存在"),
                    "cover_locator": cover_locator_for(a),
                    "is_favorite": bool(getattr(a, "is_favorite", False)),
                }
            )

        for item in data.get("uncertain") or []:
            if not isinstance(item, dict):
                continue
            aid = str(item.get("asset_id") or "")
            a = by_id.get(aid)
            uncertain_out.append(
                {
                    "asset_id": aid,
                    "title": (getattr(a, "display_name", None) or a.object_key) if a else str(item.get("name") or aid),
                    "plugin_id": pid_clean,
                    "code": str(item.get("code") or "uncertain"),
                    "reason": str(item.get("reason") or "暂不可达，未修改状态"),
                    "cover_locator": cover_locator_for(a) if a else None,
                }
            )

        if data.get("aborted"):
            aborted = True
            reason = str(data.get("abort_reason") or "").strip()
            if reason:
                abort_reasons.append(f"{plugin.get('name') or pid_clean}：{reason}")

    # 同时检测外接 S3 存储源中的非本地原片（origin != "hosted"），严格区分 404 缺失与网络/鉴权不确定
    checker = getattr(c.sources._reader, "check_object_exists", None)
    if callable(checker):
        for src in c.sources.list_sources():
            if src.deleted or (src.endpoint or "").startswith("local://"):
                continue
            src_assets = meta.list_assets(
                source_id=src.id,
                excluded=False,
                include_private=include_private,
                limit=2000,
                offset=0,
            )
            s3_external = []
            for a in src_assets:
                if getattr(a, "plugin_id", None):
                    continue
                if getattr(a, "origin", "external") == "hosted":
                    local_protected_count += 1
                    continue
                if len(s3_external) < cap:
                    s3_external.append(a)
            if not s3_external:
                continue
            ak, sk = meta.get_source_credentials(src.id)
            try:
                c.sources._reader.probe(src, ak, sk)
            except Exception as exc:
                aborted = True
                abort_reasons.append(f"S3 ({src.name}) 暂不可达：{exc}")
                for a in s3_external:
                    uncertain_out.append(
                        {
                            "asset_id": a.id,
                            "title": getattr(a, "display_name", None) or a.object_key,
                            "plugin_id": f"s3:{src.name}",
                            "code": "s3_unreachable",
                            "reason": f"S3 存储源暂不可达，未修改状态：{exc}",
                            "cover_locator": cover_locator_for(a),
                        }
                    )
                continue
            for a in s3_external:
                status_val, reason = checker(src, ak, sk, a.object_key)
                checked += 1
                if status_val == "alive":
                    alive_count += 1
                    if getattr(a, "source_deleted", False) or getattr(a, "lifecycle", "") == "missing":
                        try:
                            meta.update_asset(a.id, lifecycle="active", source_deleted=False)
                        except Exception:
                            pass
                elif status_val == "missing":
                    try:
                        meta.update_asset(a.id, lifecycle="missing", source_deleted=True)
                    except Exception:
                        pass
                    missing_out.append(
                        {
                            "asset_id": a.id,
                            "title": getattr(a, "display_name", None) or a.object_key,
                            "plugin_id": f"s3:{src.name}",
                            "reason": reason or "S3 源对象不存在",
                            "cover_locator": cover_locator_for(a),
                            "is_favorite": bool(getattr(a, "is_favorite", False)),
                        }
                    )
                else:
                    uncertain_out.append(
                        {
                            "asset_id": a.id,
                            "title": getattr(a, "display_name", None) or a.object_key,
                            "plugin_id": f"s3:{src.name}",
                            "code": "s3_uncertain",
                            "reason": reason or "S3 对象检测失败，未修改状态",
                            "cover_locator": cover_locator_for(a),
                        }
                    )

    return {
        "checked": checked,
        "alive_count": alive_count,
        "local_protected_count": local_protected_count,
        "missing": missing_out,
        "uncertain": uncertain_out,
        "aborted": aborted,
        "abort_reason": "；".join(abort_reasons),
    }


@router.get("/export/metadata.json")
def export_metadata_json(request: Request, limit: int = Query(10000, ge=1, le=50000)) -> dict:
    return _c(request).imports._metadata.export_metadata_snapshot(include_private=_privacy_unlocked(request), limit=limit)


class SetupDownloadIn(BaseModel):
    mirror: str = "huggingface"
    face_enabled: bool | None = None
    confirm_model_switch: bool = False


class SetupRemoteIn(BaseModel):
    url: str
    preset: str = "embeddinggemma2"
    face_enabled: bool | None = None
    confirm_model_switch: bool = False


class SetupCloudIn(BaseModel):
    provider: str = "dashscope"
    api_key: str
    model: str = "multimodal-embedding-v1"
    endpoint: str = ""
    dim: int = 1024
    face_enabled: bool | None = None
    confirm_model_switch: bool = False


@router.get("/setup/status")
def setup_status(request: Request) -> dict:
    from app.application.model_setup_service import get_setup_status

    return get_setup_status(request.app)


@router.post("/setup/download-local-onnx")
def setup_download_local_onnx(request: Request, body: SetupDownloadIn) -> dict:
    from app.application.model_setup_service import start_local_onnx_setup

    return start_local_onnx_setup(
        request.app,
        mirror=body.mirror,
        face_enabled=body.face_enabled,
        confirm_model_switch=body.confirm_model_switch,
    )


@router.post("/setup/connect-remote")
def setup_connect_remote(request: Request, body: SetupRemoteIn) -> dict:
    from app.application.model_setup_service import connect_remote_setup

    return connect_remote_setup(
        request.app,
        url=body.url,
        preset=body.preset,
        face_enabled=body.face_enabled,
        confirm_model_switch=body.confirm_model_switch,
    )


@router.post("/setup/connect-cloud")
def setup_connect_cloud(request: Request, body: SetupCloudIn) -> dict:
    from app.application.model_setup_service import connect_cloud_setup

    return connect_cloud_setup(
        request.app,
        provider=body.provider,
        api_key=body.api_key,
        model=body.model,
        endpoint=body.endpoint,
        dim=body.dim,
        face_enabled=body.face_enabled,
        confirm_model_switch=body.confirm_model_switch,
    )
