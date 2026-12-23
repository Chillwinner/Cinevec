from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.infra.config import Settings
from app.infra.file_store import LocalFileStore
from app.main import create_app
from tests.fakes import MemoryEncoder, MemoryVectorIndex
from tests.media_fixtures import write_png_pattern


def test_watched_folder_add_remove_range_and_mount_guard():
    with tempfile.TemporaryDirectory() as tmp:
        tp = Path(tmp)
        watch_dir = tp / "watched_media"
        watch_dir.mkdir(parents=True, exist_ok=True)
        img1 = watch_dir / "one.png"
        write_png_pattern(img1, "checker")

        settings = Settings(sqlite_path=tp / "db.sqlite", worker_enabled=False)
        app = create_app(
            settings,
            sqlite_path=tp / "db.sqlite",
            worker_enabled=False,
            file_store=LocalFileStore(tp / "store", label="pytest"),
            work_root=tp / "work",
            encoder=MemoryEncoder(dim=8),
            index=MemoryVectorIndex(dim=8),
        )
        with TestClient(app) as client:
            created = client.post(
                "/api/watch-folders",
                json={
                    "name": "Local Clips",
                    "path": str(watch_dir),
                    "recursive": True,
                    "interval_seconds": 30,
                    "default_tags": ["auto_watch"],
                    "default_series": "LocalSeries",
                    "scan_now": True,
                },
            )
            assert created.status_code == 201, created.text
            folder = created.json()
            fid = folder["id"]
            assert folder["last_status"] == "ok"
            assert folder["last_added"] == 1

            listed = client.get("/api/assets").json()
            assert listed["total"] == 1
            a1 = listed["items"][0]
            assert a1["origin"] == "local_watch"
            assert a1["series"] == "LocalSeries"
            assert "auto_watch" in a1["tags"]

            # Zero-copy Range media streaming directly from watched folder
            media_resp = client.get(f"/api/assets/{a1['id']}/media", headers={"Range": "bytes=0-15"})
            assert media_resp.status_code == 206
            assert len(media_resp.content) == 16

            # Run full indexing job on watched image and verify original file & dir are untouched!
            jobs = client.app.state.container.jobs
            claimed = jobs.claim_next("test-worker")
            assert claimed is not None
            jobs.run_claimed(claimed, "test-worker")
            assert img1.is_file(), "original watched file must NEVER be deleted by indexing cleanup"
            assert not (watch_dir / "encode").exists(), "encode/ dir must NEVER be created inside watched folder"

            # Add second file and scan
            img2 = watch_dir / "sub" / "two.png"
            img2.parent.mkdir(parents=True, exist_ok=True)
            write_png_pattern(img2, "checker2")
            scan2 = client.post(f"/api/watch-folders/{fid}/scan").json()
            assert scan2["added"] == 1
            assert scan2["removed"] == 0
            assert client.get("/api/assets").json()["total"] == 2

            # Delete first file from disk -> scan auto-excludes it
            img1.unlink()
            scan3 = client.post(f"/api/watch-folders/{fid}/scan").json()
            assert scan3["removed"] == 1
            assert client.get("/api/assets?excluded=false").json()["total"] == 1
            excluded = client.get("/api/assets?excluded=true").json()
            assert excluded["total"] == 1
            assert excluded["items"][0]["id"] == a1["id"]

            # Unmount / missing root folder safety guard: must NOT remove remaining asset!
            shutil.rmtree(watch_dir)
            scan4 = client.post(f"/api/watch-folders/{fid}/scan").json()
            assert scan4["status"] == "unavailable"
            assert scan4["removed"] == 0
            assert client.get("/api/assets?excluded=false").json()["total"] == 1
