from __future__ import annotations

import os
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.domain.errors import AppError, NotFoundError
from app.domain.models import Asset, Source
from app.infra.clock import iso, now, parse_dt

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}
VIDEO_EXTS = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".ts", ".flv"}
SUBTITLE_EXTS = {".srt", ".vtt", ".ass"}


def _kind_for_ext(ext: str) -> str | None:
    low = ext.lower()
    if low in IMAGE_EXTS:
        return "image"
    if low in VIDEO_EXTS:
        return "video"
    if low in SUBTITLE_EXTS:
        return "subtitle"
    return None


class WatchFolderService:
    """Lightweight stat-only local folder watcher with mount-loss protection and zero-copy sync."""

    def __init__(self, metadata, imports, lifecycle, tags=None, subtitles=None) -> None:
        self._metadata = metadata
        self._imports = imports
        self._lifecycle = lifecycle
        self._tags = tags
        self._subtitles = subtitles
        self._scan_lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def _source_id_for(self, folder_id: str) -> str:
        return f"watch:{folder_id}"

    def _ensure_watch_source(self, folder: dict[str, Any]) -> Source:
        sid = self._source_id_for(folder["id"])
        existing = self._metadata.get_source(sid)
        if existing is not None:
            return existing
        ts = now()
        return self._metadata.add_source(
            Source(
                id=sid,
                name=f"本地监测 · {folder['name']}",
                endpoint="local://watch",
                bucket=folder["path"],
                region="",
                role="input",
                is_platform_storage=False,
                access_key_configured=False,
                secret_configured=False,
                last_probe_status="ok",
                last_probe_message="本地监测目录已就绪",
                created_at=ts,
                updated_at=ts,
            ),
            None,
            None,
        )

    def _walk_dir(self, root: Path, *, recursive: bool, ignore_stability: bool) -> tuple[dict[str, tuple[Path, str, int, float]], dict[str, Path]]:
        media_files: dict[str, tuple[Path, str, int, float]] = {}
        subtitle_files: dict[str, Path] = {}
        cutoff = time.time() - 3.0

        def _scan_dir(current: Path) -> None:
            try:
                with os.scandir(current) as it:
                    for entry in it:
                        if entry.name.startswith("."):
                            continue
                        try:
                            if entry.is_dir(follow_symlinks=False):
                                if recursive:
                                    _scan_dir(Path(entry.path))
                                continue
                            if not entry.is_file(follow_symlinks=False):
                                continue
                            ext = Path(entry.name).suffix.lower()
                            kind = _kind_for_ext(ext)
                            if kind is None:
                                continue
                            st = entry.stat(follow_symlinks=False)
                            if not ignore_stability and st.st_mtime > cutoff:
                                continue
                            full = Path(entry.path)
                            rel_posix = full.relative_to(root).as_posix()
                            if kind == "subtitle":
                                stem_key = full.with_suffix("").relative_to(root).as_posix()
                                subtitle_files[stem_key] = full
                            else:
                                media_files[rel_posix] = (full, kind, int(st.st_size), float(st.st_mtime))
                        except OSError:
                            continue
            except OSError:
                return

        _scan_dir(root)
        return media_files, subtitle_files

    def list_folders(self) -> list[dict[str, Any]]:
        return self._metadata.list_watched_folders()

    def create_folder(
        self,
        *,
        name: str,
        path: str,
        recursive: bool = True,
        interval_seconds: int = 60,
        default_tags: list[str] | None = None,
        default_series: str | None = None,
        default_collection_id: str | None = None,
        default_private: bool = False,
        scan_now: bool = True,
    ) -> dict[str, Any]:
        raw = str(path or "").strip()
        if not raw:
            raise AppError("invalid", "请提供有效的本地目录路径。")
        root = Path(raw).expanduser().resolve()
        if not root.exists() or not root.is_dir():
            raise AppError("invalid", f"本地目录不存在或不可访问：{raw}")
        folder = self._metadata.create_watched_folder(
            name=(name or "").strip() or root.name or str(root),
            path=str(root),
            recursive=recursive,
            interval_seconds=interval_seconds,
            default_tags=default_tags,
            default_series=default_series,
            default_collection_id=default_collection_id,
            default_private=default_private,
        )
        self._ensure_watch_source(folder)
        if scan_now:
            self.scan_folder(folder["id"], ignore_stability=True)
            folder = self._metadata.get_watched_folder(folder["id"]) or folder
        return folder

    def update_folder(self, folder_id: str, **fields: Any) -> dict[str, Any]:
        return self._metadata.update_watched_folder(folder_id, **fields)

    def delete_folder(self, folder_id: str, *, purge_assets: bool = False) -> bool:
        folder = self._metadata.get_watched_folder(folder_id)
        if folder is None:
            raise NotFoundError("监测目录不存在")
        if purge_assets:
            sid = self._source_id_for(folder_id)
            for asset in self._metadata.list_assets(sid, excluded=False, include_private=True):
                try:
                    self._lifecycle.exclude_asset(asset.id, reason="监测目录已移除")
                except Exception:
                    pass
        return self._metadata.delete_watched_folder(folder_id)

    def scan_folder(self, folder_id: str, *, ignore_stability: bool = False) -> dict[str, Any]:
        with self._scan_lock:
            folder = self._metadata.get_watched_folder(folder_id)
            if folder is None:
                raise NotFoundError("监测目录不存在")
            root = Path(folder["path"])
            if not root.exists() or not root.is_dir():
                self._metadata.update_watched_folder_status(
                    folder_id,
                    status="unavailable",
                    message="目录不可访问或尚未挂载，已跳过同步以保护现有库记录。",
                    added=0,
                    removed=0,
                )
                return {"status": "unavailable", "added": 0, "removed": 0, "updated": 0, "total_scanned": 0}
            try:
                with os.scandir(root) as it:
                    next(it, None)
            except OSError as exc:
                self._metadata.update_watched_folder_status(
                    folder_id,
                    status="unavailable",
                    message=f"目录读取失败：{exc}",
                    added=0,
                    removed=0,
                )
                return {"status": "unavailable", "added": 0, "removed": 0, "updated": 0, "total_scanned": 0}

            source = self._ensure_watch_source(folder)
            media_files, subtitle_files = self._walk_dir(
                root,
                recursive=bool(folder.get("recursive", True)),
                ignore_stability=ignore_stability,
            )

            existing_assets = self._metadata.list_assets(source.id, include_private=True)
            by_key = {a.object_key: a for a in existing_assets}
            added = 0
            updated = 0
            removed = 0
            batch_id = f"watch-{uuid.uuid4().hex[:10]}"

            for rel_key, (full_path, kind, size, mtime) in media_files.items():
                etag = f"local:{size}:{int(mtime)}"
                last_mod = datetime.fromtimestamp(mtime, tz=timezone.utc).isoformat()
                ext_ref = {"watch_folder_id": folder_id, "local_path": str(full_path)}
                existing = by_key.get(rel_key)
                if existing is None:
                    asset = self._metadata.upsert_asset(
                        Asset(
                            id=str(uuid.uuid4()),
                            source_id=source.id,
                            object_key=rel_key,
                            kind=kind,
                            vectorize=True,
                            status="registered",
                            created_at=now(),
                            updated_at=now(),
                            size=size,
                            etag=etag,
                            last_modified=last_mod,
                            origin="local_watch",
                            display_name=full_path.name,
                            external_ref=ext_ref,
                            series=folder.get("default_series"),
                            is_private=bool(folder.get("default_private", False)),
                            batch_id=batch_id,
                        )
                    )
                    for tag in folder.get("default_tags") or []:
                        if self._tags is not None:
                            try:
                                self._tags.add(asset.id, tag)
                            except Exception:
                                pass
                    col_id = folder.get("default_collection_id")
                    if col_id:
                        try:
                            self._metadata.add_to_collection(col_id, [asset.id])
                        except Exception:
                            pass
                    try:
                        self._imports.enqueue_index(asset.id)
                    except Exception:
                        pass
                    # Auto-associate sibling subtitle if present
                    stem_key = full_path.with_suffix("").relative_to(root).as_posix()
                    if kind == "video" and stem_key in subtitle_files and self._subtitles is not None:
                        sub_path = subtitle_files[stem_key]
                        sub_rel = sub_path.relative_to(root).as_posix()
                        sub_asset = self._metadata.get_asset_by_key(source.id, sub_rel)
                        if sub_asset is None:
                            sub_asset = self._metadata.upsert_asset(
                                Asset(
                                    id=str(uuid.uuid4()),
                                    source_id=source.id,
                                    object_key=sub_rel,
                                    kind="subtitle",
                                    vectorize=False,
                                    status="registered",
                                    created_at=now(),
                                    updated_at=now(),
                                    origin="local_watch",
                                    display_name=sub_path.name,
                                    external_ref={"watch_folder_id": folder_id, "local_path": str(sub_path)},
                                )
                            )
                        try:
                            self._subtitles.associate(asset.id, sub_asset.id, enqueue=False)
                        except Exception:
                            pass
                    added += 1
                else:
                    if existing.excluded:
                        try:
                            self._lifecycle.restore_asset(existing.id)
                        except Exception:
                            pass
                        self._metadata.update_asset(
                            existing.id,
                            size=size,
                            etag=etag,
                            last_modified=last_mod,
                            external_ref=ext_ref,
                            source_deleted=False,
                            lifecycle="active",
                        )
                        try:
                            self._imports.enqueue_index(existing.id)
                        except Exception:
                            pass
                        added += 1
                    elif existing.etag != etag:
                        self._metadata.update_asset(
                            existing.id,
                            size=size,
                            etag=etag,
                            last_modified=last_mod,
                            external_ref=ext_ref,
                            version=int(existing.version or 1) + 1,
                        )
                        try:
                            self._imports.enqueue_index(existing.id)
                        except Exception:
                            pass
                        updated += 1

            # Auto-remove assets whose local file no longer exists
            for rel_key, existing in by_key.items():
                if existing.kind == "subtitle" or existing.excluded:
                    continue
                if rel_key not in media_files:
                    try:
                        self._lifecycle.exclude_asset(existing.id, reason="本地监测目录源文件已移除")
                        removed += 1
                    except Exception:
                        pass

            msg = f"扫描 {len(media_files)} 个媒体：新增 {added}、更新 {updated}、移除 {removed}"
            self._metadata.update_watched_folder_status(
                folder_id,
                status="ok",
                message=msg,
                added=added,
                removed=removed,
            )
            return {
                "status": "ok",
                "added": added,
                "updated": updated,
                "removed": removed,
                "total_scanned": len(media_files),
                "message": msg,
            }

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run_loop, name="cinevec-watch-folders", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None

    def _run_loop(self) -> None:
        while not self._stop.wait(5.0):
            try:
                folders = self._metadata.list_watched_folders()
            except Exception:
                continue
            current_dt = datetime.now(timezone.utc)
            for f in folders:
                if self._stop.is_set():
                    break
                if not f.get("enabled"):
                    continue
                interval = max(10, int(f.get("interval_seconds") or 60))
                last_dt = parse_dt(f.get("last_scan_at"))
                if last_dt is not None and (current_dt - last_dt).total_seconds() < interval:
                    continue
                try:
                    self.scan_folder(f["id"], ignore_stability=False)
                except Exception:
                    pass
