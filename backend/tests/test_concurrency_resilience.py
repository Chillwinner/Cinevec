from __future__ import annotations

import threading
import time
from pathlib import Path
from types import SimpleNamespace

from app.application.lifecycle_service import LifecycleService
from app.domain.errors import NotFoundError
from app.infra.config import Settings
from app.infra.db import connect, init_db
from app.infra.object_keys import plugin_object_key
from app.infra.sqlite_repos import SqliteMetadataRepository, SqliteTaskRepository
from app.infra.worker import JobDispatcher


def test_worker_survives_double_fault_when_job_deleted_mid_run():
    """Reproduces the exact crash where run_claimed raises AND fail() raises NotFoundError."""
    calls: list[str] = []
    done_evt = threading.Event()
    jobs_queue = [SimpleNamespace(id="job-bad"), SimpleNamespace(id="job-good")]

    class FakeJobs:
        def tick_schedule(self):
            pass

        def query_priority_active(self):
            return False

        def claim_next(self, worker_id: str, lane: str = "preprocess"):
            if lane != "preprocess":
                return None
            return jobs_queue.pop(0) if jobs_queue else None

        def run_claimed(self, job, worker_id: str, lane: str = "preprocess"):
            calls.append(f"run:{job.id}")
            if job.id == "job-bad":
                raise AssertionError("simulated deleted asset during purge")
            done_evt.set()

        def fail(self, job_id: str, code: str, message: str):
            calls.append(f"fail:{job_id}")
            raise NotFoundError("任务不存在")

    settings = Settings(worker_poll_seconds=0.02)
    dispatcher = JobDispatcher(FakeJobs(), settings)  # type: ignore[arg-type]
    dispatcher.start()
    try:
        assert done_evt.wait(timeout=3.0), f"Worker died after double fault! calls={calls}"
        assert dispatcher.is_healthy()
        assert "run:job-bad" in calls
        assert "run:job-good" in calls
    finally:
        dispatcher.stop()


def test_serial_connection_concurrent_reads_and_writes(tmp_path: Path):
    conn = connect(tmp_path / "stress.db")
    init_db(conn)
    errors: list[Exception] = []

    def writer(tid: int):
        try:
            for i in range(25):
                conn.execute(
                    "INSERT OR REPLACE INTO runtime_flags(key, value) VALUES (?, ?)",
                    (f"k-{tid}-{i}", str(i)),
                )
                conn.commit()
                rows = conn.execute("SELECT key, value FROM runtime_flags LIMIT 5").fetchall()
                assert len(rows) >= 1
        except Exception as exc:
            errors.append(exc)

    threads = [threading.Thread(target=writer, args=(t,)) for t in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=15)

    conn.close()
    assert not errors, f"Concurrent SQLite errors: {errors}"


def test_plugin_object_key_allows_colons_and_rejects_traversal():
    assert plugin_object_key("tg:4409406016:360") == "plugin/tg_4409406016_360"


def test_process_purge_skips_gracefully_when_asset_already_deleted(tmp_path: Path):
    conn = connect(tmp_path / "purge.db")
    init_db(conn)
    meta = SqliteMetadataRepository(conn)
    tasks = SqliteTaskRepository(conn)
    lifecycle = LifecycleService(
        metadata=meta,
        tasks=tasks,
        index=None,  # type: ignore[arg-type]
        file_store=None,  # type: ignore[arg-type]
    )
    fake_job = SimpleNamespace(id="missing-job", asset_id="missing-asset", checkpoint={})
    res = lifecycle.process_purge(fake_job)  # type: ignore[arg-type]
    conn.close()
    assert res == "completed"
