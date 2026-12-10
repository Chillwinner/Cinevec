from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient

from app.domain.errors import DependencyError
from app.infra.clip_http import ClipHttpVisualEncoder
from app.infra.config import Settings
from app.infra.embeddinggemma_http import EmbeddingGemmaHttpVisualEncoder
from app.infra.file_store import LocalDiskFileStore
from app.infra.milvus_lite import MilvusLiteIndex
from app.infra.milvus_rest import MilvusRestIndex
from app.main import build_encoders, build_vector_index, create_app
from tests.conftest import FakeReader
from tests.fakes import MemoryEncoder, MemoryVectorIndex
from tests.media_fixtures import write_png_pattern


def test_encoder_preset_expands_gemma2_and_clip_with_override():
    gemma = Settings(
        encoder_preset="embeddinggemma2",
        encoder_url="http://127.0.0.1:8001",
    )
    assert gemma.encoder_backend == "remote_http"
    assert gemma.clip_http_base_url == "http://127.0.0.1:8001"
    assert gemma.model_family == "embeddinggemma2"
    assert gemma.model_dim == 768
    assert gemma.encoder_contract_status == "verified"
    assert gemma.task_prefix_applied_by == "server"
    assert gemma.preprocess_version == "full_frame_passthrough_v1"
    visual, _ = build_encoders(gemma)
    assert isinstance(visual, EmbeddingGemmaHttpVisualEncoder)
    assert visual.expected_dim == 768
    assert visual.public_status()["embed_dim"] == 768

    clip = Settings(
        encoder_preset="chinese_clip",
        encoder_url="http://127.0.0.1:8009",
        model_version="fp32_custom",
    )
    assert clip.model_family == "chinese_clip"
    assert clip.model_dim == 512
    assert clip.model_version == "fp32_custom"
    visual_clip, _ = build_encoders(clip)
    assert isinstance(visual_clip, ClipHttpVisualEncoder)
    assert visual_clip.expected_dim == 512


def test_cinevec_env_prefix_and_legacy_pica_compat(monkeypatch):
    monkeypatch.setenv("CINEVEC_LOAD_DOTENV", "0")
    monkeypatch.setenv("CINEVEC_ENCODER_PRESET", "embeddinggemma2")
    monkeypatch.setenv("CINEVEC_ENCODER_URL", "http://10.0.0.2:8001")
    monkeypatch.setenv("CINEVEC_VECTOR_BACKEND", "milvus_rest")
    monkeypatch.setenv("CINEVEC_VECTOR_URI", "http://10.0.0.2:19530")
    monkeypatch.setenv("CINEVEC_STORAGE_BACKEND", "local")
    monkeypatch.setenv("PICA_MAX_UPLOAD_FILES", "77")

    s = Settings()
    assert s.clip_http_base_url == "http://10.0.0.2:8001"
    assert s.model_dim == 768
    assert s.resolved_vector_backend() == "milvus_rest"
    assert s.milvus_uri == "http://10.0.0.2:19530"
    assert s.storage_backend == "local"
    assert s.max_upload_files == 77


def test_vector_backend_registry_routes_lite_and_rest(tmp_path: Path):
    lite = Settings(
        vector_backend="milvus_lite",
        milvus_lite_path=tmp_path / "lite.db",
        encoder_preset="embeddinggemma2",
    )
    idx_lite = build_vector_index(lite)
    assert isinstance(idx_lite, MilvusLiteIndex)

    legacy_lite = Settings(
        milvus_backend="lite",
        milvus_lite_path=tmp_path / "legacy.db",
        encoder_preset="embeddinggemma2",
    )
    assert isinstance(build_vector_index(legacy_lite), MilvusLiteIndex)

    rest = Settings(
        vector_backend="milvus_rest",
        vector_uri="http://127.0.0.1:19530",
        encoder_preset="embeddinggemma2",
    )
    idx_rest = build_vector_index(rest)
    assert isinstance(idx_rest, MilvusRestIndex)


def test_local_disk_file_store_roundtrip_and_traversal_guard(tmp_path: Path):
    store = LocalDiskFileStore(tmp_path / "store")
    assert store.available() is True
    assert store.public_status()["backend"] == "local"

    store.put_bytes("previews/a/0.jpg", b"hello-jpeg", "image/jpeg")
    assert store.exists("previews/a/0.jpg") is True
    assert store.get_bytes("previews/a/0.jpg") == b"hello-jpeg"
    assert store.head("previews/a/0.jpg")["size"] == 10
    assert store.get_range("previews/a/0.jpg", 0, 4) == b"hello"
    assert store.delete_object("previews/a/0.jpg") is True
    assert store.exists("previews/a/0.jpg") is False

    try:
        store.put_bytes("../escape.txt", b"nope", "text/plain")
    except DependencyError:
        pass
    else:
        raise AssertionError("path traversal should be rejected")


def test_app_uploads_and_serves_media_with_local_storage_zero_minio(tmp_path: Path):
    img_path = tmp_path / "sample.png"
    img_bytes = write_png_pattern(img_path, "checker")
    settings = Settings(
        sqlite_path=tmp_path / "pica.db",
        work_dir=tmp_path / "work",
        storage_backend="local",
        storage_local_dir=tmp_path / "local_store",
        worker_enabled=False,
    )
    app = create_app(
        settings=settings,
        sqlite_path=tmp_path / "pica.db",
        work_root=tmp_path / "work",
        source_reader=FakeReader("ok"),
        encoder=MemoryEncoder(dim=8),
        subtitle_encoder=MemoryEncoder(dim=8),
        index=MemoryVectorIndex(dim=8),
        worker_enabled=False,
    )
    with TestClient(app) as client:
        st = client.get("/api/status").json()
        assert st["file_store"]["status"] == "ok"
        assert st["file_store"]["backend"] == "local"
        assert st["minio_s3"]["backend"] == "local"

        sources = client.get("/api/sources").json()["items"]
        assert len(sources) == 1
        assert sources[0]["is_platform_storage"] is True
        probe = client.post(f"/api/sources/{sources[0]['id']}/probe")
        assert probe.status_code == 200
        assert probe.json()["last_probe_status"] == "ok"

        uploaded = client.post(
            "/api/uploads",
            data={"meta": json.dumps([{"relative_path": "sample.png", "vectorize": True}])},
            files=[("files", ("sample.png", BytesIO(img_bytes), "image/png"))],
        )
        assert uploaded.status_code == 201, uploaded.text
        aid = uploaded.json()["assets"][0]["id"]

        jobs = client.app.state.container.jobs
        claimed = jobs.claim_next("test-worker")
        assert claimed is not None
        jobs.run_claimed(claimed, "test-worker")

        cover = client.get(f"/api/assets/{aid}/cover")
        assert cover.status_code == 200
        assert len(cover.content) > 0
        media = client.get(f"/api/assets/{aid}/media")
        assert media.status_code == 200
        assert media.content == img_bytes
