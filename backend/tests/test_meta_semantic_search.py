from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.application.meta_index_service import build_meta_chunks
from app.infra.config import Settings
from app.main import create_app


class _KeywordStubEncoder:
    """Deterministic 4-dim encoder mapping keywords to orthogonal axes for testing plot vs visual vs RRF."""

    def __init__(self, *, is_available: bool = True) -> None:
        self._available = is_available

    def available(self) -> bool:
        return self._available

    def status_message(self) -> str:
        return "ok" if self._available else "offline"

    def _vec(self, text: str) -> list[float]:
        t = (text or "").lower()
        v = [0.05, 0.05, 0.05, 0.05]
        if any(k in t for k in ("温泉", "旅馆", "重逢", "onsen")):
            v[0] += 1.0
        if any(k in t for k in ("海边", "日落", "beach", "sunset")):
            v[1] += 1.0
        if any(k in t for k in ("时空", "循环", "悬疑", "time")):
            v[2] += 1.0
        if any(k in t for k in ("钢琴", "失忆", "piano")):
            v[3] += 1.0
        norm = math.sqrt(sum(x * x for x in v)) or 1.0
        return [x / norm for x in v]

    def encode_text(self, text: str) -> list[float]:
        return self._vec(text)

    def encode_text_for_task(self, text: str, *, role: str = "query", title: str | None = None) -> list[float]:
        return self._vec(f"{title or ''} {text}")

    def encode_texts_for_task(self, texts: list[str], *, role: str = "document") -> list[list[float]]:
        return [self._vec(t) for t in texts]

    def encode_image(self, image_bytes: bytes) -> list[float]:
        return self._vec("beach sunset")


class _InMemoryMultiModalityIndex:
    """In-memory VectorIndex supporting separate `frame` and `meta` modality collections."""

    def __init__(self) -> None:
        self._collections: dict[str, dict[str, dict[str, Any]]] = {}

    def available(self) -> bool:
        return True

    def status_message(self) -> str:
        return "ok"

    def name_for(self, modality: str) -> str:
        return f"stub_col_{modality}"

    def upsert_records(self, modality: str, records: list[dict[str, Any]]) -> int:
        col = self._collections.setdefault(self.name_for(modality), {})
        for rec in records:
            col[str(rec["id"])] = dict(rec)
        return len(records)

    def delete_by_asset(self, asset_id: str, collections: list[str] | None = None) -> dict[str, Any]:
        targets = collections or list(self._collections.keys())
        deleted = 0
        for name in targets:
            col = self._collections.get(name)
            if not col:
                continue
            for vid in [k for k, v in col.items() if v.get("asset_id") == asset_id]:
                col.pop(vid, None)
                deleted += 1
        return {"deleted": deleted}

    def search(
        self,
        modality: str,
        vector: list[float],
        *,
        limit: int,
        offset: int = 0,
        filter_expr: str | None = None,
    ) -> list[dict[str, Any]]:
        col = self._collections.get(self.name_for(modality), {})
        scored = []
        for rec in col.values():
            vec = rec["vector"]
            sim = sum(a * b for a, b in zip(vector, vec))
            scored.append({**rec, "score": float(sim)})
        scored.sort(key=lambda r: -r["score"])
        return scored[offset : offset + limit]


def test_build_meta_chunks_long_description() -> None:
    class _FakeAsset:
        series = "夜行者系列"
        display_name = "第三集 温泉重逢"
        attributes = {"code": "NX-03", "year": "2025"}
        description = ("主人公出差提前回家后在偏远温泉旅馆躲雨，意外与多年未见的青梅竹马重逢。" * 15)

    chunks = build_meta_chunks(_FakeAsset(), tags=["悬疑"], people_names=["林夏"])
    assert 2 <= len(chunks) <= 4
    assert "系列: 夜行者系列" in chunks[0]
    assert "code=NX-03" in chunks[0]
    assert "林夏" in chunks[0]


def test_plot_visual_all_rrf_and_patch_reindex(tmp_path: Path) -> None:
    db_path = tmp_path / "test.db"
    enc = _KeywordStubEncoder()
    idx = _InMemoryMultiModalityIndex()
    settings = Settings(worker_enabled=False, storage_backend="local", storage_local_dir=tmp_path / "store")
    app = create_app(settings=settings, sqlite_path=db_path, encoder=enc, index=idx, worker_enabled=False)

    with TestClient(app) as client:
        container = app.state.container
        meta = container.imports._metadata

        # Create a source + 3 assets:
        # A1: both visual (onsen) + plot (onsen) -> mixed
        # A2: plot only (onsen), no frame vectors -> plot
        # A3: visual only (onsen), no description -> visual
        src = container.sources.create(
            name="test-src",
            endpoint="http://local",
            bucket="b",
            region="",
            role="input",
            is_platform_storage=True,
            access_key=None,
            secret_key=None,
        )
        assets, _jobs = container.imports.import_items(
            src.id,
            [
                {"object_key": "v1.mp4", "vectorize": True, "display_name": "温泉海边片"},
                {"object_key": "v2.mp4", "vectorize": True, "display_name": "无画面仅剧情片"},
                {"object_key": "v3.mp4", "vectorize": True, "display_name": "纯画面片"},
            ],
        )
        a1, a2, a3 = assets

        # Mark A1 & A3 as frame-indexed (ready_version=1) and insert frame vectors into `frame`
        meta.update_asset(
            a1.id,
            index_state="ready",
            ready_version=1,
            description="在温泉旅馆躲雨时青梅竹马意外重逢的故事。",
            series="温泉物语",
            attributes={"code": "OS-01", "year": "2025"},
        )
        meta.update_asset(
            a2.id,
            description="主角在温泉旅馆偶遇多年未见的旧友并揭开秘密。",
            series="温泉物语",
            attributes={"code": "OS-02"},
        )
        meta.update_asset(a3.id, index_state="ready", ready_version=1)

        onsen_vec = enc.encode_text("温泉 旅馆")
        idx.upsert_records(
            "frame",
            [
                {"id": f"{a1.id}:1:frame:0", "vector": onsen_vec, "asset_id": a1.id, "version": 1, "unit_index": 0, "time_seconds": 12.5, "preview_key": "p1.jpg"},
                {"id": f"{a3.id}:1:frame:0", "vector": onsen_vec, "asset_id": a3.id, "version": 1, "unit_index": 0, "time_seconds": 45.0, "preview_key": "p3.jpg"},
            ],
        )

        # Backfill meta vectors via POST /api/meta/backfill
        bf = client.post("/api/meta/backfill")
        assert bf.status_code == 200
        bf_data = bf.json()
        assert bf_data["indexed"] == 2
        assert bf_data["skipped"] == 1
        assert len(meta.get_asset_text_chunks(a1.id)) == 1
        assert len(meta.get_asset_text_chunks(a2.id)) == 1

        # 1. Pure plot search
        r_plot = client.post("/api/search/text", json={"query": "温泉旅馆重逢", "search_scope": "plot"})
        assert r_plot.status_code == 200
        plot_items = r_plot.json()["items"]
        assert {it["asset_id"] for it in plot_items} == {a1.id, a2.id}
        for it in plot_items:
            assert it["hit_source"] == "plot"
            assert it["time_seconds"] is None
            assert it["plot_excerpt"] and "温泉旅馆" in it["plot_excerpt"]
            assert it["plot_score"] is not None
            assert it["visual_score"] is None
            assert it["series"] == "温泉物语"
            assert "code" in it["attributes"]

        # 2. Pure visual search
        r_vis = client.post("/api/search/text", json={"query": "温泉旅馆", "search_scope": "visual"})
        assert r_vis.status_code == 200
        vis_items = r_vis.json()["items"]
        assert {it["asset_id"] for it in vis_items} == {a1.id, a3.id}
        for it in vis_items:
            assert it["hit_source"] == "visual"
            assert it["time_seconds"] is not None
            assert it["visual_score"] is not None

        # 3. Hybrid RRF `all` search: A1 (mixed) must rank #1, A2 (plot-only) has time_seconds=None, A3 (visual-only) has time_seconds=45.0
        r_all = client.post("/api/search/text", json={"query": "温泉旅馆重逢", "search_scope": "all"})
        assert r_all.status_code == 200
        all_items = r_all.json()["items"]
        assert len(all_items) == 3
        assert all_items[0]["asset_id"] == a1.id
        assert all_items[0]["hit_source"] == "mixed"
        assert all_items[0]["time_seconds"] == 12.5
        assert all_items[0]["plot_excerpt"] is not None
        by_id = {it["asset_id"]: it for it in all_items}
        assert by_id[a2.id]["hit_source"] == "plot"
        assert by_id[a2.id]["time_seconds"] is None
        assert by_id[a3.id]["hit_source"] == "visual"
        assert by_id[a3.id]["time_seconds"] == 45.0

        # 4. PATCH description triggers instant meta reindex without touching asset.version
        version_before = meta.get_asset(a2.id).version
        patch_resp = client.patch(
            f"/api/assets/{a2.id}",
            json={"description": "一位老钢琴师逐渐失忆却仍记得旋律的故事。", "series": "音乐档案", "attributes": {"code": "PN-09"}},
        )
        assert patch_resp.status_code == 200
        assert meta.get_asset(a2.id).version == version_before

        r_piano = client.post("/api/search/text", json={"query": "老钢琴师失忆", "search_scope": "plot"})
        assert r_piano.status_code == 200
        piano_items = r_piano.json()["items"]
        assert piano_items[0]["asset_id"] == a2.id
        assert "老钢琴师" in (piano_items[0]["plot_excerpt"] or "")
        assert piano_items[0]["series"] == "音乐档案"
        assert piano_items[0]["attributes"] == {"code": "PN-09"}

        # 5. Silent degradation when encoder is offline during PATCH
        enc._available = False
        patch_offline = client.patch(f"/api/assets/{a2.id}", json={"description": "离线保存测试简介"})
        assert patch_offline.status_code == 200
        assert patch_offline.json()["description"] == "离线保存测试简介"
