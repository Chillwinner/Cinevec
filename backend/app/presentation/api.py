from __future__ import annotations

from fastapi import APIRouter

from app.presentation.routers import (
    assets,
    faces,
    jobs,
    library,
    plugins,
    search,
    sources,
    system,
)
from app.presentation.routers.common import (
    _assets_with_tags,
    _c,
    _cover_assets,
    _privacy_unlocked,
    asset_out,
    job_out,
    source_out,
)

router = APIRouter(prefix="/api")

router.include_router(system.router)
router.include_router(sources.router)
router.include_router(assets.router)
router.include_router(jobs.router)
router.include_router(search.router)
router.include_router(faces.router)
router.include_router(library.router)
router.include_router(plugins.router)

__all__ = [
    "router",
    "_c",
    "_privacy_unlocked",
    "_assets_with_tags",
    "_cover_assets",
    "source_out",
    "asset_out",
    "job_out",
]
