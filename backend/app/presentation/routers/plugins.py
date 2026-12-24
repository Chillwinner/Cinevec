from __future__ import annotations

from fastapi import APIRouter, File, Query, Request, UploadFile
from pydantic import BaseModel

from app.domain.errors import AppError, NotFoundError
from app.presentation.helpers import apply_asset_patch
from app.presentation.routers.common import _c, _cover_assets, _privacy_unlocked

router = APIRouter()


class EnrichIn(BaseModel):
    asset_id: str
    apply: bool = False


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


@router.get("/plugins/ids")
def list_plugin_ids(request: Request) -> dict:
    metadata = _c(request).imports._metadata
    items = metadata.list_plugin_ids() if hasattr(metadata, "list_plugin_ids") else []
    return {"items": items}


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


@router.post("/plugins/install/zip")
async def install_plugin_zip(request: Request, file: UploadFile = File(...)) -> dict:
    data = await file.read()
    return _plugin_host(request).install_from_zip(data)


@router.post("/plugins/install/url")
def install_plugin_url(request: Request, body: PluginInstallUrlIn) -> dict:
    return _plugin_host(request).install_from_url(body.download_url, expected_sha256=body.sha256)


@router.get("/plugins/runs/{run_id}")
def get_plugin_run(request: Request, run_id: str) -> dict:
    return _plugin_host(request).get_run(run_id)


@router.get("/plugins/installed/{plugin_id}")
def get_installed_plugin(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).get_plugin(plugin_id)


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


@router.get("/plugins/installed/{plugin_id}/daemon")
def get_plugin_daemon_status(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).daemon_status(plugin_id)


@router.post("/plugins/installed/{plugin_id}/daemon/start")
def start_plugin_daemon(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).start_daemon(plugin_id)


@router.post("/plugins/installed/{plugin_id}/daemon/stop")
def stop_plugin_daemon(request: Request, plugin_id: str) -> dict:
    return _plugin_host(request).stop_daemon(plugin_id)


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
