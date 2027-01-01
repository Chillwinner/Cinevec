from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.infra.local_vector_index import LocalNumpyVectorIndex
from app.main import create_app
from app.infra.config import Settings


def test_local_numpy_vector_index_roundtrip_and_filter(tmp_path: Path):
    idx = LocalNumpyVectorIndex(
        tmp_path / "vectors_local.db",
        profile="default",
        model_id="test_model",
        model_version="v1",
        dim=4,
        preprocess_version="v1",
    )
    assert idx.available() is True
    assert idx.probe()["ok"] is True

    written = idx.upsert_records(
        "frame",
        [
            {"id": "a1:0", "asset_id": "a1", "version": 1, "unit_index": 0, "time_seconds": 1.0, "preview_key": "p1", "vector": [1.0, 0.0, 0.0, 0.0]},
            {"id": "a2:0", "asset_id": "a2", "version": 1, "unit_index": 0, "time_seconds": 2.0, "preview_key": "p2", "vector": [0.0, 1.0, 0.0, 0.0]},
            {"id": "a3:0", "asset_id": "a3", "version": 1, "unit_index": 0, "time_seconds": 3.0, "preview_key": "p3", "vector": [0.8, 0.6, 0.0, 0.0]},
        ],
    )
    assert written == 3

    hits = idx.search("frame", [1.0, 0.0, 0.0, 0.0], limit=2)
    assert [h["asset_id"] for h in hits] == ["a1", "a3"]
    assert hits[0]["score"] > 0.99

    filtered = idx.search("frame", [1.0, 0.0, 0.0, 0.0], limit=5, filter_expr='asset_id in ["a2", "a3"]')
    assert [h["asset_id"] for h in filtered] == ["a3", "a2"]

    reps = idx.fetch_representative_vectors("frame", ["a1", "a2"])
    assert set(reps.keys()) == {"a1", "a2"}
    assert len(reps["a1"]) == 4

    del_res = idx.delete_by_asset("a1")
    assert del_res.succeeded is True
    hits_after = idx.search("frame", [1.0, 0.0, 0.0, 0.0], limit=5)
    assert all(h["asset_id"] != "a1" for h in hits_after)


def test_spa_static_serving_when_static_dir_set(tmp_path: Path, monkeypatch):
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True)
    (dist / "index.html").write_text("<html><body>CineVec SPA</body></html>", encoding="utf-8")
    (assets / "app.js").write_text("console.log('ok');", encoding="utf-8")

    monkeypatch.setenv("CINEVEC_LOAD_DOTENV", "0")
    monkeypatch.setenv("CINEVEC_STATIC_DIR", str(dist))
    settings = Settings(
        sqlite_path=tmp_path / "pica.db",
        work_dir=tmp_path / "work",
        storage_backend="local",
        storage_local_dir=tmp_path / "store",
        vector_backend="local_numpy",
        worker_enabled=False,
    )
    app = create_app(settings=settings, worker_enabled=False)
    with TestClient(app) as client:
        r_root = client.get("/")
        assert r_root.status_code == 200
        assert "CineVec SPA" in r_root.text
        r_route = client.get("/library")
        assert r_route.status_code == 200
        assert "CineVec SPA" in r_route.text
        r_asset = client.get("/assets/app.js")
        assert r_asset.status_code == 200
        r_api = client.get("/api/health")
        assert r_api.status_code == 200


def test_desktop_setup_gate_requires_model_init(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("CINEVEC_LOAD_DOTENV", "0")
    monkeypatch.setenv("CINEVEC_DESKTOP_MODE", "1")
    settings = Settings(
        sqlite_path=tmp_path / "pica.db",
        work_dir=tmp_path / "work",
        storage_backend="local",
        storage_local_dir=tmp_path / "store",
        vector_backend="local_numpy",
        worker_enabled=False,
    )
    app = create_app(settings=settings, worker_enabled=False)
    with TestClient(app) as client:
        r = client.get("/api/setup/status")
        assert r.status_code == 200
        data = r.json()
        assert data["desktop_mode"] is True
        assert data["setup_required"] is True
        assert data["configured"] is False

        # Unreachable remote encoder must be rejected and NOT unlock the app
        bad = client.post("/api/setup/connect-remote", json={"url": "http://127.0.0.1:59999", "preset": "embeddinggemma2"})
        assert bad.status_code == 503
        r2 = client.get("/api/setup/status")
        assert r2.json()["setup_required"] is True
