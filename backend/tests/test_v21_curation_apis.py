from __future__ import annotations

import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.domain.models import Asset, Source
from app.infra.clock import now
from app.infra.config import Settings
from app.infra.file_store import LocalFileStore
from app.main import create_app


def test_smart_collections_tags_shuffle_health_and_backup():
    with tempfile.TemporaryDirectory() as tmp:
        tp = Path(tmp)
        settings = Settings(sqlite_path=tp / "db.sqlite", worker_enabled=False)
        app = create_app(
            settings,
            sqlite_path=tp / "db.sqlite",
            worker_enabled=False,
            file_store=LocalFileStore(tp / "store", label="pytest"),
            work_root=tp / "work",
        )
        with TestClient(app) as client:
            repo = client.app.state.container.imports._metadata
            src = repo.add_source(
                Source(
                    id="src-1",
                    name="local",
                    endpoint="",
                    bucket="",
                    region="",
                    role="input",
                    is_platform_storage=True,
                    access_key_configured=False,
                    secret_configured=False,
                    last_probe_status="ok",
                    last_probe_message="",
                    created_at=now(),
                    updated_at=now(),
                ),
                None,
                None,
            )
            ts = now()
            a1 = repo.upsert_asset(
                Asset(
                    id="a1",
                    source_id=src.id,
                    object_key="v1.mp4",
                    kind="video",
                    vectorize=False,
                    status="registered",
                    created_at=ts,
                    updated_at=ts,
                    display_name="Clip One",
                    series="Alpha",
                    rating=5,
                    width=1920,
                    height=1080,
                )
            )
            a2 = repo.upsert_asset(
                Asset(
                    id="a2",
                    source_id=src.id,
                    object_key="v2.mp4",
                    kind="video",
                    vectorize=False,
                    status="registered",
                    created_at=ts,
                    updated_at=ts,
                    display_name="Clip Two",
                    rating=2,
                    width=1080,
                    height=1920,
                )
            )
            repo.add_tag(a1.id, "scifi")
            repo.add_tag(a2.id, "sci-fi")

            # Collection rename
            col = client.post("/api/collections", json={"name": "OldCol"}).json()
            patched_col = client.patch(f"/api/collections/{col['id']}", json={"name": "NewCol"}).json()
            assert patched_col["name"] == "NewCol"

            # Filtered Shuffle
            shuf = client.get("/api/assets/shuffle?rating_min=4&aspect_bucket=landscape").json()
            assert len(shuf["items"]) == 1
            assert shuf["items"][0]["id"] == a1.id

            # Smart Collection CRUD & evaluation
            sc = client.post(
                "/api/smart-collections",
                json={"name": "Top Landscape", "filter": {"rating_min": 4, "aspect_bucket": "landscape"}},
            ).json()
            sc_assets = client.get(f"/api/smart-collections/{sc['id']}/assets").json()
            assert sc_assets["total"] == 1
            assert sc_assets["items"][0]["id"] == a1.id

            # Tag Governance: merge sci-fi -> scifi, alias auto-maps on future add_tag
            merged = client.post("/api/tags/merge", json={"source_tags": ["sci-fi"], "target_tag": "scifi"}).json()
            assert merged["ok"] is True
            summary = client.get("/api/tags/summary").json()["items"]
            assert any(t["tag"] == "scifi" and t["count"] == 2 for t in summary)
            repo.add_tag(a1.id, "sci-fi")
            assert "sci-fi" not in repo.list_tags(a1.id)

            # Archive Health & Metadata Snapshot Backup
            health = client.get("/api/health/archive").json()
            assert health["total_assets"] == 2
            assert health["no_description_count"] == 2
            snap = client.get("/api/export/metadata.json").json()
            assert snap["count"] == 2
            assert any(it["id"] == a1.id and it["series"] == "Alpha" for it in snap["items"])

            # Retry failed jobs
            ret = client.post("/api/jobs/retry-failed").json()
            assert ret["ok"] is True
