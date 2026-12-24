from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import TYPE_CHECKING

from app.domain.errors import AppError
from app.infra.clock import now

logger = logging.getLogger(__name__)

if TYPE_CHECKING:
    from app.application.job_service import JobService
    from app.infra.config import Settings


class JobDispatcher:
    """Dual-lane in-process dispatcher. SQLite is the queue; not FastAPI BackgroundTasks."""

    def __init__(self, jobs: JobService, settings: Settings, *, work_root: Path | None = None) -> None:
        self._jobs = jobs
        self._settings = settings
        self._work_root = work_root
        self._stop = threading.Event()
        self._preprocess_thread: threading.Thread | None = None
        self._embed_thread: threading.Thread | None = None
        self.worker_id = "dispatcher-1"
        self._low_power_mode: bool = False
        self._media_active_until: float = 0.0
        self._low_power_lock = threading.Lock()

    @property
    def low_power_mode(self) -> bool:
        return self._low_power_mode

    def set_low_power_mode(self, enabled: bool) -> bool:
        self._low_power_mode = bool(enabled)
        return self._low_power_mode

    def mark_media_active(self, seconds: float = 3.0) -> None:
        self._media_active_until = max(self._media_active_until, time.monotonic() + max(0.5, float(seconds)))

    def _playback_active(self) -> bool:
        return time.monotonic() < self._media_active_until

    def start(self) -> None:
        self._stop.clear()
        if self._work_root is not None:
            try:
                self._jobs.cleanup_orphan_work(self._work_root)
            except Exception as exc:
                logger.warning("cleanup_orphan_work failed: %s", exc)
        if not (self._preprocess_thread and self._preprocess_thread.is_alive()):
            self._preprocess_thread = threading.Thread(
                target=self._loop,
                args=("preprocess-1", "preprocess"),
                name="pica-preprocess",
                daemon=True,
            )
            self._preprocess_thread.start()
        if not (self._embed_thread and self._embed_thread.is_alive()):
            self._embed_thread = threading.Thread(
                target=self._loop,
                args=("embed-1", "embed"),
                name="pica-embed",
                daemon=True,
            )
            self._embed_thread.start()

    def is_healthy(self) -> bool:
        return bool(
            self._preprocess_thread
            and self._preprocess_thread.is_alive()
            and self._embed_thread
            and self._embed_thread.is_alive()
        )

    def ensure_running(self) -> None:
        if not self._stop.is_set() and not self.is_healthy():
            self.start()

    def stop(self) -> None:
        self._stop.set()
        for thread in (self._preprocess_thread, self._embed_thread):
            if thread:
                thread.join(timeout=2)

    def _loop(self, worker_id: str, lane: str) -> None:
        while not self._stop.is_set():
            try:
                if lane == "preprocess":
                    try:
                        self._jobs.tick_schedule()
                    except Exception as exc:
                        # 调度失败不中断分发循环
                        logger.debug("tick_schedule failed: %s", exc)
                if self._jobs.query_priority_active() or (self._low_power_mode and self._playback_active()):
                    time.sleep(max(self._settings.worker_poll_seconds, 0.35))
                    continue
                if self._low_power_mode:
                    with self._low_power_lock:
                        job = self._jobs.claim_next(worker_id, lane=lane)
                        if job is not None:
                            try:
                                self._jobs.run_claimed(job, worker_id, lane=lane)
                            except AppError as exc:
                                try:
                                    self._jobs.fail(job.id, exc.code, exc.message)
                                except Exception as fail_exc:
                                    logger.warning("Failed to mark job %s failed: %s", job.id, fail_exc)
                            except Exception as exc:
                                logger.warning("Unexpected error running job %s on lane %s: %s", job.id, lane, exc)
                                try:
                                    self._jobs.fail(job.id, "worker_error", f"任务执行出错：{exc}")
                                except Exception as fail_exc:
                                    logger.warning("Failed to mark job %s failed: %s", job.id, fail_exc)
                    if job is None:
                        time.sleep(max(self._settings.worker_poll_seconds, 0.4))
                        continue
                    time.sleep(0.15)
                    _ = now()
                    continue
                job = self._jobs.claim_next(worker_id, lane=lane)
                if job is None:
                    time.sleep(self._settings.worker_poll_seconds)
                    continue
                try:
                    self._jobs.run_claimed(job, worker_id, lane=lane)
                except AppError as exc:
                    try:
                        self._jobs.fail(job.id, exc.code, exc.message)
                    except Exception as fail_exc:
                        logger.warning("Failed to mark job %s failed: %s", job.id, fail_exc)
                except Exception as exc:  # 保底：未知错误写入任务，避免卡死
                    logger.warning("Unexpected error running job %s on lane %s: %s", job.id, lane, exc)
                    try:
                        self._jobs.fail(job.id, "worker_error", f"任务执行出错：{exc}")
                    except Exception as fail_exc:
                        logger.warning("Failed to mark job %s failed: %s", job.id, fail_exc)
                # 一个安全单元结束后再检查查询优先
                _ = now()
            except Exception as exc:
                # 兜底守护：防止任何未预期异常导致后台预处理/向量化线程永久退出
                logger.warning("Worker loop error on lane %s: %s", lane, exc)
                time.sleep(max(self._settings.worker_poll_seconds, 0.5))
