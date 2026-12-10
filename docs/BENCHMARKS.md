# CineVec Performance & Resource Benchmarks

This document records verified measurements taken on real CineVec workloads across indexing, media preview delivery, and resource footprint.

---

## 1. Media Preview & Range Streaming (S3 / MinIO Connection Pooling)

**Bottleneck identified**: Constructing a fresh `boto3.session.Session().client("s3", ...)` on every HTTP request incurred ~600 ms of botocore service-model loading and TCP handshake overhead per image/range request on Windows.

**Optimization**: Added thread-safe cached S3 client pool (`get_cached_s3_client`, `max_pool_connections=32`) in `backend/app/infra/file_store.py` (shared with `backend/app/infra/s3_reader.py`), plus `Cache-Control: private, max-age=3600` on cover/preview responses in `backend/app/presentation/api.py`.

**Measured on local Docker MinIO (`127.0.0.1:9000`) + FastAPI (`127.0.0.1:8008`)**:

| Operation | Before (No Pool) | After (Pooled S3 Client) | Speedup |
| :--- | ---: | ---: | ---: |
| Single cover thumbnail (`GET /api/assets/{id}/cover`, ~40 KB) | `2,643.0 ms` | **`10.1 ms`** | **~261×** |
| 5 sequential covers (library grid / search row) | `11,149.0 ms` | **`53.8 ms`** | **~207×** |
| Video 512 KB HTTP Range chunk (`GET /api/assets/{id}/media`) | `2,414.8 ms` | **`142.1 ms`** | **~17×** |

---

## 2. Visual Indexing & Face Recognition Pipeline (`v1.1+`)

### Micro-Batched Visual Indexing
- Replaced frame-by-frame encode-and-upsert loops with `batch_size=32` micro-batches, **4-worker concurrent image encoding**, and batched Milvus `upsert_records` (`backend/app/application/index_write_service.py`).
- Video preprocessing uploads 720p keyframe previews asynchronously via a **4-worker thread pool** and flushes before stage handoff (`backend/app/application/pipeline_service.py`).
- **Dual-lane concurrent workers**: `preprocess` (FFmpeg keyframe extraction) and `embed` (HTTP vector inference) execute in parallel; in Zero-Retention mode (`store_original=false`), the temporary raw video is deleted immediately after keyframes are extracted.

### Decoupled Background Face Indexing
- Face detection (`InsightFace buffalo_sc`, 512-d ArcFace embeddings) is decoupled from visual search readiness into a lower-priority `index_faces` job (`backend/app/application/job_service.py`), so imported media becomes visually searchable immediately without waiting for face clustering.
- Long videos are capped to **16 uniformly sampled keyframes** (`max_video_frames=16`), and face crops upload via a **6-worker thread pool** (`backend/app/application/face_service.py`).

### Hybrid Multi-Person + Semantic Search
- `SearchService` pre-filters candidate `asset_id`s from `faces` + `asset_people` (union semantics across selected people) and pushes `asset_id in [...]` directly into Milvus `filter_expr` when the candidate set is `<= 1,000`, avoiding post-hoc over-scanning.
- Eliminated the `list_frames` N+1 query by only fetching keyframe metadata for the final matched asset set.

---

## 3. Memory & Footprint Profile

CineVec decouples the **Core** (API + SQLite + Milvus Lite + Web UI) from the **Encoder** (`EmbeddingGemma 2`), so memory budgets scale independently:

| Component | Typical RAM | Disk | Notes |
| :--- | :--- | :--- | :--- |
| **CineVec Core** (FastAPI + SQLite + Milvus Lite + Web) | `< 500 MB` | `~5 GB` (index + previews) | Runs 24/7 on entry NAS / mini PC / 2 GB VPS |
| **MinIO** (optional — replaceable with `storage_backend=local`) | `~250–350 MB` | Depends on retained originals | Set `CINEVEC_STORAGE_BACKEND=local` to drop MinIO completely |
| **EmbeddingGemma 2 Encoder** (`EMBED_DISABLE_AUDIO=true`) | `~2.5 GB` (CPU) / `~1.5 GB` VRAM (`bfloat16`) | `~2 GB` HF weight cache | Drops unused 300M audio tower (~440M active params); offloadable to any LAN GPU / Mac MPS |

---

## 4. Storage Efficiency (Zero-Retention Mode)

When importing via plugins (e.g. `POST /api/v1/imports` with `store_original=false` and `source_url`), CineVec retains only:
- 1 cover JPEG + sampled 720p keyframe previews (~40–120 KB per frame)
- 768-d visual vectors in Milvus Lite + 512-d face centroids in SQLite
- Original video files are never duplicated, keeping index storage at **< 1% of raw video archive size**.
