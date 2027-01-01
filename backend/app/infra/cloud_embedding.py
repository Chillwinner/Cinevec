"""Cloud multimodal embedding adapter supporting top-ranked T0/T1 providers (Global first, CN below):
- Google Gemini (`gemini-embedding-2`) — T0 flagship native multimodal
- Voyage AI (`voyage-multimodal-3.5`) — T0 cross-modal retrieval leader
- OpenRouter (`cohere/embed-v4` & multimodal models)
- Jina AI (`jina-clip-v2`) — 89 languages, generous free tier
- Custom OpenAI-compatible / HuggingFace endpoint
- Aliyun DashScope (`qwen3-vl-embedding` / `tongyi-embedding-vision-plus`) — CN T0 flagship
- Volcengine Ark / Doubao (`doubao-embedding-vision-251215`) — CN direct

Zero local model download, zero local model RAM.
"""

from __future__ import annotations

import base64
import io
import json
import urllib.error
import urllib.request
from typing import Any

import numpy as np
from PIL import Image

from app.domain.errors import DependencyError, NotConfiguredError
from app.infra.redact import redact

CLOUD_PROVIDER_PRESETS: dict[str, dict[str, Any]] = {
    "gemini": {
        "label": "Google Gemini (gemini-embedding-2)",
        "endpoint": "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent",
        "model": "gemini-embedding-2",
        "dim": 768,
    },
    "voyage": {
        "label": "Voyage AI (voyage-multimodal-3.5)",
        "endpoint": "https://api.voyageai.com/v1/multimodalembeddings",
        "model": "voyage-multimodal-3.5",
        "dim": 1024,
    },
    "openrouter": {
        "label": "OpenRouter (cohere/embed-v4)",
        "endpoint": "https://openrouter.ai/api/v1/embeddings",
        "model": "cohere/embed-v4",
        "dim": 1536,
    },
    "jina": {
        "label": "Jina AI (jina-clip-v2)",
        "endpoint": "https://api.jina.ai/v1/embeddings",
        "model": "jina-clip-v2",
        "dim": 1024,
    },
    "openai_compat": {
        "label": "Custom OpenAI-Compatible / HuggingFace",
        "endpoint": "",
        "model": "",
        "dim": 1024,
    },
    "dashscope": {
        "label": "阿里云百炼 DashScope (qwen3-vl-embedding)",
        "endpoint": "https://dashscope.aliyuncs.com/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding",
        "model": "qwen3-vl-embedding",
        "dim": 1024,
    },
    "volcengine": {
        "label": "火山方舟 · 豆包视觉向量",
        "endpoint": "https://ark.cn-beijing.volces.com/api/v3/embeddings/multimodal",
        "model": "doubao-embedding-vision-251215",
        "dim": 2048,
    },
}

DASHSCOPE_DEFAULT_ENDPOINT = CLOUD_PROVIDER_PRESETS["dashscope"]["endpoint"]
DASHSCOPE_DEFAULT_MODEL = CLOUD_PROVIDER_PRESETS["dashscope"]["model"]


def _l2_normalize(vec: list[float], expected_dim: int | None = None) -> list[float]:
    arr = np.asarray(vec, dtype=np.float64).reshape(-1)
    if arr.size == 0:
        raise DependencyError("云端向量服务返回了空向量。")
    if expected_dim and arr.size != int(expected_dim):
        raise DependencyError(f"云端返回向量维度 {arr.size} 与配置维度 {expected_dim} 不一致。")
    norm = float(np.linalg.norm(arr))
    if norm <= 1e-12:
        raise DependencyError("云端向量服务返回了零向量。")
    return (arr / norm).astype(float).tolist()


def _image_to_jpeg_b64(image_bytes: bytes, max_edge: int = 512) -> str:
    """Downscale large frames to compact JPEG base64 for fast, economical cloud upload."""
    with Image.open(io.BytesIO(image_bytes)) as src:
        img = src.convert("RGB")
    try:
        if max(img.width, img.height) > max_edge:
            img.thumbnail((max_edge, max_edge), Image.Resampling.BICUBIC)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=82, optimize=True)
        return base64.b64encode(buf.getvalue()).decode("ascii")
    finally:
        img.close()


class CloudMultimodalVisualEncoder:
    """Multimodal (image + text) encoder backed by Gemini, Voyage, OpenRouter, Jina, DashScope, Volcengine, or OpenAI-compat API."""

    def __init__(
        self,
        *,
        provider: str,
        api_key: str,
        endpoint: str = "",
        model: str = "",
        dim: int = 1024,
        timeout: float = 30.0,
    ) -> None:
        raw_p = (provider or "gemini").strip().lower()
        self.provider = raw_p if raw_p in CLOUD_PROVIDER_PRESETS else "openai_compat"
        preset = CLOUD_PROVIDER_PRESETS[self.provider]
        self._api_key = (api_key or "").strip()
        self.model_id = (model or preset["model"]).strip()
        if self.provider == "gemini" and not endpoint:
            self.endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model_id}:embedContent"
        else:
            self.endpoint = (endpoint or preset["endpoint"]).strip()
        self.model_version = f"cloud_{self.provider}"
        self.expected_dim = int(dim or preset["dim"] or 1024)
        self.timeout = max(float(timeout or 30.0), 5.0)
        self._last_error: str | None = None

    def available(self) -> bool:
        return bool(self._api_key and self.endpoint and self.model_id and self.expected_dim > 0)

    def status_message(self) -> str:
        if not self.available():
            return "云端多模态向量 API 尚未配置完整（缺少 API Key、接口地址或模型名）。"
        label = CLOUD_PROVIDER_PRESETS.get(self.provider, {}).get("label", self.provider)
        if self._last_error:
            return f"{label}（{self.model_id}）最近一次调用出错：{self._last_error}"
        return f"已启用 {label}（{self.model_id} · {self.expected_dim} 维），0 本地模型内存占用。"

    def public_status(self) -> dict[str, Any]:
        return {
            "status": "ok" if self.available() else "unconfigured",
            "backend": "cloud_api",
            "provider": self.provider,
            "model_family": f"cloud_{self.provider}",
            "model_id": self.model_id,
            "model_version": self.model_version,
            "embed_dim": self.expected_dim,
            "message": self.status_message(),
        }

    def _build_text_payload(self, text: str) -> dict[str, Any]:
        clean = (text or "").strip()[:512]
        if not clean:
            raise DependencyError("输入文本为空，无法编码。")
        if self.provider == "gemini":
            payload: dict[str, Any] = {
                "content": {"parts": [{"text": clean}]},
                "taskType": "RETRIEVAL_QUERY",
            }
            if self.expected_dim:
                payload["outputDimensionality"] = self.expected_dim
            return payload
        if self.provider == "voyage":
            return {"model": self.model_id, "input_type": "query", "inputs": [{"content": [{"type": "text", "text": clean}]}]}
        if self.provider == "openrouter":
            return {"model": self.model_id, "input": clean}
        if self.provider == "jina":
            return {"model": self.model_id, "input": [{"text": clean}]}
        if self.provider == "dashscope":
            return {"model": self.model_id, "input": {"contents": [{"text": clean}]}}
        if self.provider == "volcengine":
            return {"model": self.model_id, "input": [{"type": "text", "text": clean}]}
        return {"model": self.model_id, "input": [clean]}

    def _build_image_payload(self, jpeg_b64: str) -> dict[str, Any]:
        data_uri = f"data:image/jpeg;base64,{jpeg_b64}"
        if self.provider == "gemini":
            payload: dict[str, Any] = {
                "content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": jpeg_b64}}]},
                "taskType": "RETRIEVAL_DOCUMENT",
            }
            if self.expected_dim:
                payload["outputDimensionality"] = self.expected_dim
            return payload
        if self.provider == "voyage":
            return {"model": self.model_id, "input_type": "document", "inputs": [{"content": [{"type": "image_base64", "image_base64": data_uri}]}]}
        if self.provider == "openrouter":
            return {"model": self.model_id, "input": [{"type": "image_url", "image_url": {"url": data_uri}}]}
        if self.provider == "jina":
            return {"model": self.model_id, "input": [{"image": data_uri}]}
        if self.provider == "dashscope":
            return {"model": self.model_id, "input": {"contents": [{"image": data_uri}]}}
        if self.provider == "volcengine":
            return {"model": self.model_id, "input": [{"type": "image_url", "image_url": {"url": data_uri}}]}
        return {"model": self.model_id, "input": [{"image": data_uri}]}

    def _post_json(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.available():
            raise NotConfiguredError("云端多模态向量 API 尚未配置完整。")
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "User-Agent": "CineVec-CloudEmbed/1.9",
        }
        if self.provider == "gemini":
            headers["x-goog-api-key"] = self._api_key
        else:
            headers["Authorization"] = f"Bearer {self._api_key}"
        if self.provider == "openrouter":
            headers["HTTP-Referer"] = "https://github.com/Chillwinner/Cinevec"
            headers["X-Title"] = "CineVec"
        req = urllib.request.Request(self.endpoint, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
            self._last_error = None
            return json.loads(raw)
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:300]
            except Exception:
                pass
            msg = redact(f"HTTP {exc.code}: {err_body or exc.reason}")
            self._last_error = msg
            raise DependencyError(f"云端向量 API 调用失败（{msg}）") from exc
        except Exception as exc:
            msg = redact(str(exc))
            self._last_error = msg
            raise DependencyError(f"云端向量 API 连接失败：{msg}") from exc

    def _extract_embedding(self, data: dict[str, Any]) -> list[float]:
        # 1. Google Gemini: {"embedding": {"values": [...]}}
        emb_obj = data.get("embedding")
        if isinstance(emb_obj, dict) and isinstance(emb_obj.get("values"), list) and emb_obj["values"]:
            return list(emb_obj["values"])
        # 2. DashScope: {"output": {"embeddings": [{"embedding": [...]}]}}
        embs = (data.get("output") or {}).get("embeddings") if isinstance(data.get("output"), dict) else None
        if isinstance(embs, list) and embs and isinstance(embs[0], dict) and embs[0].get("embedding"):
            return list(embs[0]["embedding"])
        # 3. OpenAI / Jina / OpenRouter / Voyage / Volcengine list: {"data": [{"embedding": [...]}]}
        rows = data.get("data")
        if isinstance(rows, list) and rows and isinstance(rows[0], dict) and rows[0].get("embedding"):
            return list(rows[0]["embedding"])
        # 4. Volcengine single-object variant: {"data": {"embedding": [...]}}
        if isinstance(rows, dict) and rows.get("embedding"):
            return list(rows["embedding"])
        # 5. Raw HuggingFace / flat array
        if isinstance(data, list) and data and isinstance(data[0], (int, float)):
            return list(data)
        err = data.get("error") or data.get("message") or "未找到 embedding 字段"
        raise DependencyError(f"云端向量 API 返回异常：{err}")

    def encode_text(self, text: str) -> list[float]:
        data = self._post_json(self._build_text_payload(text))
        return _l2_normalize(self._extract_embedding(data), self.expected_dim)

    def encode_image(self, image_bytes: bytes) -> list[float]:
        jpeg_b64 = _image_to_jpeg_b64(image_bytes)
        data = self._post_json(self._build_image_payload(jpeg_b64))
        return _l2_normalize(self._extract_embedding(data), self.expected_dim)

    def probe_actual_dim(self) -> int:
        """Send a tiny test text embedding to verify API key & return actual vector dimension."""
        data = self._post_json(self._build_text_payload("cinevec ping"))
        vec = self._extract_embedding(data)
        if not vec:
            raise DependencyError("云端向量 API 返回了空向量。")
        self.expected_dim = len(vec)
        return len(vec)


class CloudMultimodalSubtitleEncoder:
    """Shares the same cloud multimodal embedding space for plot/subtitle text."""

    def __init__(self, visual: CloudMultimodalVisualEncoder) -> None:
        self._visual = visual

    def available(self) -> bool:
        return self._visual.available()

    def status_message(self) -> str:
        return self._visual.status_message()

    def public_status(self) -> dict[str, Any]:
        return self._visual.public_status()

    def encode_text(self, text: str) -> list[float]:
        return self._visual.encode_text(text)
