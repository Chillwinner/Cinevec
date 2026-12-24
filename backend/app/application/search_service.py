from __future__ import annotations

from dataclasses import asdict
import threading
from typing import Any

from app.application.meta_index_service import extract_display_excerpt
from app.application.search_aggregate import LIFECYCLE_LABELS, aggregate_hits, batch_limits, counts_toward_topn, preview_locator
from app.domain.errors import AppError, NotConfiguredError, NotFoundError
from app.domain.models import normalize_code
from app.domain.ports import FileStore, ImageTextEncoder, MetadataRepository, SubtitleEncoder, VectorIndex
from app.domain.search import SCORE_MEANING, AssetResult, FrameHit, SearchSettings, vector_visibility
from app.infra.model_space import collection_for


class SearchService:
    def __init__(
        self,
        encoder: ImageTextEncoder,
        index: VectorIndex,
        jobs=None,
        metadata: MetadataRepository | None = None,
        file_store: FileStore | None = None,
        settings_getter=None,
        subtitle_encoder: SubtitleEncoder | None = None,
        current_space=None,
    ) -> None:
        self._encoder = encoder
        self._index = index
        self._jobs = jobs
        self._metadata = metadata
        self._store = file_store
        self._settings_getter = settings_getter
        self._subtitle_encoder = subtitle_encoder
        self._current_space = current_space
        self._query_priority_lock = threading.Lock()
        self._active_queries = 0


    def _profile_state(self, asset):
        space = self._current_space
        getter = getattr(self._metadata, "get_asset_index_profile", None) if self._metadata is not None else None
        if space is None or not callable(getter):
            return None
        return getter(
            asset.id,
            profile=space.profile,
            model_id=space.model_id,
            model_version=space.model_version,
            dim=int(space.dim),
            preprocess_version=space.preprocess_version,
        )

    def _visibility_kwargs(self, asset) -> dict:
        space = self._current_space
        if space is None:
            return {}
        return {"profile_state": self._profile_state(asset), "require_profile": True}

    def _indexed_content_version(self, asset) -> int:
        state = self._profile_state(asset) if self._current_space is not None else None
        if state is not None:
            return int(state.get("indexed_content_version") or 0)
        return int(getattr(asset, "ready_version", 0) or 0)

    def get_settings(self) -> SearchSettings:
        if callable(self._settings_getter):
            return self._settings_getter()
        return SearchSettings()

    def search(
        self,
        query_text: str | None,
        has_image: bool = False,
        image_bytes: bytes | None = None,
        overrides: dict[str, Any] | None = None,
        person_ids: list[str] | None = None,
        person_names: list[str] | None = None,
        person_mode: str = "or",
        exclude_person_ids: list[str] | None = None,
        kind: str | None = None,
        favorite_only: bool = False,
        plugin_id: str | None = None,
        min_duration: float | None = None,
        max_duration: float | None = None,
        include_private: bool = False,
        search_scope: str = "all",
        rating_min: int | None = None,
        aspect_bucket: str | None = None,
        min_resolution: int | None = None,
        unwatched: bool = False,
        playable_only: bool = False,
        series: str | None = None,
        tags: list[str] | None = None,
        exclude_tags: list[str] | None = None,
    ) -> dict[str, Any]:
        priority_acquired = False
        if self._jobs is not None:
            with self._query_priority_lock:
                self._active_queries += 1
                priority_acquired = True
                if self._active_queries == 1:
                    try:
                        self._jobs.set_query_priority(True)
                    except Exception:
                        self._active_queries -= 1
                        priority_acquired = False
                        raise
        try:
            text = (query_text or "").strip()
            if has_image and not image_bytes:
                raise AppError("invalid", "图片查询需要随请求上传查询图片，当前未附带图片，不会用文字冒充画面检索。")
            if not text and not image_bytes:
                raise AppError("invalid", "请输入文字，或提供图片。")
            reasons = []
            if image_bytes or text:
                if not self._encoder.available():
                    reasons.append(self._encoder.status_message())
            if not self._index.available():
                reasons.append(self._index.status_message())
            if reasons:
                raise NotConfiguredError(
                    "搜索暂不可用，不会返回示例或假结果。" + " ".join(reasons),
                    code="search_unconfigured",
                )
            if self._metadata is None:
                raise NotConfiguredError("元数据仓储尚未装配，拒绝检索。", code="search_unconfigured")

            settings = self._merge_settings(overrides)
            assets, filter_expr, active_person_ids, short_circuit = self._apply_asset_filters(
                person_ids=person_ids,
                person_names=person_names,
                person_mode=person_mode,
                exclude_person_ids=exclude_person_ids,
                kind=kind,
                favorite_only=favorite_only,
                plugin_id=plugin_id,
                min_duration=min_duration,
                max_duration=max_duration,
                include_private=include_private,
                rating_min=rating_min,
                aspect_bucket=aspect_bucket,
                min_resolution=min_resolution,
                unwatched=unwatched,
                playable_only=playable_only,
                series=series,
                tags=tags,
                exclude_tags=exclude_tags,
            )

            scope = str(search_scope or "all").strip().lower()
            if scope not in {"all", "visual", "plot"}:
                scope = "all"
            if image_bytes:
                scope = "visual"

            exact_code_assets: list[Any] = []
            if not image_bytes and not short_circuit:
                norm = normalize_code(text)
                finder = getattr(self._metadata, "find_assets_by_norm_code", None)
                if norm and callable(finder):
                    for candidate in finder(norm, include_private=include_private):
                        if candidate.id in assets:
                            exact_code_assets.append(candidate)

            visual_hits: list[FrameHit] = []
            meta_hits: list[FrameHit] = []
            subtitle_hits: list[FrameHit] = []
            if not short_circuit:
                if image_bytes:
                    qvec = self._encoder.encode_image(image_bytes)
                else:
                    encode_task = getattr(self._encoder, "encode_text_for_task", None)
                    qvec = encode_task(text, role="query") if callable(encode_task) else self._encoder.encode_text(text)
                if scope in {"all", "visual"}:
                    visual_hits = self._recall("frame", qvec, settings, assets, filter_expr=filter_expr)
                if scope in {"all", "plot"}:
                    meta_hits = self._recall_meta(qvec, settings, assets, filter_expr=filter_expr, tolerant=(scope == "all"))

            if scope == "visual":
                excerpts: dict[str, str] = {}
                hit_asset_ids = {hit.asset_id for hit in visual_hits}
                if hasattr(self._metadata, "list_frames"):
                    for aid in hit_asset_ids:
                        asset = assets.get(aid)
                        if asset is None:
                            continue
                        frames = self._metadata.list_frames(aid)
                        kept = [f for f in frames if f.get("kept") and f.get("preview_key")]
                        if kept:
                            setattr(asset, "preview_frames", kept)
                results = aggregate_hits(visual_hits, subtitle_hits, assets, settings, excerpts)
                for res in results:
                    res.visual_score = res.score
            else:
                results = self._aggregate_visual_and_plot(visual_hits, meta_hits, assets, settings, scope=scope)
            items = [self._with_provenance(item, assets[item.asset_id]) for item in results]
            if exact_code_assets:
                exact_ids = {a.id for a in exact_code_assets}
                boosted: list[dict] = []
                for a in exact_code_assets:
                    existing_match = next((it for it in items if it.get("asset_id") == a.id), None)
                    if existing_match is not None:
                        existing_match["match_reason"] = "exact_code"
                        existing_match["score"] = max(float(existing_match.get("score") or 0.0), 0.9999)
                        boosted.append(existing_match)
                    else:
                        label = LIFECYCLE_LABELS.get(getattr(a, "lifecycle", ""), getattr(a, "lifecycle", ""))
                        vis = vector_visibility(a, **self._visibility_kwargs(a))
                        res_obj = AssetResult(
                            asset_id=a.id,
                            kind=getattr(a, "kind", "other"),
                            object_key=getattr(a, "object_key", ""),
                            lifecycle=getattr(a, "lifecycle", "active"),
                            lifecycle_label=label,
                            visibility=vis,
                            score=1.0,
                            metric=settings.metric,
                            score_meaning=SCORE_MEANING,
                            hit_source="exact_code",
                            hit_method="exact_code",
                            match_reason="exact_code",
                        )
                        boosted.append(self._with_provenance(res_obj, a))
                items = boosted + [it for it in items if it.get("asset_id") not in exact_ids]
            return {
                "items": items,
                "search_scope": scope,
                "filters": {
                    "person_ids": active_person_ids,
                    "person_mode": "and" if str(person_mode or "or").lower() == "and" else "or",
                    "exclude_person_ids": [str(p).strip() for p in (exclude_person_ids or []) if str(p or "").strip()],
                    "kind": kind if kind in {"image", "video"} else None,
                    "favorite_only": bool(favorite_only),
                    "plugin_id": (plugin_id or "").strip() or None,
                    "min_duration": min_duration,
                    "max_duration": max_duration,
                    "rating_min": rating_min,
                    "aspect_bucket": aspect_bucket,
                    "min_resolution": min_resolution,
                    "unwatched": bool(unwatched),
                    "playable_only": bool(playable_only),
                    "series": (series or "").strip() or None,
                    "tags": list(tags or []),
                    "exclude_tags": list(exclude_tags or []),
                    "search_scope": scope,
                },
                "metric": settings.metric,
                "score_meaning": SCORE_MEANING,
                "reranker": False,
                "settings": asdict(settings),
                "notes": [
                    "画面分取同视频最大帧分；异空间分数不会直接相加。",
                    "默认融合为画面优先；RRF 为未校准候选，需在设置中显式选择。85%/15% 加权未确认，未写死。",
                    "计数默认按资产（图片或视频）计入同一 TopN，此为待确认默认；接口同时支持 counting_mode=video。",
                    "相关阈值默认为关闭；TopN 是上限，不会为凑满而塞入未过阈值的结果，也不会未验证就用 0.8。",
                    "余弦相似度不是正确概率，不会显示成正确率百分比。",
                    "单视频最多 5 帧预览，不足不补。无 reranker。纯图片不因没有字幕扣分。",
                    "源文件可用状态来自最新业务记录，不是向量化时的旧快照。",
                ],
                "connections": {
                    "encoder": getattr(self._encoder, "public_status", lambda: {"status": "ok" if self._encoder.available() else "unconfigured", "message": self._encoder.status_message()})(),
                    "subtitle_encoder": (
                        getattr(self._subtitle_encoder, "public_status", lambda: {"status": "unconfigured"})()
                        if self._subtitle_encoder
                        else {"status": "unconfigured", "message": "未装配字幕编码器"}
                    ),
                    "milvus": getattr(self._index, "public_status", lambda: {"status": "ok" if self._index.available() else "unconfigured", "message": self._index.status_message()})(),
                },
            }
        finally:
            if priority_acquired and self._jobs is not None:
                with self._query_priority_lock:
                    self._active_queries = max(0, self._active_queries - 1)
                    if self._active_queries == 0:
                        self._jobs.set_query_priority(False)

    def _with_provenance(self, item: AssetResult, asset) -> dict:
        data = asdict(item)
        lifecycle = getattr(asset, "lifecycle", "active")
        source_deleted = bool(getattr(asset, "source_deleted", False))
        available = (not source_deleted) and lifecycle not in {"missing", "source_invalid", "excluded"}
        data["source_available"] = available
        data["source_availability"] = {
            True: "available",
            False: "unavailable",
        }[available]
        data["origin"] = getattr(asset, "origin", "external")
        data["display_name"] = getattr(asset, "display_name", None) or asset.object_key
        data["description"] = getattr(asset, "description", "") or ""
        data["series"] = getattr(asset, "series", None)
        raw_attrs = getattr(asset, "attributes", None)
        data["attributes"] = dict(raw_attrs) if isinstance(raw_attrs, dict) else {}
        ext_ref = getattr(asset, "external_ref", None)
        data["external_ref"] = ext_ref
        source_url = None
        if isinstance(ext_ref, dict):
            source_url = ext_ref.get("source_url") or ext_ref.get("locator")
        data["source_url"] = source_url
        data["cover_key"] = getattr(asset, "cover_key", None)
        data["plugin_id"] = getattr(asset, "plugin_id", None)
        data["is_favorite"] = bool(getattr(asset, "is_favorite", False))
        data["is_private"] = bool(getattr(asset, "is_private", False))
        data["duration_seconds"] = getattr(asset, "duration_seconds", None)
        data["last_position_seconds"] = getattr(asset, "last_position_seconds", None)
        data["rating"] = int(getattr(asset, "rating", 0) or 0)
        data["width"] = getattr(asset, "width", None)
        data["height"] = getattr(asset, "height", None)
        data["aspect_bucket"] = getattr(asset, "aspect_bucket", None)
        data["batch_id"] = getattr(asset, "batch_id", None)
        data["norm_code"] = getattr(asset, "norm_code", None)
        data["watch_count"] = int(getattr(asset, "watch_count", 0) or 0)
        data["stack_id"] = getattr(asset, "stack_id", None)
        data["stack_primary"] = bool(getattr(asset, "stack_primary", False))
        data["storyboard_key"] = getattr(asset, "storyboard_key", None)
        data["storyboard_url"] = f"/api/assets/{asset.id}/storyboard" if getattr(asset, "storyboard_key", None) else None
        lister = getattr(self._metadata, "list_tags", None) if self._metadata is not None else None
        data["tags"] = list(lister(asset.id)) if callable(lister) else []
        if getattr(asset, "cover_key", None) or data.get("previews") or getattr(asset, "kind", None) in {"image", "video"}:
            ver = str(getattr(asset, "cover_key", None) or "").rsplit("/", 1)[-1]
            data["video_cover_locator"] = f"/api/assets/{asset.id}/cover" + (f"?v={ver}" if ver else "")
        else:
            data["video_cover_locator"] = None
        profile = self._profile_state(asset) or {}
        space = self._current_space
        data["index_version"] = int(profile.get("indexed_content_version") or getattr(asset, "ready_version", 0) or 0)
        if space is not None:
            data["model_id"] = space.model_id
            data["model_version"] = space.model_version
            data["dim"] = int(space.dim)
            data["preprocess_version"] = space.preprocess_version
            data["profile"] = space.profile
            data["collection"] = collection_for(space, "frame")
        else:
            data["model_id"] = profile.get("model_id")
            data["model_version"] = profile.get("model_version")
            data["dim"] = profile.get("dim")
            data["preprocess_version"] = profile.get("preprocess_version")
            data["profile"] = profile.get("profile")
            data["collection"] = profile.get("collection")
        data["static_metadata_note"] = "入库静态元数据保留；源文件可用状态按当前业务记录计算。"
        return data

    def preview_bytes(self, asset_id: str, kind: str, unit_index: int) -> tuple[bytes, str]:
        if self._metadata is None or self._store is None:
            raise NotConfiguredError("预览接口尚未装配存储。", code="filestore_unconfigured")
        asset = self._metadata.get_asset(asset_id)
        if asset is None:
            raise NotFoundError("资源不存在")
        # 鉴权后续接管；此处只从平台存储读取已登记预览，不签发长期公开地址。
        if kind not in {"frames", "frame", "subtitles"}:
            raise AppError("invalid", "不支持的预览类型")
        frames = self._metadata.list_frames(asset_id)
        frame = next((f for f in frames if int(f.get("index") if f.get("index") is not None else f.get("frame_index") or -1) == int(unit_index)), None)
        if frame is None or not frame.get("preview_key"):
            raise NotFoundError("没有对应的画面预览")
        data = self._store.get_bytes(frame["preview_key"])
        return data, "image/jpeg"

    def cover_bytes(self, asset_id: str) -> tuple[bytes, str]:
        if self._metadata is None or self._store is None:
            raise NotConfiguredError("封面接口尚未装配存储。", code="filestore_unconfigured")
        asset = self._metadata.get_asset(asset_id)
        if asset is None:
            raise NotFoundError("资源不存在")
        cover_key = getattr(asset, "cover_key", None)
        if cover_key:
            try:
                return self._store.get_bytes(cover_key), "image/jpeg"
            except Exception:
                pass
        frames = self._metadata.list_frames(asset_id)
        kept = next((f for f in frames if f.get("kept") and f.get("preview_key")), None)
        if kept and kept.get("preview_key"):
            return self._store.get_bytes(kept["preview_key"]), "image/jpeg"
        raise NotFoundError("没有对应的视频/图片封面")

    def _merge_settings(self, overrides: dict[str, Any] | None) -> SearchSettings:
        base = asdict(self.get_settings())
        allowed = set(base)
        for key, value in (overrides or {}).items():
            if key in allowed and value is not None:
                base[key] = value
        settings = SearchSettings(**base)
        if int(settings.top_n) < 1:
            raise AppError("invalid", "TopN 至少为 1")
        if int(settings.max_previews_per_video) < 0 or int(settings.max_previews_per_video) > 5:
            raise AppError("invalid", "单视频预览帧数须在 0–5 之间，不足不补")
        if settings.counting_mode not in {"asset", "video"}:
            raise AppError("invalid", "计数模式只能是 asset（待确认默认）或 video")
        if settings.fusion not in {"visual_first", "rrf"}:
            raise AppError("invalid", "融合方式只能是 visual_first 或 rrf（候选）")
        if settings.subtitle_agg not in {"max", "sum"}:
            raise AppError("invalid", "字幕聚合只能是 max 或 sum（候选）")
        if int(settings.oversample_factor) < 1 or int(settings.max_scan) < int(settings.top_n):
            raise AppError("invalid", "过采样因子须为正，扫描上限不得小于 TopN")
        return settings

    def _apply_asset_filters(
        self,
        *,
        person_ids: list[str] | None = None,
        person_names: list[str] | None = None,
        person_mode: str = "or",
        exclude_person_ids: list[str] | None = None,
        kind: str | None = None,
        favorite_only: bool = False,
        plugin_id: str | None = None,
        min_duration: float | None = None,
        max_duration: float | None = None,
        include_private: bool = False,
        rating_min: int | None = None,
        aspect_bucket: str | None = None,
        min_resolution: int | None = None,
        unwatched: bool = False,
        playable_only: bool = False,
        series: str | None = None,
        tags: list[str] | None = None,
        exclude_tags: list[str] | None = None,
    ) -> tuple[dict[str, Any], str | None, list[str], bool]:
        target_pids = [str(p).strip() for p in (person_ids or []) if str(p or "").strip()]
        raw_names = [str(n).strip() for n in (person_names or []) if str(n or "").strip()]
        if raw_names:
            resolver = getattr(self._metadata, "resolve_person_ids_by_names", None)
            if callable(resolver):
                resolved = resolver(raw_names)
                for pid in resolved:
                    if pid not in target_pids:
                        target_pids.append(pid)
            if not target_pids:
                return {}, None, [], True

        # 使用 SQLite 预过滤替代全表无条件 list_assets()
        list_kwargs: dict[str, Any] = {"excluded": False}
        if kind in {"image", "video"}:
            list_kwargs["kind"] = kind
        if favorite_only:
            list_kwargs["favorite_only"] = True
        if plugin_id and plugin_id.strip():
            list_kwargs["plugin_id"] = plugin_id.strip()
        if min_duration is not None:
            list_kwargs["min_duration"] = float(min_duration)
        if max_duration is not None:
            list_kwargs["max_duration"] = float(max_duration)
        if include_private:
            list_kwargs["include_private"] = True
        if rating_min is not None and int(rating_min) > 0:
            list_kwargs["rating_min"] = int(rating_min)
        if aspect_bucket and aspect_bucket.strip():
            list_kwargs["aspect_bucket"] = aspect_bucket.strip()
        if min_resolution is not None and int(min_resolution) > 0:
            list_kwargs["min_resolution"] = int(min_resolution)
        if unwatched:
            list_kwargs["unwatched"] = True
        if playable_only:
            list_kwargs["playable_only"] = True
        if series and series.strip():
            list_kwargs["series"] = series.strip()
        if tags:
            list_kwargs["tags"] = [str(t).strip() for t in tags if str(t or "").strip()]
        if exclude_tags:
            list_kwargs["exclude_tags"] = [str(t).strip() for t in exclude_tags if str(t or "").strip()]

        try:
            candidates = self._metadata.list_assets(**list_kwargs)
        except TypeError:
            candidates = self._metadata.list_assets()
            if kind in {"image", "video"}:
                candidates = [a for a in candidates if getattr(a, "kind", None) == kind]
            if favorite_only:
                candidates = [a for a in candidates if getattr(a, "is_favorite", False)]
            if plugin_id and plugin_id.strip():
                candidates = [a for a in candidates if getattr(a, "plugin_id", None) == plugin_id.strip()]
            if not include_private:
                candidates = [a for a in candidates if not getattr(a, "is_private", False)]

        filtered = {a.id: a for a in candidates}
        has_person_filter = bool(target_pids or raw_names)
        pmode = "and" if str(person_mode or "or").lower() == "and" else "or"
        if target_pids:
            lister = getattr(self._metadata, "list_asset_ids_by_people", None)
            if callable(lister):
                try:
                    allowed_ids = set(lister(target_pids, mode=pmode))
                except TypeError:
                    allowed_ids = set(lister(target_pids))
                filtered = {aid: a for aid, a in filtered.items() if aid in allowed_ids}

        excl_pids = [str(p).strip() for p in (exclude_person_ids or []) if str(p or "").strip()]
        if excl_pids:
            lister = getattr(self._metadata, "list_asset_ids_by_people", None)
            if callable(lister):
                blocked_ids = set(lister(excl_pids))
                filtered = {aid: a for aid, a in filtered.items() if aid not in blocked_ids}

        has_any_filter = bool(
            has_person_filter
            or excl_pids
            or kind in {"image", "video"}
            or favorite_only
            or (plugin_id and plugin_id.strip())
            or min_duration is not None
            or max_duration is not None
            or (rating_min is not None and int(rating_min) > 0)
            or bool(aspect_bucket and aspect_bucket.strip())
            or (min_resolution is not None and int(min_resolution) > 0)
            or unwatched
            or playable_only
            or bool(series and series.strip())
            or bool(tags)
            or bool(exclude_tags)
        )
        if has_any_filter and not filtered:
            return {}, None, target_pids, True

        filter_expr: str | None = None
        if has_any_filter and 0 < len(filtered) <= 1000:
            import json as _json

            safe_ids = [aid for aid in sorted(filtered.keys())]
            filter_expr = "asset_id in " + _json.dumps(safe_ids, ensure_ascii=False)
        return filtered, filter_expr, target_pids, False

    def _recall(
        self,
        modality: str,
        vector: list[float],
        settings: SearchSettings,
        assets_by_id: dict,
        *,
        filter_expr: str | None = None,
    ) -> list[FrameHit]:
        hits: list[FrameHit] = []
        offset = 0
        passing: set[str] = set()
        scanned = 0
        target = settings.top_n * 2 if settings.counting_mode == "asset" else settings.top_n
        while scanned < settings.max_scan and len(passing) < target:
            take, _cap = batch_limits(settings, len(passing), target=target)
            limit = min(take, settings.max_scan - scanned)
            if limit <= 0:
                break
            raw = self._index.search(modality, vector, limit=limit, offset=offset, filter_expr=filter_expr)
            if not raw:
                break
            scanned += len(raw)
            offset += len(raw)
            for row in raw:
                asset = assets_by_id.get(row.get("asset_id"))
                if asset is None:
                    continue
                vis = vector_visibility(asset, **self._visibility_kwargs(asset))
                if vis in {"hidden", "not_indexed"}:
                    continue
                expected_version = self._indexed_content_version(asset)
                if int(row.get("version") or 0) != int(expected_version or 0):
                    continue
                hits.append(
                    FrameHit(
                        asset_id=asset.id,
                        version=int(row.get("version") or 0),
                        modality=modality,
                        unit_index=int(row.get("unit_index") or 0),
                        time_seconds=row.get("time_seconds"),
                        preview_key=row.get("preview_key") or None,
                        score=float(row.get("score") or 0),
                        vector_id=row.get("id"),
                    )
                )
                passing.add(asset.id)
            if len(raw) < limit:
                break
        return hits

    def _recall_meta(
        self,
        vector: list[float],
        settings: SearchSettings,
        assets_by_id: dict,
        *,
        filter_expr: str | None = None,
        tolerant: bool = False,
    ) -> list[FrameHit]:
        limit = max(int(settings.top_n) * 4, 40)
        limit = min(limit, max(int(settings.max_scan), limit))
        try:
            raw = self._index.search("meta", vector, limit=limit, offset=0, filter_expr=filter_expr)
        except Exception:
            if tolerant:
                return []
            raise
        hits: list[FrameHit] = []
        for row in raw or []:
            asset = assets_by_id.get(row.get("asset_id"))
            if asset is None or getattr(asset, "excluded", False):
                continue
            hits.append(
                FrameHit(
                    asset_id=asset.id,
                    version=int(row.get("version") or 0),
                    modality="meta",
                    unit_index=int(row.get("unit_index") or 0),
                    time_seconds=None,
                    preview_key=row.get("preview_key") or None,
                    score=float(row.get("score") or 0),
                    vector_id=row.get("id"),
                )
            )
        return hits

    def _aggregate_visual_and_plot(
        self,
        visual_hits: list[FrameHit],
        meta_hits: list[FrameHit],
        assets_by_id: dict,
        settings: SearchSettings,
        *,
        scope: str,
    ) -> list[AssetResult]:
        from collections import defaultdict

        thresh = settings.score_threshold
        # Text-to-text cosine baseline in EmbeddingGemma 2 sits around 0.58-0.63 for unrelated text.
        # Guard composite ("all") fusion with a stricter semantic floor so unrelated plots never hijack visual hits.
        plot_thresh = max(0.68, float(thresh or 0.0)) if scope == "all" else thresh
        visual_by: dict[str, list[FrameHit]] = defaultdict(list)
        meta_by: dict[str, list[FrameHit]] = defaultdict(list)
        for h in visual_hits:
            if thresh is None or h.score >= thresh:
                visual_by[h.asset_id].append(h)
        for h in meta_hits:
            if plot_thresh is None or h.score >= plot_thresh:
                meta_by[h.asset_id].append(h)

        def _robust_visual_score(hs: list[FrameHit]) -> float:
            ordered = sorted((h.score for h in hs), reverse=True)
            if len(ordered) >= 4:
                # Dampen single-frame outlier luck on long videos while preserving genuine multi-frame matches
                top3_avg = sum(ordered[:3]) / 3.0
                return round(0.75 * ordered[0] + 0.25 * top3_avg, 6)
            return ordered[0]

        visual_score = {aid: _robust_visual_score(hs) for aid, hs in visual_by.items()}
        plot_best: dict[str, FrameHit] = {aid: max(hs, key=lambda h: h.score) for aid, hs in meta_by.items()}
        plot_score = {aid: h.score for aid, h in plot_best.items()}

        def _ranks(smap: dict[str, float]) -> dict[str, int]:
            ordered = sorted(smap, key=lambda k: smap[k], reverse=True)
            return {aid: idx + 1 for idx, aid in enumerate(ordered)}

        v_rank = _ranks(visual_score)
        p_rank = _ranks(plot_score)

        rrf_k = 40.0
        ids = set(plot_score) if scope == "plot" else (set(visual_score) | set(plot_score))
        scored: list[tuple[float, str, str]] = []
        for aid in ids:
            asset = assets_by_id.get(aid)
            if asset is None or getattr(asset, "excluded", False):
                continue
            has_v = aid in visual_score
            has_p = aid in plot_score
            if scope == "plot":
                if not has_p:
                    continue
                rank_score = plot_score[aid]
                display_score = plot_score[aid]
                source = "plot"
            else:
                rank_score = (1.0 / (rrf_k + v_rank[aid]) if has_v else 0.0) + (
                    1.0 / (rrf_k + p_rank[aid]) if has_p else 0.0
                )
                if has_v and has_p:
                    v_s = float(visual_score[aid])
                    p_s = float(plot_score[aid])
                    display_score = round(min(0.99, max(v_s, p_s) + 0.12 * min(v_s, p_s)), 4)
                    source = "mixed"
                elif has_v:
                    display_score = round(float(visual_score[aid]), 4)
                    source = "visual"
                else:
                    display_score = round(float(plot_score[aid]), 4)
                    source = "plot"
            scored.append((rank_score, display_score, aid, source))

        scored.sort(key=lambda row: (-row[0], -row[1]))

        chunks_map: dict[str, dict[int, str]] = {}
        chunk_getter = getattr(self._metadata, "get_asset_text_chunks_many", None)
        if callable(chunk_getter) and plot_best:
            chunks_map = chunk_getter(list(plot_best.keys()))

        images: list[AssetResult] = []
        videos: list[AssetResult] = []
        combined: list[AssetResult] = []
        for _rank_score, score, aid, source in scored:
            asset = assets_by_id[aid]
            kind = getattr(asset, "kind", "other")
            if not counts_toward_topn(kind, settings):
                continue
            bucket = images if kind == "image" else videos
            if len(bucket) >= settings.top_n:
                continue

            vis = vector_visibility(asset, **self._visibility_kwargs(asset))
            if vis == "not_indexed" and source in {"plot", "mixed"}:
                vis = "searchable"

            previews: list[dict] = []
            if source in {"visual", "mixed"}:
                frames = sorted(visual_by.get(aid, []), key=lambda h: h.score, reverse=True)
                for hit in frames[: settings.max_previews_per_video]:
                    previews.append(
                        {
                            "frame_index": hit.unit_index,
                            "time_seconds": hit.time_seconds,
                            "preview_key": hit.preview_key,
                            "locator": preview_locator(aid, hit.unit_index, "frame"),
                            "score": hit.score,
                        }
                    )

            excerpt: str | None = None
            if source in {"plot", "mixed"} and aid in plot_best:
                best_hit = plot_best[aid]
                chunk_text = (chunks_map.get(aid) or {}).get(best_hit.unit_index) or best_hit.preview_key
                excerpt = extract_display_excerpt(chunk_text, getattr(asset, "description", None))

            label = LIFECYCLE_LABELS.get(getattr(asset, "lifecycle", ""), getattr(asset, "lifecycle", ""))
            hit_method = {
                "visual": "visual_only",
                "plot": "plot_only",
                "mixed": "visual_and_plot",
            }.get(source, source)
            time_seconds = None if source == "plot" else (previews[0]["time_seconds"] if previews else None)

            item = AssetResult(
                asset_id=aid,
                kind=kind,
                object_key=getattr(asset, "object_key", ""),
                lifecycle=getattr(asset, "lifecycle", "active"),
                lifecycle_label=label,
                visibility=vis,
                score=score,
                metric=settings.metric,
                score_meaning=SCORE_MEANING,
                hit_source=source,
                hit_method=hit_method,
                previews=previews,
                time_seconds=time_seconds,
                plot_excerpt=excerpt,
                plot_score=plot_score.get(aid),
                visual_score=visual_score.get(aid),
            )
            bucket.append(item)
            combined.append(item)
            if len(images) >= settings.top_n and len(videos) >= settings.top_n:
                break
        return combined

    def _excerpts(self, hits: list[FrameHit]) -> dict[str, str]:
        out: dict[str, str] = {}
        if self._metadata is None or not hits:
            return out
        getter = getattr(self._metadata, "list_groups", None)
        list_assoc = getattr(self._metadata, "list_associations", None)
        if not callable(list_assoc):
            return out
        for hit in hits:
            assocs = list_assoc(hit.asset_id)
            for assoc in assocs:
                groups = getter(assoc["id"]) if callable(getter) else []
                for group in groups:
                    idx = int(group.get("group_index") or group.get("unit_index") or 0)
                    text = group.get("text") or ""
                    if idx == hit.unit_index and text:
                        out[hit.asset_id] = text
                        out[f"{hit.asset_id}:{idx}"] = text
        return out
