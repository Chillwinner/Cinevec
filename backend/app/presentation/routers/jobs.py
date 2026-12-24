from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.domain.errors import AppError
from app.presentation.routers.common import _c, job_out

router = APIRouter()


class QueryPriorityIn(BaseModel):
    active: bool


class LowPowerIn(BaseModel):
    enabled: bool


@router.get("/jobs")
def list_jobs(request: Request, status: str | None = None, stage: str | None = None) -> dict:
    jobs = _c(request).jobs.list_jobs(status)  # type: ignore[arg-type]
    if stage:
        from app.application.dashboard import dashboard_stage

        jobs = [j for j in jobs if dashboard_stage(j) == stage]
    return {"items": [job_out(j) for j in jobs]}


@router.get("/jobs/dashboard")
def jobs_dashboard(request: Request, stage: str | None = None) -> dict:
    dash = _c(request).dashboard
    if dash is None:
        raise AppError("invalid", "仪表盘尚未装配。")
    return dash.snapshot(stage=stage)


@router.get("/jobs/low-power")
def get_low_power(request: Request) -> dict:
    disp = getattr(request.app.state, "dispatcher", None)
    return {"enabled": bool(getattr(disp, "low_power_mode", False))}


@router.put("/jobs/low-power")
def set_low_power(request: Request, body: dict) -> dict:
    disp = getattr(request.app.state, "dispatcher", None)
    want = bool((body or {}).get("enabled"))
    if disp is not None and hasattr(disp, "set_low_power_mode"):
        enabled = disp.set_low_power_mode(want)
    else:
        enabled = want
    return {"enabled": enabled}


@router.post("/jobs/query-priority")
def set_query_priority(request: Request, body: QueryPriorityIn) -> dict:
    _c(request).jobs.set_query_priority(body.active)
    return {"query_priority": body.active}


@router.post("/jobs/retry-failed")
def retry_failed_jobs(request: Request) -> dict:
    retried = _c(request).imports._metadata.retry_failed_jobs()
    return {"ok": True, "retried": retried}


@router.get("/jobs/{job_id}")
def get_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.get(job_id))


@router.post("/jobs/{job_id}/pause")
def pause_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.pause(job_id))


@router.post("/jobs/{job_id}/resume")
def resume_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.resume(job_id))


@router.post("/jobs/{job_id}/retry")
def retry_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.retry(job_id))


@router.post("/jobs/{job_id}/cancel")
def cancel_job(request: Request, job_id: str) -> dict:
    return job_out(_c(request).jobs.cancel(job_id))


@router.delete("/jobs/{job_id}")
def delete_job(request: Request, job_id: str) -> dict:
    _c(request).jobs.delete(job_id)
    return {"ok": True}
