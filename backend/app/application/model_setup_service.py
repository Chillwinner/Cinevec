"""First-run AI model setup, one-click local ONNX download, remote probe, and live hot-reload.

Ensures CineVec Desktop Portable works completely out of the box without Docker:
- Users can either one-click download the built-in Chinese-CLIP ViT-B/16 ONNX model (~720 MB, 512d, CPU/offline)
  OR connect to an existing remote HTTP encoder (e.g. EmbeddingGemma 2 on :8001, 768d).
- Enforces a clear model-lock guard once assets have been indexed, warning users not to swap models casually.
"""

from __future__ import annotations

import json
import os
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

from app.domain.errors import AppError

LOCAL_ONNX_MODEL_KEY = "chinese_clip:ViT-B-16:512"
LOCAL_ONNX_DIRNAME = "chinese-clip-vit-b-16"

LOCAL_ONNX_FILES: tuple[dict[str, Any], ...] = (
    {
        "filename": "vocab.txt",
        "repo_path": "Xenova/chinese-clip-vit-base-patch16/resolve/main/vocab.txt",
        "approx_bytes": 110_000,
    },
    {
        "filename": "cn_clip_vision.onnx",
        "repo_path": "felixdu/chinese-clip-vit-base-patch16-onnx/resolve/main/cn_clip_vision.onnx",
        "approx_bytes": 345_800_000,
    },
    {
        "filename": "cn_clip_text.onnx",
        "repo_path": "felixdu/chinese-clip-vit-base-patch16-onnx/resolve/main/cn_clip_text.onnx",
        "approx_bytes": 409_600_000,
    },
)

MIRROR_HOSTS = {
    "huggingface": "https://huggingface.co",
    "hf-mirror": "https://hf-mirror.com",
}

_SETUP_LOCK = threading.RLock()
_DOWNLOAD_STATE: dict[str, Any] = {
    "status": "idle",  # idle | downloading | done | error
    "file": "",
    "file_index": 0,
    "file_total": len(LOCAL_ONNX_FILES),
    "bytes_done": 0,
    "bytes_total": 0,
    "percent": 0.0,
    "speed_bps": 0,
    "mirror": "huggingface",
    "error": "",
}
_REMOTE_PROBE_CACHE: dict[str, tuple[float, bool, str]] = {}


def setup_config_path(data_dir: Path) -> Path:
    return data_dir / "model_setup.json"


def _resolve_data_dir(settings=None) -> Path:
    if settings is not None:
        return Path(settings.sqlite_path).resolve().parent
    raw = (os.environ.get("CINEVEC_SQLITE_PATH") or "").strip()
    if raw:
        return Path(raw).resolve().parent
    return Path("data").resolve()


def read_setup_config(data_dir: Path) -> dict[str, Any]:
    path = setup_config_path(data_dir)
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def write_setup_config(data_dir: Path, payload: dict[str, Any]) -> None:
    path = setup_config_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def local_onnx_files_ready(onnx_dir: Path) -> bool:
    for spec in LOCAL_ONNX_FILES:
        f = onnx_dir / spec["filename"]
        if not f.is_file() or f.stat().st_size < 1024:
            return False
    return True


def apply_saved_setup_to_env(data_dir: Path) -> dict[str, Any]:
    """Apply saved model_setup.json to os.environ before create_app() runs."""
    cfg = read_setup_config(data_dir)
    if not cfg.get("configured"):
        return cfg
    mode = str(cfg.get("mode") or "").strip()
    if mode == "local_onnx":
        onnx_dir = Path(cfg.get("onnx_dir") or (data_dir / "models" / LOCAL_ONNX_DIRNAME)).resolve()
        if local_onnx_files_ready(onnx_dir):
            os.environ["CINEVEC_ENCODER_PRESET"] = ""
            os.environ["CINEVEC_ENCODER_URL"] = ""
            os.environ["PICA_CLIP_HTTP_BASE_URL"] = ""
            os.environ["PICA_ENCODER_BACKEND"] = "local_onnx"
            os.environ["PICA_MODEL_FAMILY"] = "chinese_clip"
            os.environ["PICA_MODEL_ARCHITECTURE"] = "ViT-B-16"
            os.environ["PICA_MODEL_ID"] = "chinese-clip-vit-b-16"
            os.environ["PICA_MODEL_VERSION"] = "onnx_v1"
            os.environ["PICA_MODEL_DIM"] = "512"
            os.environ["PICA_IMAGE_ONNX_PATH"] = str(onnx_dir / "cn_clip_vision.onnx")
            os.environ["PICA_TEXT_ONNX_PATH"] = str(onnx_dir / "cn_clip_text.onnx")
            os.environ["PICA_TOKENIZER_VOCAB_PATH"] = str(onnx_dir / "vocab.txt")
            os.environ["PICA_ONNX_IMAGE_INPUT"] = "auto"
            os.environ["PICA_ONNX_IMAGE_OUTPUT"] = "auto"
            os.environ["PICA_ONNX_TEXT_INPUT"] = "auto"
            os.environ["PICA_ONNX_TEXT_OUTPUT"] = "auto"
    elif mode == "cloud_api":
        provider = str(cfg.get("cloud_provider") or "dashscope").strip().lower()
        api_key = str(cfg.get("cloud_api_key") or "").strip()
        endpoint = str(cfg.get("cloud_endpoint") or "").strip()
        model = str(cfg.get("cloud_model") or "").strip() or "multimodal-embedding-v1"
        dim = int(cfg.get("cloud_dim") or 1024)
        if api_key:
            os.environ["CINEVEC_ENCODER_PRESET"] = ""
            os.environ["CINEVEC_ENCODER_URL"] = ""
            os.environ["PICA_CLIP_HTTP_BASE_URL"] = ""
            os.environ["PICA_IMAGE_ONNX_PATH"] = ""
            os.environ["PICA_TEXT_ONNX_PATH"] = ""
            os.environ["PICA_TOKENIZER_VOCAB_PATH"] = ""
            os.environ["PICA_ENCODER_BACKEND"] = "cloud_api"
            os.environ["PICA_MODEL_FAMILY"] = f"cloud_{provider}"
            os.environ["PICA_MODEL_ID"] = model
            os.environ["PICA_MODEL_VERSION"] = f"cloud_{provider}_v1"
            os.environ["PICA_MODEL_DIM"] = str(dim)
            os.environ["CINEVEC_CLOUD_PROVIDER"] = provider
            os.environ["CINEVEC_CLOUD_API_KEY"] = api_key
            os.environ["CINEVEC_CLOUD_ENDPOINT"] = endpoint
            os.environ["CINEVEC_CLOUD_MODEL"] = model
            os.environ["CINEVEC_CLOUD_DIM"] = str(dim)
    elif mode == "remote_http":
        url = str(cfg.get("remote_url") or "").strip().rstrip("/")
        preset = str(cfg.get("remote_preset") or "embeddinggemma2").strip() or "embeddinggemma2"
        if url:
            os.environ["PICA_ENCODER_BACKEND"] = "remote_http"
            os.environ["CINEVEC_ENCODER_PRESET"] = preset
            os.environ["CINEVEC_ENCODER_URL"] = url
            os.environ["PICA_CLIP_HTTP_BASE_URL"] = url
            os.environ["PICA_IMAGE_ONNX_PATH"] = ""
            os.environ["PICA_TEXT_ONNX_PATH"] = ""
            os.environ["PICA_TOKENIZER_VOCAB_PATH"] = ""
    return cfg


def probe_remote_encoder(url: str, timeout: float = 3.0) -> tuple[bool, str]:
    clean = (url or "").strip().rstrip("/")
    if not clean.startswith(("http://", "https://")):
        return False, "服务地址必须以 http:// 或 https:// 开头"
    now = time.monotonic()
    cached = _REMOTE_PROBE_CACHE.get(clean)
    if cached is not None and (now - cached[0]) < 5.0:
        return cached[1], cached[2]
    try:
        req = urllib.request.Request(f"{clean}/health", headers={"User-Agent": "CineVec-Setup/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ok = 200 <= resp.status < 300
            msg = "远程编码服务连接正常" if ok else f"HTTP {resp.status}"
    except Exception as exc:
        ok = False
        msg = f"无法连接 {clean}/health：{exc}"
    _REMOTE_PROBE_CACHE[clean] = (now, ok, msg)
    return ok, msg


def _hot_reload_container(app, settings) -> None:
    """Re-wire encoder, subtitle_encoder, and vector_index in-place on the live container."""
    from app.infra.chinese_clip import reset_runtime_cache
    from app.main import build_encoders, build_vector_index

    reset_runtime_cache()
    container = app.state.container
    visual, subtitle = build_encoders(settings)
    vec = build_vector_index(settings)

    container.settings = settings
    container.status._settings = settings
    container.status._visual = visual
    container.status._subtitle = subtitle
    container.status._index = vec

    container.search._visual = visual
    container.search._subtitle = subtitle
    container.search._index = vec

    if container.pipeline is not None:
        container.pipeline._index_writer._visual = visual
        container.pipeline._index_writer._subtitle = subtitle
        container.pipeline._index_writer._index = vec
        container.pipeline._index_writer._settings = settings

    if hasattr(container, "meta_index") and container.meta_index is not None:
        container.meta_index._encoder = subtitle
        container.meta_index._index = vec

    if hasattr(container, "rebuild") and container.rebuild is not None:
        container.rebuild._settings = settings
        container.rebuild._index = vec

    if hasattr(container, "lifecycle") and container.lifecycle is not None:
        container.lifecycle._index = vec


def _indexed_asset_count(app) -> int:
    try:
        meta = app.state.container.imports._metadata
        conn = getattr(meta, "_conn", None)
        if conn is not None:
            row = conn.execute(
                "SELECT COUNT(*) FROM assets WHERE COALESCE(excluded, 0) = 0 AND COALESCE(ready_version, 0) > 0"
            ).fetchone()
            return int(row[0]) if row else 0
    except Exception:
        pass
    return 0


def _apply_face_setting(app, face_enabled: bool | None) -> None:
    if face_enabled is None:
        return
    try:
        app.state.container.settings_service.update({"face": {"enabled": bool(face_enabled)}})
    except Exception:
        pass


def _active_model_info(settings, cfg: dict[str, Any]) -> tuple[str, str, str]:
    mode = str(cfg.get("mode") or "").strip()
    if not mode:
        b = (settings.encoder_backend or "").strip()
        mode = b if b in {"local_onnx", "cloud_api"} else "remote_http"
    if mode == "local_onnx":
        return "local_onnx", LOCAL_ONNX_MODEL_KEY, "本地内置 Chinese-CLIP ViT-B/16 (ONNX · 512维)"
    if mode == "cloud_api":
        provider = str(cfg.get("cloud_provider") or os.environ.get("CINEVEC_CLOUD_PROVIDER") or "dashscope")
        model = str(cfg.get("cloud_model") or os.environ.get("CINEVEC_CLOUD_MODEL") or "multimodal-embedding-v1")
        dim = int(cfg.get("cloud_dim") or settings.model_dim or 1024)
        pname = "阿里云百炼" if provider == "dashscope" else "云端 API"
        return "cloud_api", f"cloud_{provider}:{model}:{dim}", f"{pname} · {model} ({dim}维)"
    family = (settings.model_family or "embeddinggemma2").strip() or "embeddinggemma2"
    dim = int(settings.model_dim or 768)
    label = f"远程 {family} ({dim}维)"
    return "remote_http", f"{family}:{dim}", label


def get_setup_status(app) -> dict[str, Any]:
    container = app.state.container
    settings = container.settings
    data_dir = _resolve_data_dir(settings)
    cfg = read_setup_config(data_dir)
    desktop_mode = os.environ.get("CINEVEC_DESKTOP_MODE", "0").strip().lower() in {"1", "true", "yes"}
    onnx_dir = Path(cfg.get("onnx_dir") or (data_dir / "models" / LOCAL_ONNX_DIRNAME)).resolve()
    local_ready = local_onnx_files_ready(onnx_dir)

    active_mode, model_key, model_label = _active_model_info(settings, cfg)
    indexed_count = _indexed_asset_count(app)

    encoder_ready = False
    encoder_message = ""
    if active_mode == "local_onnx":
        encoder_ready = bool(local_ready and container.search._visual.available())
        encoder_message = container.search._visual.status_message() if encoder_ready else "本地 ONNX 模型尚未下载完成"
    elif active_mode == "cloud_api":
        encoder_ready = bool(container.search._visual.available())
        encoder_message = container.search._visual.status_message()
    else:
        url = (settings.clip_http_base_url or cfg.get("remote_url") or "").strip()
        if url:
            encoder_ready, encoder_message = probe_remote_encoder(url, timeout=2.0)
        else:
            encoder_ready = False
            encoder_message = "未配置远程编码器地址"

    configured = bool(cfg.get("configured")) or (not desktop_mode and encoder_ready)
    # 桌面便携版强制门禁：未完成配置或编码器未就绪时必须先完成引导；Docker 模式仅在显式打开时配置
    setup_required = desktop_mode and (not configured or not encoder_ready)

    face_enabled = True
    try:
        face_enabled = bool(container.settings_service.get().face.enabled)
    except Exception:
        face_enabled = bool(getattr(settings, "face_enabled", True))

    with _SETUP_LOCK:
        dl = dict(_DOWNLOAD_STATE)

    return {
        "desktop_mode": desktop_mode,
        "setup_required": setup_required,
        "configured": configured,
        "encoder_ready": encoder_ready,
        "encoder_message": encoder_message,
        "active_mode": active_mode if configured else "unconfigured",
        "active_model_key": model_key if configured else "",
        "active_model_label": model_label if configured else "未配置",
        "remote_url": (settings.clip_http_base_url or cfg.get("remote_url") or "http://127.0.0.1:8001"),
        "cloud_provider": str(cfg.get("cloud_provider") or "dashscope"),
        "cloud_model": str(cfg.get("cloud_model") or "multimodal-embedding-v1"),
        "cloud_endpoint": str(cfg.get("cloud_endpoint") or ""),
        "cloud_dim": int(cfg.get("cloud_dim") or 1024),
        "cloud_api_key_configured": bool(cfg.get("cloud_api_key")),
        "local_onnx_ready": local_ready,
        "local_onnx_dir": str(onnx_dir),
        "face_enabled": face_enabled,
        "face_model_name": str(getattr(settings, "face_model", "buffalo_sc") or "buffalo_sc"),
        "indexed_count": indexed_count,
        "model_locked": indexed_count > 0,
        "download": dl,
    }


def _activate_local_onnx(app, data_dir: Path, onnx_dir: Path, mirror: str) -> None:
    from app.infra.config import Settings

    payload = {
        "configured": True,
        "mode": "local_onnx",
        "locked_model_key": LOCAL_ONNX_MODEL_KEY,
        "mirror": mirror,
        "onnx_dir": str(onnx_dir),
        "updated_at": int(time.time()),
    }
    write_setup_config(data_dir, payload)
    apply_saved_setup_to_env(data_dir)
    new_settings = Settings()
    _hot_reload_container(app, new_settings)


def start_local_onnx_setup(
    app,
    *,
    mirror: str = "huggingface",
    face_enabled: bool | None = None,
    confirm_model_switch: bool = False,
) -> dict[str, Any]:
    _apply_face_setting(app, face_enabled)
    container = app.state.container
    settings = container.settings
    data_dir = _resolve_data_dir(settings)
    cfg = read_setup_config(data_dir)
    indexed_count = _indexed_asset_count(app)
    _, cur_key, _ = _active_model_info(settings, cfg)
    if indexed_count > 0 and cfg.get("configured") and cur_key != LOCAL_ONNX_MODEL_KEY and not confirm_model_switch:
        raise AppError(
            "model_locked",
            f"当前资料库已有 {indexed_count} 条已建索引（模型 {cur_key}）。随意更换模型会导致原有向量无法检索，请确认后再切换并重建索引。",
            status_code=409,
        )

    mirror_key = "hf-mirror" if str(mirror).strip().lower() == "hf-mirror" else "huggingface"
    onnx_dir = (data_dir / "models" / LOCAL_ONNX_DIRNAME).resolve()
    onnx_dir.mkdir(parents=True, exist_ok=True)

    # 如果本地模型文件已完整存在，直接秒启用！
    if local_onnx_files_ready(onnx_dir):
        _activate_local_onnx(app, data_dir, onnx_dir, mirror_key)
        with _SETUP_LOCK:
            _DOWNLOAD_STATE.update(
                {
                    "status": "done",
                    "file": "已就绪",
                    "file_index": len(LOCAL_ONNX_FILES),
                    "file_total": len(LOCAL_ONNX_FILES),
                    "percent": 100.0,
                    "speed_bps": 0,
                    "mirror": mirror_key,
                    "error": "",
                }
            )
        return get_setup_status(app)

    with _SETUP_LOCK:
        if _DOWNLOAD_STATE.get("status") == "downloading":
            return get_setup_status(app)
        total_approx = sum(int(f["approx_bytes"]) for f in LOCAL_ONNX_FILES)
        _DOWNLOAD_STATE.update(
            {
                "status": "downloading",
                "file": LOCAL_ONNX_FILES[0]["filename"],
                "file_index": 1,
                "file_total": len(LOCAL_ONNX_FILES),
                "bytes_done": 0,
                "bytes_total": total_approx,
                "percent": 0.0,
                "speed_bps": 0,
                "mirror": mirror_key,
                "error": "",
            }
        )

    def _download_worker() -> None:
        host = MIRROR_HOSTS[mirror_key]
        completed_bytes = 0
        try:
            for idx, spec in enumerate(LOCAL_ONNX_FILES, start=1):
                fname = spec["filename"]
                dest = onnx_dir / fname
                if dest.is_file() and dest.stat().st_size >= 1024:
                    completed_bytes += dest.stat().st_size
                    with _SETUP_LOCK:
                        _DOWNLOAD_STATE["file_index"] = idx
                        _DOWNLOAD_STATE["file"] = fname
                        _DOWNLOAD_STATE["bytes_done"] = completed_bytes
                    continue

                url = f"{host}/{spec['repo_path']}"
                part = dest.with_suffix(dest.suffix + ".part")
                req = urllib.request.Request(url, headers={"User-Agent": "CineVec-Desktop/1.9"})
                t_start = time.monotonic()
                file_done = 0
                with urllib.request.urlopen(req, timeout=60) as resp:
                    cl = int(resp.headers.get("Content-Length") or spec["approx_bytes"])
                    with _SETUP_LOCK:
                        rem_approx = sum(int(f["approx_bytes"]) for f in LOCAL_ONNX_FILES[idx:])
                        _DOWNLOAD_STATE["file_index"] = idx
                        _DOWNLOAD_STATE["file"] = fname
                        _DOWNLOAD_STATE["bytes_total"] = completed_bytes + cl + rem_approx
                    with open(part, "wb") as fh:
                        while True:
                            chunk = resp.read(256 * 1024)
                            if not chunk:
                                break
                            fh.write(chunk)
                            file_done += len(chunk)
                            elapsed = max(time.monotonic() - t_start, 0.05)
                            cur_done = completed_bytes + file_done
                            with _SETUP_LOCK:
                                tot = max(int(_DOWNLOAD_STATE["bytes_total"]), cur_done, 1)
                                _DOWNLOAD_STATE["bytes_done"] = cur_done
                                _DOWNLOAD_STATE["percent"] = round(min(99.5, cur_done * 100.0 / tot), 1)
                                _DOWNLOAD_STATE["speed_bps"] = int(file_done / elapsed)
                part.replace(dest)
                completed_bytes += file_done

            _activate_local_onnx(app, data_dir, onnx_dir, mirror_key)
            with _SETUP_LOCK:
                _DOWNLOAD_STATE.update(
                    {
                        "status": "done",
                        "file": "模型初始化完成",
                        "file_index": len(LOCAL_ONNX_FILES),
                        "percent": 100.0,
                        "speed_bps": 0,
                        "error": "",
                    }
                )
        except Exception as exc:
            with _SETUP_LOCK:
                _DOWNLOAD_STATE.update(
                    {
                        "status": "error",
                        "speed_bps": 0,
                        "error": f"下载失败：{exc}（可切换镜像源重试）",
                    }
                )

    threading.Thread(target=_download_worker, name="cinevec-model-download", daemon=True).start()
    return get_setup_status(app)


def connect_remote_setup(
    app,
    *,
    url: str,
    preset: str = "embeddinggemma2",
    face_enabled: bool | None = None,
    confirm_model_switch: bool = False,
) -> dict[str, Any]:
    from app.infra.config import Settings

    _apply_face_setting(app, face_enabled)

    clean_url = (url or "").strip().rstrip("/")
    clean_preset = (preset or "embeddinggemma2").strip() or "embeddinggemma2"
    ok, msg = probe_remote_encoder(clean_url, timeout=4.0)
    if not ok:
        raise AppError("dependency_unavailable", f"远程模型服务未连通：{msg}", status_code=503)

    container = app.state.container
    settings = container.settings
    data_dir = _resolve_data_dir(settings)
    cfg = read_setup_config(data_dir)
    indexed_count = _indexed_asset_count(app)
    _, cur_key, _ = _active_model_info(settings, cfg)
    target_dim = 512 if "clip" in clean_preset.lower() else 768
    target_key = f"{clean_preset}:{target_dim}"
    if indexed_count > 0 and cfg.get("configured") and cur_key != target_key and not confirm_model_switch:
        raise AppError(
            "model_locked",
            f"当前资料库已有 {indexed_count} 条已建索引（模型 {cur_key}）。更换模型会导致原有向量失效，请确认后再切换。",
            status_code=409,
        )

    payload = {
        "configured": True,
        "mode": "remote_http",
        "locked_model_key": target_key,
        "remote_url": clean_url,
        "remote_preset": clean_preset,
        "updated_at": int(time.time()),
    }
    write_setup_config(data_dir, payload)
    apply_saved_setup_to_env(data_dir)
    new_settings = Settings()
    _hot_reload_container(app, new_settings)
    return get_setup_status(app)


def connect_cloud_setup(
    app,
    *,
    provider: str = "dashscope",
    api_key: str,
    model: str = "multimodal-embedding-v1",
    endpoint: str = "",
    dim: int = 1024,
    face_enabled: bool | None = None,
    confirm_model_switch: bool = False,
) -> dict[str, Any]:
    from app.infra.cloud_embedding import CloudMultimodalVisualEncoder, DASHSCOPE_DEFAULT_ENDPOINT, DASHSCOPE_DEFAULT_MODEL
    from app.infra.config import Settings

    _apply_face_setting(app, face_enabled)

    clean_provider = (provider or "dashscope").strip().lower()
    if clean_provider not in {"dashscope", "openai_compat"}:
        clean_provider = "openai_compat"
    clean_key = (api_key or "").strip()
    if not clean_key:
        raise AppError("invalid", "请填写 API Key。", status_code=400)
    clean_endpoint = (endpoint or "").strip()
    clean_model = (model or "").strip()
    if clean_provider == "dashscope":
        clean_endpoint = clean_endpoint or DASHSCOPE_DEFAULT_ENDPOINT
        clean_model = clean_model or DASHSCOPE_DEFAULT_MODEL
    else:
        if not clean_endpoint or not clean_model:
            raise AppError("invalid", "OpenAI 兼容接口需要填写接口地址（Endpoint）和模型名（Model）。", status_code=400)

    # 实际发一次轻量探针请求验证 API Key，并自动获取真实向量维度
    probe_enc = CloudMultimodalVisualEncoder(
        provider=clean_provider,
        api_key=clean_key,
        endpoint=clean_endpoint,
        model=clean_model,
        dim=int(dim or 1024),
        timeout=15.0,
    )
    actual_dim = probe_enc.probe_actual_dim()

    container = app.state.container
    settings = container.settings
    data_dir = _resolve_data_dir(settings)
    cfg = read_setup_config(data_dir)
    indexed_count = _indexed_asset_count(app)
    _, cur_key, _ = _active_model_info(settings, cfg)
    target_key = f"cloud_{clean_provider}:{clean_model}:{actual_dim}"
    if indexed_count > 0 and cfg.get("configured") and cur_key != target_key and not confirm_model_switch:
        raise AppError(
            "model_locked",
            f"当前资料库已有 {indexed_count} 条已建索引（模型 {cur_key}）。更换模型会导致原有向量失效，请确认后再切换。",
            status_code=409,
        )

    payload = {
        "configured": True,
        "mode": "cloud_api",
        "locked_model_key": target_key,
        "cloud_provider": clean_provider,
        "cloud_api_key": clean_key,
        "cloud_endpoint": clean_endpoint,
        "cloud_model": clean_model,
        "cloud_dim": actual_dim,
        "updated_at": int(time.time()),
    }
    write_setup_config(data_dir, payload)
    apply_saved_setup_to_env(data_dir)
    new_settings = Settings()
    _hot_reload_container(app, new_settings)
    return get_setup_status(app)
