from __future__ import annotations

import sqlite3
import tempfile
import threading
from pathlib import Path

from fastapi.testclient import TestClient

from app.application.search_service import SearchService
from app.domain.models import Asset, Source, compute_aspect_bucket, normalize_code
from app.infra.clock import now
from app.infra.config import Settings
from app.infra.db import connect, init_db
from app.infra.file_store import LocalFileStore
from app.infra.sqlite_repos import SqliteMetadataRepository
from app.main import create_app


def test_wal_read_write_split_and_migration_v21():
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "wal_test.db"
        conn = connect(db_path)
        try:
            init_db(conn)
            # Idempotent re-migrate
            init_db(conn)

            repo = SqliteMetadataRepository(conn)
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
            a = repo.upsert_asset(
                Asset(
                    id="a1",
                    source_id=src.id,
                    object_key="clips/NVDA-001.mp4",
                    kind="video",
                    vectorize=True,
                    status="registered",
                    created_at=now(),
                    updated_at=now(),
                    display_name="NVDA-001 Keynote",
                    width=1920,
                    height=1080,
                    rating=4,
                )
            )
            assert a.norm_code == "NVDA001"
            assert a.aspect_bucket == "landscape"
            assert a.rating == 4

            # Verify concurrent SELECT from worker thread uses read-only connection cleanly
            errors: list[Exception] = []
            results: list[int] = []

            def reader():
                try:
                    rows = conn.execute("SELECT COUNT(*) AS n FROM assets").fetchall()
                    results.append(int(rows[0]["n"]))
                except Exception as exc:
                    errors.append(exc)

            t = threading.Thread(target=reader)
            t.start()
            t.join()
            assert not errors
            assert results == [1]

            # Read-only connection rejects writes if ever attempted directly
            rconn = conn._get_read_conn()
            assert rconn is not None
            try:
                rconn.execute("DELETE FROM assets")
                assert False, "read-only connection should reject DELETE"
            except sqlite3.OperationalError:
                pass
        finally:
            conn.close()


def test_helpers_normalize_and_aspect():
    assert normalize_code("abc-123 demo.mp4") == "ABC123"
    assert normalize_code("no digits here") is None
    assert compute_aspect_bucket(1920, 1080) == "landscape"
    assert compute_aspect_bucket(1080, 1920) == "portrait"
    assert compute_aspect_bucket(1024, 1024) == "square"


def test_v21_api_batch_clips_duplicates_and_stacks():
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
            container = app.state.container
            repo = container.imports._metadata
            src = repo.add_source(
                Source(
                    id="src-api",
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
                    display_name="ABC-101 High Res",
                    description="Primary notes",
                    series="Tech",
                    width=1920,
                    height=1080,
                    etag="same-etag-12345678",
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
                    display_name="ABC-101 Low Res",
                    description="Extra plot from duplicate",
                    width=1280,
                    height=720,
                    etag="same-etag-12345678",
                )
            )
            repo.add_tag(a2.id, "dup_tag")

            # Batch collection + series + rating + remove_tag
            col = client.post("/api/collections", json={"name": "Favorites"}).json()
            res = client.post(
                "/api/assets/batch",
                json={"ids": [a1.id, a2.id], "action": "add_collection", "collection_id": col["id"]},
            )
            assert res.status_code == 200
            assert res.json()["added"] == 2

            res = client.post(
                "/api/assets/batch",
                json={"ids": [a1.id], "action": "set_rating", "rating": 5},
            )
            assert res.status_code == 200
            assert res.json()["items"][0]["asset"]["rating"] == 5

            # Bookmarks + PATCH + Clips Wall
            bm = client.post(
                f"/api/assets/{a2.id}/bookmarks",
                json={"start_seconds": 12.5, "end_seconds": 25.0, "label": "Highlight", "title": "Key Moment", "tags": ["demo"]},
            )
            assert bm.status_code == 201
            bm_id = bm.json()["id"]
            patched = client.patch(f"/api/bookmarks/{bm_id}", json={"title": "Updated Moment"})
            assert patched.status_code == 200
            assert patched.json()["title"] == "Updated Moment"

            clips = client.get("/api/clips").json()
            assert clips["total"] == 1
            assert clips["items"][0]["title"] == "Updated Moment"

            # Duplicates list -> stack -> unstack -> merge
            dups = client.get("/api/duplicates").json()
            assert dups["total_groups"] == 1

            st = client.post("/api/duplicates/stack", json={"primary_id": a1.id, "member_ids": [a1.id, a2.id]})
            assert st.status_code == 200
            # Stacked assets collapse when collapse_stacks=true
            listed = client.get("/api/assets?collapse_stacks=true").json()
            assert listed["total"] == 1
            assert listed["items"][0]["stack_count"] == 2
            # Duplicates hides already-stacked pair
            assert client.get("/api/duplicates").json()["total_groups"] == 0

            # Unstack then merge
            ust = client.post("/api/duplicates/unstack", json={"asset_id": a2.id})
            assert ust.status_code == 200
            mrg = client.post("/api/duplicates/merge", json={"primary_id": a1.id, "duplicate_ids": [a2.id]})
            assert mrg.status_code == 200

            merged_a1 = client.get(f"/api/assets/{a1.id}").json()
            assert "dup_tag" in merged_a1["tags"]
            assert "Extra plot from duplicate" in merged_a1["description"]
            # Reassigned bookmark still visible under primary asset
            assert len(client.get(f"/api/assets/{a1.id}/bookmarks").json()["items"]) == 1

            # Restore excluded asset via batch
            rst = client.post("/api/assets/batch", json={"ids": [a2.id], "action": "restore"})
            assert rst.status_code == 200
            assert rst.json()["items"][0]["asset"]["excluded"] is False

            # Ignore duplicate pair
            ign = client.post("/api/duplicates/ignore", json={"asset_a": a1.id, "asset_b": a2.id})
            assert ign.status_code == 200
            assert client.get("/api/duplicates").json()["total_groups"] == 0


def test_norm_code_exact_boost_in_search():
    class _FakeEncoder:
        def available(self):
            return True

        def status_message(self):
            return "ok"

        def encode_text(self, text):
            return [0.1, 0.2]

        def encode_text_for_task(self, text, role="query"):
            return [0.1, 0.2]

    class _FakeIndex:
        def available(self):
            return True

        def status_message(self):
            return "ok"

        def search(self, modality, vector, limit=20, offset=0, filter_expr=None):
            return []

    with tempfile.TemporaryDirectory() as tmp:
        conn = connect(Path(tmp) / "search.db")
        try:
            init_db(conn)
            repo = SqliteMetadataRepository(conn)
            src = repo.add_source(
                Source(
                    id="src-search",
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
            repo.upsert_asset(
                Asset(
                    id="code-1",
                    source_id=src.id,
                    object_key="files/XYZ-999.mp4",
                    kind="video",
                    vectorize=True,
                    status="indexed",
                    index_state="ready",
                    version=1,
                    ready_version=1,
                    created_at=ts,
                    updated_at=ts,
                    display_name="XYZ-999 Sample",
                )
            )
            svc = SearchService(_FakeEncoder(), _FakeIndex(), metadata=repo)
            res = svc.search("xyz999", search_scope="all")
            assert len(res["items"]) == 1
            assert res["items"][0]["asset_id"] == "code-1"
            assert res["items"][0]["match_reason"] == "exact_code"
        finally:
            conn.close()
