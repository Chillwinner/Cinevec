from __future__ import annotations

import hashlib
import io
import json
import os
import platform
import re
import shutil
import stat
import subprocess
import sys
import threading
import urllib.request
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from app.domain.errors import AppError, NotFoundError
from app.infra.clock import iso

PLUGIN_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
MASK_SENTINEL = "••••••••"

OFFICIAL_GITHUB_PLUGINS: tuple[dict[str, Any], ...] = (
    {
        "id": "cinegram",
        "name": "CineGram",
        "version": "1.2.0",
        "description": "Telegram 群组/频道媒体采集、预览与 Bot 搜片插件（支持保留外链或保存本地原片）。",
        "runtime": "binary",
        "capabilities": ["ingest", "resolver", "daemon"],
        "repo_url": "https://github.com/Chillwinner/CineGram",
        "registry_url": "https://raw.githubusercontent.com/Chillwinner/CineGram/main/registry.json",
        "download_url": "https://github.com/Chillwinner/CineGram/releases/latest/download/cinegram-universal.zip",
        "sha256": "",
    },
    {
        "id": "cinechat",
        "name": "CineChat",
        "version": "1.0.2",
        "description": "微信 / QQ 本地聊天记录与缓存图片视频导入插件，按时间线浏览并保留聊天上下文。",
        "runtime": "binary",
        "capabilities": ["ingest"],
        "repo_url": "https://github.com/Chillwinner/CineChat",
        "registry_url": "https://raw.githubusercontent.com/Chillwinner/CineChat/main/registry.json",
        "download_url": "https://github.com/Chillwinner/CineChat/releases/latest/download/cinechat-universal.zip",
        "sha256": "",
    },
    {
        "id": "cinealist",
        "name": "CineAlist",
        "version": "1.0.0",
        "description": "OpenList / Alist V3 网盘媒体浏览、递归扫描导入与在线预览播放插件。",
        "runtime": "binary",
        "capabilities": ["ingest", "resolver"],
        "repo_url": "https://github.com/Chillwinner/CineAlist",
        "registry_url": "https://raw.githubusercontent.com/Chillwinner/CineAlist/main/registry.json",
        "download_url": "https://github.com/Chillwinner/CineAlist/releases/latest/download/cinealist-universal.zip",
        "sha256": "",
    },
)


def _platform_key() -> str:
    sys_name = platform.system().lower()
    if sys_name.startswith("win"):
        os_key = "windows"
    elif sys_name == "darwin":
        os_key = "darwin"
    else:
        os_key = "linux"
    mach = platform.machine().lower()
    if mach in {"amd64", "x86_64", "x64"}:
        arch = "amd64"
    elif mach in {"arm64", "aarch64"}:
        arch = "arm64"
    else:
        arch = mach or "amd64"
    return f"{os_key}_{arch}"


def _safe_extract_zip(zip_bytes: bytes, dest_dir: Path) -> None:
    """Extract zip safely into dest_dir, blocking Zip-Slip, absolute paths, and symlinks."""
    dest_resolved = dest_dir.resolve()
    dest_resolved.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        for info in zf.infolist():
            name = info.filename
            if not name or name.startswith("/") or name.startswith("\\"):
                raise AppError("invalid_plugin", f"插件包包含非法绝对路径：{name}")
            # Reject symlinks (Unix mode 0o120000)
            if (info.external_attr >> 16) & 0o170000 == 0o120000:
                raise AppError("invalid_plugin", f"插件包不允许包含符号链接：{name}")
            target = (dest_resolved / name).resolve()
            if target != dest_resolved and dest_resolved not in target.parents:
                raise AppError("invalid_plugin", f"检测到路径穿越，已拒绝安装：{name}")
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info, "r") as src, open(target, "wb") as dst:
                    shutil.copyfileobj(src, dst)
                # Preserve executable bit on POSIX
                unix_mode = (info.external_attr >> 16) & 0o777
                if unix_mode & 0o111 and os.name != "nt":
                    os.chmod(target, target.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP)


class PluginHostService:
    """通用中立插件宿主服务：仓库源管理、热插拔装卸、自动签发隔离 Token、按需 Runner 与可选轻量 Daemon。"""

    def __init__(
        self,
        conn,
        plugins_root: Path,
        *,
        api_tokens=None,
        metadata=None,
        lifecycle=None,
        api_base_url: str = "http://127.0.0.1:8008",
    ) -> None:
        self._conn = conn
        self._root = plugins_root
        self._root.mkdir(parents=True, exist_ok=True)
        self._api_tokens = api_tokens
        self._metadata = metadata
        self._lifecycle = lifecycle
        self._api_base_url = api_base_url.rstrip("/")
        self._lock = threading.RLock()
        self._plugin_locks: dict[str, threading.Lock] = {}
        self._daemons: dict[str, subprocess.Popen] = {}
        self._active_runs: dict[str, subprocess.Popen] = {}
        self._daemon_logs: dict[str, list[str]] = {}
        self._ephemeral_runs: dict[str, dict[str, Any]] = {}

    # ------------------------------------------------------------------
    # Registries & Marketplace
    # ------------------------------------------------------------------
    def list_registries(self) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT id, name, url, created_at FROM plugin_registries ORDER BY created_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]

    def add_registry(self, url: str, name: str | None = None) -> dict[str, Any]:
        cleaned = (url or "").strip()
        if not cleaned.startswith(("http://", "https://", "file://")):
            raise AppError("invalid", "仓库源地址必须以 http://、https:// 或 file:// 开头。")
        rid = str(uuid.uuid4())
        label = (name or "").strip() or cleaned.rsplit("/", 2)[-2] if "/" in cleaned else cleaned
        ts = iso()
        try:
            self._conn.execute(
                "INSERT INTO plugin_registries(id, name, url, created_at) VALUES (?, ?, ?, ?)",
                (rid, label[:64], cleaned, ts),
            )
            self._conn.commit()
        except Exception as exc:
            raise AppError("conflict", "该插件仓库源已存在。") from exc
        return {"id": rid, "name": label[:64], "url": cleaned, "created_at": ts}

    def remove_registry(self, registry_id: str) -> bool:
        cur = self._conn.execute("DELETE FROM plugin_registries WHERE id = ?", (registry_id,))
        self._conn.commit()
        return cur.rowcount > 0

    def _read_url_bytes(self, url: str, timeout: int = 20) -> bytes:
        if url.startswith("file://"):
            p = Path(urllib.request.url2pathname(url[7:]))
            return p.read_bytes()
        req = urllib.request.Request(url, headers={"User-Agent": "CineVec-PluginHost/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()

    def _resolve_official_plugin(self, spec: dict[str, Any], installed_map: dict[str, Any]) -> dict[str, Any]:
        pid = spec["id"]
        merged = dict(spec)
        reg_url = spec.get("registry_url") or ""
        if reg_url:
            try:
                raw = self._read_url_bytes(reg_url, timeout=4)
                data = json.loads(raw.decode("utf-8"))
                plugins = data.get("plugins") if isinstance(data, dict) else []
                if isinstance(plugins, list):
                    for entry in plugins:
                        if isinstance(entry, dict) and str(entry.get("id") or "").strip() == pid:
                            if entry.get("version"):
                                merged["version"] = str(entry["version"])
                            if entry.get("download_url"):
                                merged["download_url"] = str(entry["download_url"])
                            if entry.get("downloads"):
                                merged["downloads"] = entry["downloads"]
                            if entry.get("sha256"):
                                merged["sha256"] = str(entry["sha256"])
                            if entry.get("capabilities"):
                                merged["capabilities"] = list(entry["capabilities"])
                            break
            except Exception:
                # GitHub 慢或离线时平滑回退到内置 latest Release 地址，保证默认 3 个官方插件始终秒开可点
                pass
        inst = installed_map.get(pid)
        return {
            "id": pid,
            "name": merged.get("name") or pid,
            "version": str(merged.get("version") or "1.0.0"),
            "description": merged.get("description") or "",
            "capabilities": merged.get("capabilities") or [],
            "runtime": merged.get("runtime") or "binary",
            "download_url": merged.get("download_url") or "",
            "downloads": merged.get("downloads") or {},
            "sha256": merged.get("sha256") or "",
            "repo_url": merged.get("repo_url") or "",
            "official": True,
            "registry_id": "official-github",
            "registry_name": "GitHub 官方",
            "installed": inst is not None,
            "installed_version": inst["version"] if inst else None,
            "enabled": bool(inst["enabled"]) if inst else False,
        }

    def fetch_marketplace(self) -> dict[str, Any]:
        registries = self.list_registries()
        installed_map = {p["id"]: p for p in self.list_installed()}
        items: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []

        # 1. 默认并行拉取 3 个官方 GitHub 开源插件（带短超时回退）
        with ThreadPoolExecutor(max_workers=len(OFFICIAL_GITHUB_PLUGINS)) as pool:
            official_items = list(
                pool.map(lambda spec: self._resolve_official_plugin(spec, installed_map), OFFICIAL_GITHUB_PLUGINS)
            )
        items.extend(official_items)
        official_reg_urls = {spec["registry_url"].strip().lower() for spec in OFFICIAL_GITHUB_PLUGINS if spec.get("registry_url")}

        # 2. 用户额外粘贴的第三方仓库源
        for reg in registries:
            if (reg.get("url") or "").strip().lower() in official_reg_urls:
                continue
            try:
                raw = self._read_url_bytes(reg["url"], timeout=12)
                data = json.loads(raw.decode("utf-8"))
                plugins = data.get("plugins") if isinstance(data, dict) else []
                if not isinstance(plugins, list):
                    continue
                for entry in plugins:
                    if not isinstance(entry, dict) or not entry.get("id"):
                        continue
                    pid = str(entry["id"]).strip()
                    inst = installed_map.get(pid)
                    items.append(
                        {
                            "id": pid,
                            "name": entry.get("name") or pid,
                            "version": str(entry.get("version") or "0.1.0"),
                            "description": entry.get("description") or "",
                            "capabilities": entry.get("capabilities") or [],
                            "runtime": entry.get("runtime") or "binary",
                            "download_url": entry.get("download_url") or "",
                            "downloads": entry.get("downloads") or {},
                            "sha256": entry.get("sha256") or "",
                            "repo_url": entry.get("repo_url") or "",
                            "official": False,
                            "registry_id": reg["id"],
                            "registry_name": reg["name"],
                            "installed": inst is not None,
                            "installed_version": inst["version"] if inst else None,
                            "enabled": bool(inst["enabled"]) if inst else False,
                        }
                    )
            except Exception as exc:
                errors.append({"registry_id": reg["id"], "url": reg["url"], "error": str(exc)})
        return {"items": items, "registries": registries, "errors": errors}

    # ------------------------------------------------------------------
    # Install / Uninstall / Enable / Config
    # ------------------------------------------------------------------
    def install_from_url(self, download_url: str, expected_sha256: str | None = None) -> dict[str, Any]:
        cleaned = (download_url or "").strip()
        if not cleaned.startswith(("http://", "https://", "file://")):
            raise AppError("invalid", "下载地址无效。")
        blob = self._read_url_bytes(cleaned, timeout=60)
        return self.install_from_zip(blob, source_url=cleaned, expected_sha256=expected_sha256)

    def install_from_zip(
        self,
        zip_bytes: bytes,
        *,
        source_url: str | None = None,
        expected_sha256: str | None = None,
    ) -> dict[str, Any]:
        if not zip_bytes:
            raise AppError("invalid_plugin", "插件包为空。")
        if expected_sha256 and expected_sha256.strip():
            actual = hashlib.sha256(zip_bytes).hexdigest().lower()
            if actual != expected_sha256.strip().lower():
                raise AppError("invalid_plugin", "插件包 SHA-256 校验失败，已拒绝安装。")

        # Read manifest.json first from zip
        try:
            with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
                names = zf.namelist()
                manifest_name = next((n for n in names if n == "manifest.json"), None)
                strip_prefix = ""
                if manifest_name is None:
                    # Support single top-level folder inside zip
                    candidates = [n for n in names if n.endswith("/manifest.json") and n.count("/") == 1]
                    if candidates:
                        manifest_name = candidates[0]
                        strip_prefix = manifest_name.rsplit("/", 1)[0] + "/"
                if not manifest_name:
                    raise AppError("invalid_plugin", "插件包根目录缺少 manifest.json。")
                manifest = json.loads(zf.read(manifest_name).decode("utf-8"))
        except AppError:
            raise
        except Exception as exc:
            raise AppError("invalid_plugin", f"无法解析插件包或 manifest.json：{exc}") from exc

        if not isinstance(manifest, dict):
            raise AppError("invalid_plugin", "manifest.json 格式无效。")
        pid = str(manifest.get("id") or "").strip().lower()
        if not PLUGIN_ID_RE.match(pid):
            raise AppError("invalid_plugin", "插件 id 必须是小写字母/数字/短横线（1-48 字符）。")
        name = str(manifest.get("name") or pid).strip()
        version = str(manifest.get("version") or "0.1.0").strip()
        description = str(manifest.get("description") or "").strip()

        plugin_dir = (self._root / pid).resolve()
        data_dir = (self._root / "_data" / pid).resolve()
        data_dir.mkdir(parents=True, exist_ok=True)
        # Migrate legacy .data folder once if present
        legacy_data = plugin_dir / ".data"
        if legacy_data.exists():
            for child in legacy_data.iterdir():
                dst = data_dir / child.name
                if not dst.exists():
                    shutil.move(str(child), str(dst))

        self.stop_daemon(pid)
        if plugin_dir.exists():
            shutil.rmtree(plugin_dir, ignore_errors=True)
        plugin_dir.mkdir(parents=True, exist_ok=True)

        if strip_prefix:
            # Extract stripping single root folder
            tmp_dir = self._root / f".tmp_ext_{pid}_{uuid.uuid4().hex[:8]}"
            try:
                _safe_extract_zip(zip_bytes, tmp_dir)
                inner = tmp_dir / strip_prefix.rstrip("/")
                for child in inner.iterdir():
                    shutil.move(str(child), str(plugin_dir / child.name))
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)
        else:
            _safe_extract_zip(zip_bytes, plugin_dir)

        existing = self._conn.execute("SELECT * FROM installed_plugins WHERE id = ?", (pid,)).fetchone()
        token_id = existing["api_token_id"] if existing else None
        token_secret = existing["api_token_secret"] if existing else None
        config_json = existing["config_json"] if existing else "{}"

        if not token_secret and self._api_tokens is not None:
            minted = self._api_tokens.create(f"plugin:{pid}")
            token_id = minted["id"]
            token_secret = minted["token"]

        ts = iso()
        if existing:
            self._conn.execute(
                """
                UPDATE installed_plugins
                SET name=?, version=?, description=?, manifest_json=?, api_token_id=?, api_token_secret=?,
                    install_dir=?, source_url=?, updated_at=?
                WHERE id=?
                """,
                (
                    name,
                    version,
                    description,
                    json.dumps(manifest, ensure_ascii=False),
                    token_id,
                    token_secret,
                    str(plugin_dir),
                    source_url,
                    ts,
                    pid,
                ),
            )
        else:
            self._conn.execute(
                """
                INSERT INTO installed_plugins(
                    id, name, version, description, enabled, manifest_json, config_json,
                    api_token_id, api_token_secret, install_dir, source_url, installed_at, updated_at
                ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pid,
                    name,
                    version,
                    description,
                    json.dumps(manifest, ensure_ascii=False),
                    config_json,
                    token_id,
                    token_secret,
                    str(plugin_dir),
                    source_url,
                    ts,
                    ts,
                ),
            )
        self._conn.commit()
        return self.get_plugin(pid)

    def _row_to_plugin(self, row, *, include_secret: bool = False) -> dict[str, Any]:
        manifest = json.loads(row["manifest_json"] or "{}")
        raw_cfg = json.loads(row["config_json"] or "{}")
        masked_cfg = self._mask_config(manifest, raw_cfg)
        pid = row["id"]
        d_status = self.daemon_status(pid)
        out = {
            "id": pid,
            "name": row["name"],
            "version": row["version"],
            "description": row["description"] or "",
            "enabled": bool(row["enabled"]),
            "manifest": manifest,
            "config": masked_cfg,
            "capabilities": manifest.get("capabilities") or [],
            "nav_entry": manifest.get("nav_entry"),
            "workspace": manifest.get("workspace"),
            "runtime": manifest.get("runtime") or "binary",
            "daemon": d_status,
            "source_url": row["source_url"],
            "installed_at": row["installed_at"],
            "updated_at": row["updated_at"],
        }
        if include_secret:
            out["_raw_config"] = raw_cfg
            out["_api_token_secret"] = row["api_token_secret"]
            out["_install_dir"] = row["install_dir"]
        return out

    def _mask_config(self, manifest: dict[str, Any], cfg: dict[str, Any]) -> dict[str, Any]:
        secret_keys = {
            f["key"]
            for f in (manifest.get("config_schema") or [])
            if isinstance(f, dict) and f.get("type") == "password" and f.get("key")
        }
        out = dict(cfg)
        for k in secret_keys:
            if out.get(k):
                out[k] = MASK_SENTINEL
        return out

    def list_installed(self) -> list[dict[str, Any]]:
        rows = self._conn.execute("SELECT * FROM installed_plugins ORDER BY installed_at ASC").fetchall()
        return [self._row_to_plugin(r) for r in rows]

    def list_nav_pages(self) -> list[dict[str, Any]]:
        pages: list[dict[str, Any]] = []
        for p in self.list_installed():
            if not p["enabled"]:
                continue
            nav = p.get("nav_entry")
            if isinstance(nav, dict) and nav.get("label"):
                pages.append(
                    {
                        "id": p["id"],
                        "name": p["name"],
                        "label": nav["label"],
                        "icon": nav.get("icon") or "puzzle",
                        "workspace": p.get("workspace") or "generic",
                    }
                )
        return pages

    def get_plugin(self, plugin_id: str, *, include_secret: bool = False) -> dict[str, Any]:
        row = self._conn.execute("SELECT * FROM installed_plugins WHERE id = ?", (plugin_id,)).fetchone()
        if not row:
            raise NotFoundError(f"插件不存在：{plugin_id}")
        return self._row_to_plugin(row, include_secret=include_secret)

    def set_enabled(self, plugin_id: str, enabled: bool) -> dict[str, Any]:
        self.get_plugin(plugin_id)
        if not enabled:
            self.stop_daemon(plugin_id)
        self._conn.execute(
            "UPDATE installed_plugins SET enabled = ?, updated_at = ? WHERE id = ?",
            (1 if enabled else 0, iso(), plugin_id),
        )
        self._conn.commit()
        return self.get_plugin(plugin_id)

    def update_config(
        self,
        plugin_id: str,
        updates: dict[str, Any],
        *,
        vault_unlocked: bool = False,
    ) -> dict[str, Any]:
        plugin = self.get_plugin(plugin_id, include_secret=True)
        manifest = plugin["manifest"]
        cur = dict(plugin["_raw_config"])
        secret_keys = {
            f["key"]
            for f in (manifest.get("config_schema") or [])
            if isinstance(f, dict) and f.get("type") == "password" and f.get("key")
        }
        for k, v in (updates or {}).items():
            if k == "default_private" and not vault_unlocked:
                continue
            if k in secret_keys and v == MASK_SENTINEL:
                continue
            cur[k] = v
        self._conn.execute(
            "UPDATE installed_plugins SET config_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(cur, ensure_ascii=False), iso(), plugin_id),
        )
        self._conn.commit()
        return self.get_plugin(plugin_id)

    def uninstall(self, plugin_id: str, *, exclude_assets: bool = False) -> dict[str, Any]:
        row = self._conn.execute("SELECT * FROM installed_plugins WHERE id = ?", (plugin_id,)).fetchone()
        if not row:
            raise NotFoundError(f"插件不存在：{plugin_id}")
        self.stop_daemon(plugin_id)
        with self._lock:
            for run_id, proc in list(self._active_runs.items()):
                if run_id.startswith(f"{plugin_id}:"):
                    try:
                        proc.terminate()
                    except Exception:
                        pass
        token_id = row["api_token_id"]
        if token_id and self._api_tokens is not None:
            try:
                self._api_tokens.revoke(token_id)
            except Exception:
                pass
        install_dir = Path(row["install_dir"]).resolve()
        root_resolved = self._root.resolve()
        if root_resolved in install_dir.parents and install_dir.exists():
            shutil.rmtree(install_dir, ignore_errors=True)
        self._conn.execute("DELETE FROM plugin_runs WHERE plugin_id = ?", (plugin_id,))
        self._conn.execute("DELETE FROM installed_plugins WHERE id = ?", (plugin_id,))
        self._conn.commit()

        excluded_count = 0
        if exclude_assets and self._metadata is not None and self._lifecycle is not None:
            assets = self._metadata.list_assets(plugin_id=plugin_id, excluded=False, include_private=True, limit=5000)
            for a in assets:
                try:
                    self._lifecycle.exclude_asset(a.id)
                    excluded_count += 1
                except Exception:
                    pass
        return {"deleted": True, "plugin_id": plugin_id, "excluded_assets": excluded_count}

    # ------------------------------------------------------------------
    # Runner & Daemon Execution
    # ------------------------------------------------------------------
    def _resolve_command(self, plugin: dict[str, Any], action_id: str) -> list[str]:
        manifest = plugin["manifest"]
        install_dir = Path(plugin["_install_dir"]).resolve()
        entry = manifest.get("entry")
        if isinstance(entry, dict):
            pkey = _platform_key()
            rel = entry.get(pkey) or entry.get("default")
        elif isinstance(entry, str):
            rel = entry
        else:
            rel = None
        if not rel:
            raise AppError("invalid_plugin", f"插件未提供当前平台（{_platform_key()}）的可执行入口。")
        exe_path = (install_dir / rel).resolve()
        if install_dir not in exe_path.parents or not exe_path.exists():
            raise AppError("invalid_plugin", f"插件入口不存在或越界：{rel}")
        if exe_path.suffix.lower() == ".py":
            return [sys.executable, str(exe_path), action_id]
        return [str(exe_path), action_id]

    def _build_env(self, plugin: dict[str, Any]) -> dict[str, str]:
        data_dir = (self._root / "_data" / plugin["id"]).resolve()
        data_dir.mkdir(parents=True, exist_ok=True)
        env = dict(os.environ)
        env["CINEVEC_API_URL"] = self._api_base_url
        env["CINEVEC_API_TOKEN"] = str(plugin.get("_api_token_secret") or "")
        env["CINEVEC_PLUGIN_ID"] = plugin["id"]
        env["CINEVEC_PLUGIN_DATA_DIR"] = str(data_dir)
        env["CINEVEC_PLUGIN_CONFIG"] = json.dumps(plugin.get("_raw_config") or {}, ensure_ascii=False)
        try:
            from app.infra.ffmpeg_tools import resolve_ffmpeg

            env["CINEVEC_FFMPEG_PATH"] = resolve_ffmpeg(getattr(self, "_settings", None))
        except Exception:
            pass
        return env

    def _annotate_candidates(self, result: Any) -> Any:
        if not isinstance(result, dict) or not isinstance(result.get("candidates"), list) or self._metadata is None:
            return result
        ref_ids = [str(c.get("ref_id") or "").strip() for c in result["candidates"] if isinstance(c, dict) and c.get("ref_id")]
        if not ref_ids:
            return result
        finder = getattr(self._metadata, "find_assets_by_ref_ids", None)
        existing: set[str] = set()
        if callable(finder):
            found = finder(ref_ids)
            if isinstance(found, dict):
                existing = set(found.keys())
        for c in result["candidates"]:
            if isinstance(c, dict) and c.get("ref_id"):
                c["already_imported"] = str(c["ref_id"]) in existing
        return result

    def _get_plugin_lock(self, plugin_id: str) -> threading.Lock:
        with self._lock:
            lk = self._plugin_locks.get(plugin_id)
            if lk is None:
                lk = threading.Lock()
                self._plugin_locks[plugin_id] = lk
            return lk

    def run_action_sync(
        self,
        plugin_id: str,
        action_id: str,
        payload: dict[str, Any] | None = None,
        *,
        timeout: int = 45,
    ) -> dict[str, Any]:
        with self._get_plugin_lock(plugin_id):
            return self._run_action_sync_locked(plugin_id, action_id, payload, timeout=timeout)

    def _run_action_sync_locked(
        self,
        plugin_id: str,
        action_id: str,
        payload: dict[str, Any] | None = None,
        *,
        timeout: int = 45,
    ) -> dict[str, Any]:
        plugin = self.get_plugin(plugin_id, include_secret=True)
        if not plugin["enabled"]:
            raise AppError("disabled", "该插件已停用。")
        cmd = self._resolve_command(plugin, action_id)
        env = self._build_env(plugin)
        stdin_bytes = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
        try:
            proc = subprocess.run(
                cmd,
                input=stdin_bytes,
                capture_output=True,
                env=env,
                cwd=plugin["_install_dir"],
                timeout=timeout,
                shell=False,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0,
            )
        except subprocess.TimeoutExpired as exc:
            raise AppError("timeout", f"插件动作 {action_id} 执行超时。") from exc

        logs: list[str] = []
        result_data: Any = None
        last_err: str | None = None
        last_err_code: str | None = None
        last_err_permanent: bool = False
        for raw_line in proc.stdout.decode("utf-8", errors="replace").splitlines():
            line = raw_line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
                mtype = msg.get("type")
                if mtype == "result":
                    result_data = msg.get("data")
                elif mtype == "error":
                    last_err = str(msg.get("message") or "插件返回错误")
                    if msg.get("code"):
                        last_err_code = str(msg.get("code"))
                    last_err_permanent = bool(msg.get("permanent", False))
                elif mtype == "log":
                    logs.append(str(msg.get("message") or ""))
                else:
                    # Direct JSON object fallback
                    if result_data is None:
                        result_data = msg
            except json.JSONDecodeError:
                logs.append(line)

        if proc.returncode != 0:
            stderr_text = proc.stderr.decode("utf-8", errors="replace").strip()
            err_code = last_err_code or "plugin_error"
            status_code = 404 if (last_err_permanent and err_code == "not_found") else 400
            raise AppError(err_code, last_err or stderr_text or f"插件退出码 {proc.returncode}", status_code)

        if last_err:
            err_code = last_err_code or "plugin_error"
            status_code = 404 if (last_err_permanent and err_code == "not_found") else 400
            raise AppError(err_code, last_err, status_code)

        result_data = self._annotate_candidates(result_data)
        return {"ok": True, "plugin_id": plugin_id, "action_id": action_id, "data": result_data, "logs": logs[-100:]}

    def start_action_async(
        self,
        plugin_id: str,
        action_id: str,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        plugin = self.get_plugin(plugin_id, include_secret=True)
        if not plugin["enabled"]:
            raise AppError("disabled", "该插件已停用。")
        cmd = self._resolve_command(plugin, action_id)
        env = self._build_env(plugin)
        run_id = str(uuid.uuid4())
        ts = iso()
        is_ephemeral = action_id in {"list_media", "auth_qr_login"}
        if is_ephemeral:
            with self._lock:
                # Keep at most 12 recent ephemeral runs in RAM (zero disk/SQLite writes!)
                if len(self._ephemeral_runs) >= 12:
                    oldest_key = next(iter(self._ephemeral_runs))
                    self._ephemeral_runs.pop(oldest_key, None)
                self._ephemeral_runs[run_id] = {
                    "id": run_id,
                    "plugin_id": plugin_id,
                    "action_id": action_id,
                    "status": "running",
                    "progress": 0.0,
                    "step": "启动中...",
                    "result": None,
                    "logs": [],
                    "created_at": ts,
                    "updated_at": ts,
                }
        else:
            self._conn.execute(
                """
                INSERT INTO plugin_runs(id, plugin_id, action_id, status, progress, step, result_json, logs_json, created_at, updated_at)
                VALUES (?, ?, ?, 'running', 0, '启动中...', NULL, '[]', ?, ?)
                """,
                (run_id, plugin_id, action_id, ts, ts),
            )
            self._conn.commit()

        def _save_run(st: str, prog: float, stp: str, res_data: Any, log_lines: list[str]) -> None:
            now_ts = iso()
            if is_ephemeral:
                with self._lock:
                    rec = self._ephemeral_runs.get(run_id)
                    if rec is not None:
                        rec["status"] = st
                        rec["progress"] = prog
                        rec["step"] = stp
                        rec["result"] = res_data
                        rec["logs"] = list(log_lines[-100:])
                        rec["updated_at"] = now_ts
            else:
                self._conn.execute(
                    "UPDATE plugin_runs SET status=?, progress=?, step=?, result_json=?, logs_json=?, updated_at=? WHERE id=?",
                    (
                        st,
                        prog,
                        stp,
                        json.dumps(res_data, ensure_ascii=False) if res_data is not None else None,
                        json.dumps(log_lines[-100:], ensure_ascii=False),
                        now_ts,
                        run_id,
                    ),
                )
                self._conn.commit()

        def _worker() -> None:
            logs: list[str] = []
            result_data: Any = None
            pipeline_data: dict[str, Any] | None = None
            status = "completed"
            step = "已完成"
            progress = 1.0
            proc: subprocess.Popen | None = None
            use_lock = action_id not in {"auth_qr_login", "list_media"}
            lk = self._get_plugin_lock(plugin_id) if use_lock else None
            if lk is not None:
                lk.acquire()
            try:
                proc = subprocess.Popen(
                    cmd,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    env=env,
                    cwd=plugin["_install_dir"],
                    shell=False,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0,
                )
                with self._lock:
                    self._active_runs[f"{plugin_id}:{run_id}"] = proc
                assert proc.stdin is not None and proc.stdout is not None
                try:
                    proc.stdin.write(json.dumps(payload or {}, ensure_ascii=False).encode("utf-8"))
                    proc.stdin.close()
                except OSError:
                    try:
                        proc.stdin.close()
                    except Exception:
                        pass
                for raw in proc.stdout:
                    line = raw.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    try:
                        msg = json.loads(line)
                        mtype = msg.get("type")
                        if mtype == "progress":
                            p_val = float(msg.get("progress", progress))
                            if p_val > 1.0:
                                p_val = min(1.0, p_val / 100.0)
                            progress = max(0.0, p_val)
                            step = str(msg.get("step") or step)
                        elif mtype == "pipeline":
                            raw_pipe = msg.get("data")
                            if isinstance(raw_pipe, dict):
                                pipeline_data = raw_pipe
                                if isinstance(result_data, dict):
                                    result_data = {**result_data, "pipeline": pipeline_data}
                                else:
                                    result_data = {"pipeline": pipeline_data}
                        elif mtype == "log":
                            logs.append(str(msg.get("message") or ""))
                        elif mtype == "result":
                            result_data = self._annotate_candidates(msg.get("data"))
                            if (
                                pipeline_data is not None
                                and isinstance(result_data, dict)
                                and "pipeline" not in result_data
                            ):
                                result_data = {**result_data, "pipeline": pipeline_data}
                        elif mtype == "error":
                            status = "failed"
                            step = str(msg.get("message") or "执行失败")
                            logs.append(f"[ERROR] {step}")
                        else:
                            logs.append(line)
                    except json.JSONDecodeError:
                        logs.append(line)
                    logs = logs[-100:]
                    _save_run("running" if status != "failed" else "failed", progress, step, result_data, logs)
                rc = proc.wait()
                if rc != 0 and status != "failed":
                    status = "failed"
                    step = f"插件进程异常退出（code={rc}）"
            except Exception as exc:
                status = "failed"
                step = str(exc)
                logs.append(f"[ERROR] {exc}")
            finally:
                if proc is not None and proc.stdout is not None:
                    try:
                        proc.stdout.close()
                    except Exception:
                        pass
                if proc is not None and proc.poll() is None:
                    try:
                        proc.terminate()
                        proc.wait(timeout=2)
                    except Exception:
                        try:
                            proc.kill()
                        except Exception:
                            pass
                with self._lock:
                    self._active_runs.pop(f"{plugin_id}:{run_id}", None)
                if lk is not None:
                    lk.release()
                try:
                    _save_run(status, 1.0 if status == "completed" else progress, step, result_data, logs)
                except Exception:
                    pass

        threading.Thread(target=_worker, name=f"plugin-run-{plugin_id}", daemon=True).start()
        return self.get_run(run_id)

    def list_runs(self, plugin_id: str, limit: int = 20) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT * FROM plugin_runs WHERE plugin_id = ? ORDER BY created_at DESC LIMIT ?",
            (plugin_id, int(limit)),
        ).fetchall()
        return [self._row_to_run(r) for r in rows]

    def get_run(self, run_id: str) -> dict[str, Any]:
        with self._lock:
            ep = self._ephemeral_runs.get(run_id)
            if ep is not None:
                return dict(ep)
        row = self._conn.execute("SELECT * FROM plugin_runs WHERE id = ?", (run_id,)).fetchone()
        if not row:
            raise NotFoundError("运行记录不存在")
        return self._row_to_run(row)

    def _row_to_run(self, row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "plugin_id": row["plugin_id"],
            "action_id": row["action_id"],
            "status": row["status"],
            "progress": float(row["progress"] or 0.0),
            "step": row["step"] or "",
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "logs": json.loads(row["logs_json"] or "[]"),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    # ------------------------------------------------------------------
    # Optional Lightweight Daemon (e.g. TG Bot ~15MB Go process)
    # ------------------------------------------------------------------
    def daemon_status(self, plugin_id: str) -> dict[str, Any]:
        with self._lock:
            proc = self._daemons.get(plugin_id)
            running = proc is not None and proc.poll() is None
            if proc is not None and not running:
                self._daemons.pop(plugin_id, None)
            logs = list(self._daemon_logs.get(plugin_id) or [])[-40:]
        return {"running": running, "pid": proc.pid if running and proc else None, "logs": logs}

    def start_daemon(self, plugin_id: str) -> dict[str, Any]:
        plugin = self.get_plugin(plugin_id, include_secret=True)
        if not plugin["enabled"]:
            raise AppError("disabled", "请先启用插件。")
        with self._lock:
            existing = self._daemons.get(plugin_id)
            if existing is not None and existing.poll() is None:
                return self.daemon_status(plugin_id)
            cmd = self._resolve_command(plugin, "daemon")
            env = self._build_env(plugin)
            proc = subprocess.Popen(
                cmd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                env=env,
                cwd=plugin["_install_dir"],
                shell=False,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0,
            )
            self._daemons[plugin_id] = proc
            self._daemon_logs[plugin_id] = [f"[host] daemon started (pid={proc.pid})"]

            def _tail() -> None:
                try:
                    assert proc.stdout is not None
                    for raw in proc.stdout:
                        line = raw.decode("utf-8", errors="replace").strip()
                        if not line:
                            continue
                        with self._lock:
                            buf = self._daemon_logs.setdefault(plugin_id, [])
                            buf.append(line)
                            if len(buf) > 100:
                                del buf[:-100]
                except Exception:
                    pass
                finally:
                    try:
                        if proc.stdout is not None:
                            proc.stdout.close()
                    except Exception:
                        pass

            threading.Thread(target=_tail, name=f"plugin-daemon-{plugin_id}", daemon=True).start()
        return self.daemon_status(plugin_id)

    def stop_daemon(self, plugin_id: str) -> dict[str, Any]:
        with self._lock:
            proc = self._daemons.pop(plugin_id, None)
            if proc is not None and proc.poll() is None:
                try:
                    proc.terminate()
                    proc.wait(timeout=3)
                except Exception:
                    try:
                        proc.kill()
                    except Exception:
                        pass
                buf = self._daemon_logs.setdefault(plugin_id, [])
                buf.append("[host] daemon stopped")
        return self.daemon_status(plugin_id)

    def shutdown_all(self) -> None:
        with self._lock:
            for pid in list(self._daemons.keys()):
                self.stop_daemon(pid)
            for key, proc in list(self._active_runs.items()):
                self._active_runs.pop(key, None)
                if proc is not None and proc.poll() is None:
                    try:
                        proc.terminate()
                        proc.wait(timeout=2)
                    except Exception:
                        try:
                            proc.kill()
                        except Exception:
                            pass

    def resolve_play(self, plugin_id: str, asset, start_seconds: float = 0.0) -> dict[str, Any] | None:
        try:
            plugin = self.get_plugin(plugin_id, include_secret=True)
        except Exception:
            return None
        if not plugin["enabled"] or "resolver" not in (plugin.get("capabilities") or []):
            return None
        ext_ref = getattr(asset, "external_ref", None) or {}
        res = self.run_action_sync(
            plugin_id,
            "resolve",
            {
                "asset_id": asset.id,
                "ref_id": ext_ref.get("ref_id"),
                "locator": ext_ref.get("source_url") or ext_ref.get("locator"),
                "start_seconds": start_seconds,
            },
            timeout=15,
        )
        data = res.get("data")
        return data if isinstance(data, dict) else None

    def enrich_asset(self, plugin_id: str, asset) -> dict[str, Any] | None:
        """Neutral metadata_enricher hook: delegates enrichment to enabled external plugin runner."""
        try:
            plugin = self.get_plugin(plugin_id, include_secret=True)
        except Exception:
            return None
        if not plugin["enabled"] or "metadata_enricher" not in (plugin.get("capabilities") or []):
            return None
        ext_ref = getattr(asset, "external_ref", None) or {}
        res = self.run_action_sync(
            plugin_id,
            "enrich",
            {
                "asset_id": asset.id,
                "display_name": getattr(asset, "display_name", None) or asset.object_key,
                "object_key": asset.object_key,
                "series": getattr(asset, "series", None),
                "attributes": getattr(asset, "attributes", None) or {},
                "locator": ext_ref.get("source_url") or ext_ref.get("locator"),
            },
            timeout=20,
        )
        data = res.get("data")
        return data if isinstance(data, dict) else None
