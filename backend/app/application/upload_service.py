from __future__ import annotations

import logging
import shutil
import uuid
from pathlib import Path
from typing import Any, BinaryIO, Iterable

from app.application.import_service import ImportService, infer_kind
from app.domain.errors import AppError, NotConfiguredError
from app.domain.ports import FileStore, MetadataRepository
from app.infra.object_keys import display_name_from_key, hosted_original_key, plugin_object_key, sanitize_relative_path, suffix_for

logger = logging.getLogger(__name__)
CHUNK = 1024 * 1024


def _truthy(value: Any, default: bool) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "on"}:
        return True
    if text in {"0", "false", "no", "off"}:
        return False
    return default


def normalize_external_ref(raw: Any) -> dict[str, Any] | None:
    if raw is None or raw == "":
        return None
    if not isinstance(raw, dict):
        raise AppError("invalid", "ref 必须是对象，含 ref_id、locator、params。")
    ref_id = str(raw.get("ref_id") or "").strip()
    locator = str(raw.get("locator") or "").strip()
    params = raw.get("params") if isinstance(raw.get("params"), dict) else {}
    out: dict[str, Any] = {}
    if ref_id:
        out["ref_id"] = ref_id
    if locator:
        out["locator"] = locator
    if params:
        out["params"] = params
    return out or None


class UploadService:
    """Save uploaded originals into the configured platform bucket, then reuse import/register."""

    def __init__(
        self,
        metadata: MetadataRepository,
        file_store: FileStore,
        imports: ImportService,
        work_root: Path | None = None,
        max_files_getter=None,
        tags=None,
        faces=None,
        meta_index=None,
    ) -> None:
        self._metadata = metadata
        self._store = file_store
        self._imports = imports
        self._work_root = Path(work_root) if work_root else None
        self._max_files_getter = max_files_getter
        self._tags = tags
        self._faces = faces
        self._meta_index = meta_index

    def set_asset_cover(self, asset_id: str, cover_bytes: bytes) -> Any:
        asset = self._metadata.get_asset(asset_id)
        if asset is None:
            raise AppError("not_found", "资源不存在", 404)
        if not cover_bytes:
            raise AppError("invalid", "封面图片不能为空。")
        if not self._store.available():
            raise NotConfiguredError(self._store.status_message(), code="filestore_unconfigured")
        from io import BytesIO
        from PIL import Image
        from app.domain.media import SampleSettings
        from app.infra.previews import render_preview

        try:
            with Image.open(BytesIO(cover_bytes)) as raw_image:
                raw_image.load()
                image = raw_image.convert("RGB")
        except Exception as exc:
            raise AppError("decode_failed", f"封面图片无法解码：{exc}") from exc
        try:
            jpeg = render_preview(image, SampleSettings())
        finally:
            image.close()
        old_key = getattr(asset, "cover_key", None)
        key = f"covers/{asset.id}/cover_{uuid.uuid4().hex[:8]}.jpg"
        self._store.put_bytes(key, jpeg, "image/jpeg")
        updated = self._metadata.update_asset(asset.id, cover_key=key)
        if old_key and old_key != key and str(old_key).startswith("covers/"):
            try:
                self._store.delete_object(old_key)
            except Exception:
                pass
        return updated

    def ingest(
        self,
        files: Iterable[dict[str, Any]],
        *,
        items: list[dict] | None = None,
        batch_id: str | None = None,
        plugin: bool = False,
        cover_blobs: dict[str, bytes] | None = None,
        default_plugin_id: str | None = None,
    ) -> dict[str, Any]:
        platform = self._metadata.get_platform_storage()
        if platform is None:
            raise NotConfiguredError("尚未配置平台存储，无法保存上传原文件。不会新建桶。", code="filestore_unconfigured")
        if not self._store.available():
            raise NotConfiguredError(self._store.status_message(), code="filestore_unconfigured")
        put_stream = getattr(self._store, "put_stream", None)
        if not callable(put_stream):
            raise NotConfiguredError("当前存储适配器不支持流式写入。", code="filestore_unconfigured")

        file_list = list(files)
        if not file_list:
            raise AppError("invalid", "请至少上传一个文件。")
        meta_items = list(items or [])
        meta_by_rel: dict[str, dict] = {}
        cover_rels: set[str] = set()
        avatar_rels: set[str] = set()
        for item in meta_items:
            if not isinstance(item, dict):
                continue
            rel = sanitize_relative_path(item.get("relative_path") or item.get("filename") or "")
            meta_by_rel[rel] = item
            if _truthy(item.get("is_cover"), False):
                cover_rels.add(rel)
            if _truthy(item.get("is_avatar"), False):
                avatar_rels.add(rel)
            cov = str(item.get("cover_relative_path") or "").strip()
            if cov:
                cover_rels.add(sanitize_relative_path(cov))
            raw_people = item.get("people") or item.get("cast")
            if isinstance(raw_people, list):
                for pspec in raw_people:
                    if isinstance(pspec, dict):
                        av = str(pspec.get("avatar_relative_path") or pspec.get("avatar_path") or "").strip()
                        if av:
                            avatar_rels.add(sanitize_relative_path(av))

        primary_files: list[dict[str, Any]] = []
        cover_bytes_by_rel: dict[str, bytes] = dict(cover_blobs or {})
        avatar_bytes_by_rel: dict[str, bytes] = {}
        for entry in file_list:
            filename = entry.get("filename") or ""
            relative = sanitize_relative_path(entry.get("relative_path") or filename, fallback_name=filename)
            if relative in cover_rels or _truthy(entry.get("is_cover"), False):
                stream = entry.get("stream")
                if stream is not None:
                    cover_bytes_by_rel[relative] = stream.read()
                continue
            if relative in avatar_rels or _truthy(entry.get("is_avatar"), False):
                stream = entry.get("stream")
                if stream is not None:
                    avatar_bytes_by_rel[relative] = stream.read()
                continue
            primary_files.append(entry)

        if not primary_files:
            raise AppError("invalid", "请至少上传一个图片或视频文件。")

        max_files = int(self._max_files_getter()) if callable(self._max_files_getter) else 20
        if len(primary_files) > max_files:
            raise AppError(
                "upload_limit_exceeded",
                f"单次最多允许传输 {max_files} 个文件（当前 {len(primary_files)} 个）。请在设置中调整上限或分批上传。",
            )

        requested_batch = (batch_id or "").strip()
        if not requested_batch and meta_items:
            first = meta_items[0] if isinstance(meta_items[0], dict) else {}
            requested_batch = str(first.get("batch_id") or "").strip()
        if requested_batch:
            batch_id = sanitize_relative_path(requested_batch)
        else:
            batch_id = str(uuid.uuid4())

        if plugin:
            self._reject_unsupported(primary_files, meta_by_rel)

        import_items: list[dict] = []
        stored: list[dict[str, Any]] = []
        rel_to_key: dict[str, str] = {}
        local_spools: list[dict[str, Any]] = []
        pending_covers: list[tuple[str, bytes]] = []
        pending_tags: list[tuple[str, list[str]]] = []
        pending_people: list[tuple[str, list[Any]]] = []
        for entry in primary_files:
            filename = entry.get("filename") or ""
            relative = sanitize_relative_path(entry.get("relative_path") or filename, fallback_name=filename)
            item_meta = meta_by_rel.get(relative) or {}
            copy_default = _truthy(item_meta.get("copy"), True)
            copy = _truthy(item_meta.get("store_original"), copy_default) if "store_original" in item_meta else copy_default
            vectorize = _truthy(item_meta.get("vectorize"), True if plugin else False)
            source_url = str(item_meta.get("source_url") or item_meta.get("url") or "").strip()
            description = str(item_meta.get("description") or "").strip()
            custom_name = str(item_meta.get("display_name") or "").strip()
            resolved_display_name = custom_name or display_name_from_key(relative)
            ref = normalize_external_ref(item_meta.get("ref") or item_meta.get("external_ref"))
            if source_url:
                if ref is None:
                    ref = {
                        "ref_id": str(item_meta.get("ref_id") or uuid.uuid4()),
                        "locator": source_url,
                        "source_url": source_url,
                    }
                else:
                    ref.setdefault("ref_id", str(item_meta.get("ref_id") or uuid.uuid4()))
                    ref.setdefault("locator", source_url)
                    ref["source_url"] = source_url
            if not copy:
                if not ref or not ref.get("ref_id") or not ref.get("locator"):
                    raise AppError("invalid", "不保存源文件到 S3 时必须提供外部网址 source_url（或 ref.ref_id 与 ref.locator）。")
            kind = infer_kind(relative or filename)
            stream: BinaryIO = entry["stream"]
            content_type = entry.get("content_type") or "application/octet-stream"
            if copy:
                key = hosted_original_key(batch_id, relative, fallback_name=filename)
                origin = "hosted"
                put_stream(key, stream, content_type, overwrite=False)
            else:
                if self._work_root is None:
                    raise AppError("invalid", "工作目录未装配，无法在不保存原件时导入。")
                key = plugin_object_key(str(ref["ref_id"]))
                origin = "plugin"
                spool = self._work_root / "_incoming" / batch_id / relative.replace("/", "_")
                spool.parent.mkdir(parents=True, exist_ok=True)
                self._copy_stream(stream, spool)
                local_spools.append({"relative": relative, "path": spool, "kind": kind, "filename": filename, "object_key": key})
            rel_to_key[relative] = key
            raw_tags = item_meta.get("tags")
            if isinstance(raw_tags, list):
                cleaned_tags = [str(t).strip() for t in raw_tags if str(t).strip()]
                if cleaned_tags:
                    pending_tags.append((key, cleaned_tags))
            raw_people = item_meta.get("people") or item_meta.get("cast")
            if isinstance(raw_people, list) and raw_people:
                normalized_people: list[Any] = []
                for pspec in raw_people:
                    if isinstance(pspec, dict):
                        copied = dict(pspec)
                        av = str(copied.get("avatar_relative_path") or copied.get("avatar_path") or "").strip()
                        if av:
                            copied["avatar_relative_path"] = sanitize_relative_path(av)
                        normalized_people.append(copied)
                    elif isinstance(pspec, str) and pspec.strip():
                        normalized_people.append(pspec.strip())
                if normalized_people:
                    pending_people.append((key, normalized_people))
            cov_rel = str(item_meta.get("cover_relative_path") or "").strip()
            if cov_rel:
                cov_norm = sanitize_relative_path(cov_rel)
                cov_blob = cover_bytes_by_rel.get(cov_norm) or cover_bytes_by_rel.get(relative)
                if not cov_blob:
                    raise AppError("invalid", f"找不到指定的封面图片文件：{cov_rel}")
                pending_covers.append((key, cov_blob))
            elif relative in cover_bytes_by_rel:
                pending_covers.append((key, cover_bytes_by_rel[relative]))

            plugin_id = str(item_meta.get("plugin_id") or default_plugin_id or "").strip() or None
            raw_series = str(item_meta.get("series") or "").strip() or None
            raw_attrs = item_meta.get("attributes") if isinstance(item_meta.get("attributes"), dict) else (
                item_meta.get("metadata") if isinstance(item_meta.get("metadata"), dict) else None
            )
            row: dict[str, Any] = {
                "object_key": key,
                "vectorize": vectorize,
                "origin": origin,
                "display_name": resolved_display_name,
                "kind": kind,
                "batch_id": batch_id,
                "subtitle_relative_path": item_meta.get("subtitle_relative_path"),
                "description": description,
                "plugin_id": plugin_id,
                "force_reimport": _truthy(item_meta.get("force_reimport"), False),
                "duration_seconds": item_meta.get("duration_seconds"),
                "series": raw_series,
                "attributes": raw_attrs,
                "is_private": _truthy(item_meta.get("is_private"), False) if "is_private" in item_meta else None,
                "is_favorite": _truthy(item_meta.get("is_favorite"), False) if "is_favorite" in item_meta else None,
            }
            if ref:
                row["external_ref"] = ref
            import_items.append(row)
            stored.append(
                {
                    "object_key": None if origin == "plugin" else key,
                    "relative_path": relative,
                    "display_name": resolved_display_name,
                    "copy": copy,
                    "store_original": copy,
                    "origin": origin,
                }
            )

        for item in import_items:
            sub_rel = item.pop("subtitle_relative_path", None)
            if sub_rel:
                sub_key = rel_to_key.get(sanitize_relative_path(sub_rel))
                if not sub_key:
                    raise AppError("invalid", f"找不到手动指定的字幕文件：{sub_rel}。不会按同名自动绑定。")
                item["subtitle_object_key"] = sub_key

        assets, jobs = self._imports.import_items(platform.id, import_items)
        self._attach_local_work(assets, jobs, local_spools)
        # 写入时长、系列、通用扩展属性与隐私/收藏标记
        by_key_dur = {a.object_key: a for a in assets}
        updated_assets: dict[str, Any] = {}
        for item_row in import_items:
            target = by_key_dur.get(item_row.get("object_key", ""))
            if target is None:
                continue
            extra_updates: dict[str, Any] = {}
            raw_dur = item_row.get("duration_seconds")
            if target.kind == "video" and raw_dur is not None:
                try:
                    d = float(raw_dur)
                    if d > 0:
                        extra_updates["duration_seconds"] = d
                except Exception:
                    pass
            if item_row.get("series"):
                extra_updates["series"] = str(item_row["series"]).strip()
            if isinstance(item_row.get("attributes"), dict) and item_row["attributes"]:
                extra_updates["attributes"] = item_row["attributes"]
            if item_row.get("is_private") is not None:
                extra_updates["is_private"] = bool(item_row["is_private"])
            if item_row.get("is_favorite") is not None:
                extra_updates["is_favorite"] = bool(item_row["is_favorite"])
            if extra_updates:
                updated_assets[target.id] = self._imports._metadata.update_asset(target.id, **extra_updates)
        if updated_assets:
            assets = [updated_assets.get(a.id, a) for a in assets]
        for sp in local_spools:
            if sp.get("kind") == "video":
                target = by_key_dur.get(sp.get("object_key", ""))
                if target is not None and not getattr(target, "duration_seconds", None):
                    try:
                        from app.infra.ffmpeg_tools import probe_video

                        info = probe_video(Path(sp["path"]))
                        if info.duration_seconds and info.duration_seconds > 0:
                            self._imports._metadata.update_asset(target.id, duration_seconds=float(info.duration_seconds))
                    except Exception as exc:
                        logger.warning("probe_video failed for %s: %s", sp.get("path"), exc)
        if pending_tags and self._tags is not None:
            by_key = {a.object_key: a for a in assets}
            for obj_key, tag_list in pending_tags:
                target = by_key.get(obj_key)
                if target is not None:
                    for tag_name in tag_list:
                        self._tags.add(target.id, tag_name)
        if pending_covers:
            by_key = {a.object_key: a for a in assets}
            updated_map: dict[str, Any] = {}
            for obj_key, cov_blob in pending_covers:
                target = by_key.get(obj_key)
                if target is not None:
                    updated_map[target.id] = self.set_asset_cover(target.id, cov_blob)
            if updated_map:
                assets = [updated_map.get(a.id, a) for a in assets]
        if pending_people and self._faces is not None:
            by_key = {a.object_key: a for a in assets}
            for obj_key, people_specs in pending_people:
                target = by_key.get(obj_key)
                if target is not None:
                    self._faces.bind_people_to_asset(
                        target.id,
                        people_specs,
                        avatar_blobs=avatar_bytes_by_rel,
                    )
        if self._meta_index is not None:
            for asset in assets:
                try:
                    self._meta_index.reindex_asset_meta(asset.id)
                except Exception:
                    pass
        return {
            "batch_id": batch_id,
            "prefix": f"originals/{batch_id}/" if any(item.get("origin") == "hosted" for item in import_items) else None,
            "origin": "plugin" if plugin else "hosted",
            "stored": stored,
            "assets": assets,
            "jobs": jobs,
            "message": (
                "插件导入已登记。"
                if plugin
                else "上传已完成登记；勾选保存的原件已写入主存储 originals/ 目录，未保存原件将在预处理完成后清理。"
            ),
        }

    def _reject_unsupported(self, file_list: list[dict[str, Any]], meta_by_rel: dict[str, dict]) -> None:
        bad: list[str] = []
        for entry in file_list:
            filename = entry.get("filename") or ""
            relative = sanitize_relative_path(entry.get("relative_path") or filename, fallback_name=filename)
            kind = infer_kind(relative or filename)
            if kind not in {"image", "video"}:
                bad.append(relative or filename)
        if bad:
            raise AppError(
                "unsupported_kind",
                "本接口只接受图片和视频，已拒绝：" + "、".join(bad),
            )

    def _copy_stream(self, stream: BinaryIO, dest: Path) -> None:
        with dest.open("wb") as handle:
            while True:
                chunk = stream.read(CHUNK)
                if not chunk:
                    break
                handle.write(chunk)

    def _attach_local_work(self, assets, jobs, local_spools: list[dict[str, Any]]) -> None:
        if not local_spools:
            return
        if self._work_root is None:
            raise AppError("invalid", "工作目录未装配。")
        by_key = {asset.object_key: asset for asset in assets}
        by_name = {asset.display_name: asset for asset in assets}
        index_jobs = [job for job in jobs if job.job_type == "index_asset"]
        job_by_asset = {job.asset_id: job for job in index_jobs}
        for spool in local_spools:
            name = display_name_from_key(spool["relative"])
            asset = by_key.get(spool.get("object_key") or "") or by_name.get(name)
            if asset is None:
                asset = next((item for item in assets if item.origin == "plugin"), None)
            if asset is None:
                raise AppError("invalid", "不复制导入未能对上资产。")
            job = job_by_asset.get(asset.id)
            dest_dir = self._work_root / (job.id if job else asset.id)
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest = dest_dir / f"original{suffix_for(spool['filename'] or spool['relative'], spool['kind'])}"
            old_parent = Path(spool["path"]).parent
            shutil.move(str(spool["path"]), dest)
            spool["path"] = dest
            try:
                old_parent.rmdir()
            except OSError:
                pass
            try:
                dest.chmod(0o444)
            except OSError:
                pass
            if job is None:
                continue
            checkpoint = dict(job.checkpoint or {})
            checkpoint["work_path"] = str(dest)
            checkpoint["downloaded"] = True
            checkpoint["keep_work"] = True
            checkpoint["resume_from"] = "dependency_check"
            self._imports._tasks.update_job(job.id, checkpoint=checkpoint)
            job.checkpoint = checkpoint
