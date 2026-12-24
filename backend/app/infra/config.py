from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from pydantic import Field, model_validator
from pydantic_settings import (
    BaseSettings,
    DotEnvSettingsSource,
    EnvSettingsSource,
    SettingsConfigDict,
)

ENCODER_PRESETS: dict[str, dict[str, Any]] = {
    "embeddinggemma2": {
        "encoder_backend": "remote_http",
        "model_family": "embeddinggemma2",
        "model_architecture": "google/embeddinggemma-2",
        "model_id": "embeddinggemma-2",
        "model_version": "v1",
        "model_dim": 768,
        "preprocess_version": "full_frame_passthrough_v1",
        "encoder_contract_status": "verified",
        "task_prefix_applied_by": "server",
    },
    "chinese_clip": {
        "encoder_backend": "remote_http",
        "model_family": "chinese_clip",
        "model_architecture": "ViT-B-16",
        "model_id": "chinese-clip-vit-b-16",
        "model_version": "int8_dynamic",
        "model_dim": 512,
        "preprocess_version": "chinese_clip_official_square_v1",
        "encoder_contract_status": "verified",
        "task_prefix_applied_by": "none",
    },
}

_ENCODER_PRESET_ALIASES: dict[str, str] = {
    "embeddinggemma2": "embeddinggemma2",
    "embeddinggemma-2": "embeddinggemma2",
    "gemma2": "embeddinggemma2",
    "gemma-2": "embeddinggemma2",
    "chinese_clip": "chinese_clip",
    "chinese-clip": "chinese_clip",
    "clip": "chinese_clip",
}

_VECTOR_BACKEND_ALIASES: dict[str, str] = {
    "lite": "milvus_lite",
    "milvus_lite": "milvus_lite",
    "milvus-lite": "milvus_lite",
    "rest": "milvus_rest",
    "milvus_rest": "milvus_rest",
    "milvus-rest": "milvus_rest",
    "milvus": "milvus_rest",
}


def resolve_encoder_preset(name: str | None) -> tuple[str | None, dict[str, Any] | None]:
    raw = (name or "").strip().lower()
    if not raw:
        return None, None
    canonical = _ENCODER_PRESET_ALIASES.get(raw)
    if canonical is None:
        return raw, None
    return canonical, dict(ENCODER_PRESETS[canonical])


def normalize_vector_backend(name: str | None) -> str:
    raw = (name or "").strip().lower()
    if not raw:
        return ""
    return _VECTOR_BACKEND_ALIASES.get(raw, raw)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PICA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    sqlite_path: Path = Field(default=Path("data/pica.db"))
    work_dir: Path = Field(default=Path("data/work"))
    host: str = "127.0.0.1"
    port: int = 8000
    cors_origins: str = (
        "http://127.0.0.1:5173,http://localhost:5173,"
        "http://127.0.0.1:5174,http://localhost:5174"
    )
    auth_enabled: bool = False
    jwt_secret: str | None = None
    sample_interval_seconds: float = 5.0
    max_upload_files: int = 20
    worker_enabled: bool = True
    worker_poll_seconds: float = 0.4
    lease_seconds: int = 30
    ffmpeg_path: str | None = None

    # 统一存储驱动：默认 local（纯本地磁盘，免 MinIO）；可切换 s3（MinIO / AWS S3 / R2 / OSS）
    storage_backend: str = "local"
    storage_local_dir: Path = Field(default=Path("data/store"))
    s3_endpoint: str | None = None
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_bucket: str | None = None
    s3_region: str | None = None
    auto_init_platform_storage: bool = False

    # 统一向量库驱动：默认 milvus_lite（兼容旧值 lite），可切换 milvus_rest（兼容旧值 rest）
    vector_backend: str = ""
    vector_uri: str | None = None
    vector_token: str | None = None
    milvus_backend: str = ""
    milvus_lite_path: Path = Field(default=Path("data/milvus_lite.db"))
    milvus_uri: str | None = None
    milvus_token: str | None = None
    milvus_user: str | None = None
    milvus_password: str | None = None
    milvus_db: str = "_default"
    vector_profile: str = "default"

    # 精简模型预设入口（自动补齐家族、维度、预处理版本与前缀契约）；所有旧字段仍兼容
    encoder_preset: str = ""
    encoder_url: str = ""
    # remote_http 与 local_onnx 互斥，禁止混入同一向量空间。
    encoder_backend: str = ""
    clip_http_base_url: str = ""
    clip_http_timeout_seconds: float = 30.0
    model_id: str | None = None
    model_version: str | None = None
    model_dim: int | None = None
    model_path: str | None = None
    # 仅支持明确声明的 chinese_clip 官方分路 ONNX；留空表示未配置编码器。
    model_family: str = ""
    model_architecture: str = ""
    image_onnx_path: str = ""
    text_onnx_path: str = ""
    tokenizer_vocab_path: str = ""
    image_input_name: str = "image"
    image_output_name: str = "unnorm_image_features"
    text_input_name: str = "text"
    text_output_name: str = "unnorm_text_features"
    text_context_length: int = 52
    subtitle_model_path: str | None = None
    subtitle_share_text_encoder: bool = True
    # EmbeddingGemma 2 等可选模型：契约与前缀职责默认未核实，不得据此自动探测服务。
    encoder_contract_status: str = ""
    task_prefix_applied_by: str = ""
    preprocess_version: str = ""
    embed_http_health_path: str = "/health"
    embed_http_text_path: str = "/api/v1/embed/text"
    embed_http_texts_path: str = "/api/v1/embed/texts"
    embed_http_image_path: str = "/api/v1/embed/image"

    # 人脸识别与人物聚类（默认开启，可设 false 关闭；v1.1 已异步低优先级队列化，不阻塞主导入）
    face_enabled: bool = True
    face_backend: str = "local_insightface"
    face_model: str = "buffalo_sc"
    face_http_base_url: str = ""
    face_http_timeout_seconds: float = 30.0
    face_det_threshold: float = 0.55
    face_cluster_threshold: float = 0.40
    face_min_size_px: int = 24
    face_flip_tta: bool = True
    face_cache_dir: Path = Field(default=Path("data/models/insightface"))

    @model_validator(mode="after")
    def _apply_simplified_aliases_and_presets(self) -> "Settings":
        # 1. 编码器地址简化别名
        if (self.encoder_url or "").strip() and not (self.clip_http_base_url or "").strip():
            self.clip_http_base_url = self.encoder_url.strip()

        # 2. 编码器预设展开（用户显式传入的字段始终优先）
        canonical_preset, preset_values = resolve_encoder_preset(self.encoder_preset)
        if canonical_preset and preset_values is not None:
            self.encoder_preset = canonical_preset
            for field_name, default_val in preset_values.items():
                if field_name not in self.model_fields_set:
                    setattr(self, field_name, default_val)

        # 3. 向量库简化别名同步
        if (self.vector_backend or "").strip() and not (self.milvus_backend or "").strip():
            self.milvus_backend = self.vector_backend.strip()
        if (self.vector_uri or "").strip() and not (self.milvus_uri or "").strip():
            self.milvus_uri = self.vector_uri.strip()
        if (self.vector_token or "").strip() and not (self.milvus_token or "").strip():
            self.milvus_token = self.vector_token.strip()

        # 4. 存储驱动规范化
        self.storage_backend = (self.storage_backend or "s3").strip().lower() or "s3"
        return self

    def resolved_vector_backend(self) -> str:
        raw = (self.vector_backend or self.milvus_backend or "").strip()
        return normalize_vector_backend(raw)

    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @classmethod
    def settings_customise_sources(cls, settings_cls, init_settings, env_settings, dotenv_settings, file_secret_settings):
        cinevec_env = EnvSettingsSource(settings_cls, env_prefix="CINEVEC_")
        # 单元测试必须与现场 .env 隔离，避免误连真实 MinIO/Milvus/编码器。
        skip_dotenv = (
            os.environ.get("PICA_LOAD_DOTENV", "1").lower() in {"0", "false", "no"}
            or os.environ.get("CINEVEC_LOAD_DOTENV", "1").lower() in {"0", "false", "no"}
        )
        if skip_dotenv:
            return init_settings, cinevec_env, env_settings, file_secret_settings
        cinevec_dotenv = DotEnvSettingsSource(
            settings_cls,
            env_file=".env",
            env_file_encoding="utf-8",
            env_prefix="CINEVEC_",
        )
        return init_settings, cinevec_env, env_settings, cinevec_dotenv, dotenv_settings, file_secret_settings
