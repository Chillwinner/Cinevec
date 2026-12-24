# Contributing to CineVec

Thank you for your interest in contributing to **CineVec**! This guide covers project layout, local development, testing, and how to submit a clean Pull Request.

---

## 1. Repository Architecture

CineVec follows a layered architecture to keep domain logic decoupled from HTTP/UI delivery:

```text
├── backend/
│   ├── app/
│   │   ├── domain/          # Core models, errors, repository/service ports (zero framework deps)
│   │   ├── application/     # Business services (search, pipeline, lifecycle, plugin host, watch folders)
│   │   ├── infra/           # Adapters (SQLite, Milvus Lite/REST, local/S3 file store, FFmpeg, InsightFace)
│   │   └── presentation/
│   │       ├── api.py       # Thin FastAPI /api router aggregator
│   │       ├── deps.py      # Dependency injection container
│   │       └── routers/     # Focused route modules (assets, search, sources, jobs, faces, library, plugins, system)
│   └── tests/               # Pytest unit & integration tests
├── web/
│   └── src/
│       ├── api.ts           # Typed API client & safe JSON/error wrapper
│       ├── cinema/          # 3D CinemaCarousel, SemanticGalaxy, ScreeningRoom, cinema.css
│       ├── components/      # Reusable UI components & hooks (AddFlow, PluginCenterPanel, useVideoScrub, ...)
│       └── pages/           # Top-level routes + extracted sub-modules (search/, settings/, pluginWorkspace/)
├── encoder/                 # Standalone multimodal embedding HTTP service
└── docker-compose*.yml      # Modular Docker Compose stacks (local disk default, optional --profile minio)
```

---

## 2. Local Development Setup

### Backend (Python 3.10+)
```bash
cd backend
python -m venv .venv
# Windows: .\.venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8008 --reload
```

### Frontend (Node 20+)
```bash
cd web
npm install
npm run dev -- --host 127.0.0.1 --port 5174
```

---

## 3. Running Checks Before Opening a PR

### Backend Tests
```bash
cd backend
pytest -q
```

### Frontend Typecheck & Production Build
```bash
cd web
npm run build
```

---

## 4. Coding & PR Guidelines

- **Keep layers clean**: Place business rules in `backend/app/application/`, storage/external adapters in `backend/app/infra/`, and thin HTTP bindings in `backend/app/presentation/routers/`.
- **Resource & memory hygiene**:
  - CineVec targets low-memory self-hosted servers. Always stream large media files, bound in-memory caches, close file/PIL/HTTP handles via context managers, and revoke Blob URLs in React cleanups.
  - Never auto-delete user assets when an external source is temporarily unreachable; strictly protect `origin == "hosted"` local originals.
- **No secrets or local data**: Never commit `.env`, cookies, tokens, SQLite databases (`backend/data/`), or local media files.
- **Commit messages**: Prefer Conventional Commits (`feat:`, `fix:`, `refactor:`, `perf:`, `docs:`, `chore:`).
- **Scope**: Keep PRs focused on a single feature or fix. Include screenshots or reproduction steps for UI/behavior changes.
