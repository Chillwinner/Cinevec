"""Cloud multimodal embedding adapter (Aliyun DashScope / OpenAI-compatible).

Zero local model download, zero local model RAM — ideal for Windows Portable Desktop
and low-memory soft-routers / NAS devices.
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

DASHSCOPE_DEFAULT_ENDPOINT = (
    "https://dashscope.aliyuncs.com/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding"
)
DASHSCOPE_DEFAULT_MODEL = "multimodal-embedding-v1"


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


def _image_to_data_uri(image_bytes: bytes, max_edge: int = 512) -> str:
    """Downscale large frames to compact JPEG data URI for fast, economical cloud upload."""
    with Image.open(io.BytesIO(image_bytes)) as src:
        img = src.convert("RGB")
    try:
        if max(img.width, img.height) > max_edge:
            img.thumbnail((max_edge, max_edge), Image.Resampling.BICUBIC)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=82, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/jpeg;base64,{b64}"
    finally:
        img.close()


class CloudMultimodalVisualEncoder:
    """Multimodal (image + text) encoder backed by Aliyun DashScope or OpenAI-compatible API."""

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
        self.provider = (provider or "dashscope").strip().lower()
        self._api_key = (api_key or "").strip()
        if self.provider == "dashscope":
            self.endpoint = (endpoint or DASHSCOPE_DEFAULT_ENDPOINT).strip()
            self.model_id = (model or DASHSCOPE_DEFAULT_MODEL).strip()
        else:
            self.endpoint = (endpoint or "").strip()
            self.model_id = (model or "").strip()
        self.model_version = f"cloud_{self.provider}"
        self.expected_dim = int(dim or 1024)
        self.timeout = max(float(timeout or 30.0), 5.0)
        self._last_error: str | None = None

    def available(self) -> bool:
        return bool(self._api_key and self.endpoint and self.model_id and self.expected_dim > 0)

    def status_message(self) -> str:
        if not self.available():
            return "云端多模态向量 API 尚未配置完整（缺少 API Key、接口地址或模型名）。"
        if self._last_error:
            return f"云端向量 API（{self.provider} / {self.model_id}）最近一次调用出错：{self._last_error}"
        label = "阿里云百炼 DashScope" if self.provider == "dashscope" else "云端多模态 API"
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

    def _post_json(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.available():
            raise NotConfiguredError("云端多模态向量 API 尚未配置完整。")
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            self.endpoint,
            data=body,
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
                "User-Agent": "CineVec-CloudEmbed/1.9",
            },
            method="POST",
        )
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
        if self.provider == "dashscope":
            embs = ((data.get("output") or {}).get("embeddings") or [])
            if embs and isinstance(embs[0], dict) and embs[0].get("embedding"):
                return list(embs[0]["embedding"])
            code = data.get("code") or ""
            msg = data.get("message") or "响应缺少 output.embeddings"
            raise DependencyError(f"阿里云百炼返回异常：{code} {msg}".strip())
        # OpenAI-compatible format: {"data": [{"embedding": [...]}]}
        rows = data.get("data") or []
        if rows and isinstance(rows[0], dict) and rows[0].get("embedding"):
            return list(rows[0]["embedding"])
        # Fallback if a provider wraps output.embeddings
        embs = ((data.get("output") or {}).get("embeddings") or [])
        if embs and isinstance(embs[0], dict) and embs[0].get("embedding"):
            return list(embs[0]["embedding"])
        raise DependencyError("云端向量 API 响应格式不支持（未找到 embedding 字段）。")

    def encode_text(self, text: str) -> list[float]:
        clean = (text or "").strip()
        if not clean:
            raise DependencyError("输入文本为空，无法编码。")
        if self.provider == "dashscope":
            payload = {
                "model": self.model_id,
                "input": {"contents": [{"text": clean[:512]}]},
            }
        else:
            payload = {
                "model": self.model_id,
                "input": [clean[:512]],
            }
        data = self._post_json(payload)
        return _l2_normalize(self._extract_embedding(data), self.expected_dim)

    def encode_image(self, image_bytes: bytes) -> list[float]:
        data_uri = _image_to_data_uri(image_bytes)
        if self.provider == "dashscope":
            payload = {
                "model": self.model_id,
                "input": {"contents": [{"image": data_uri}]},
            }
        else:
            payload = {
                "model": self.model_id,
                "input": [{"image": data_uri}],
            }
        data = self._post_json(payload)
        return _l2_normalize(self._extract_embedding(data), self.expected_dim)

    def probe_actual_dim(self) -> int:
        """Send a tiny test text embedding to verify API key & return actual vector dimension."""
        if self.provider == "dashscope":
            payload = {
                "model": self.model_id,
                "input": {"contents": [{"text": "cinevec ping"}]},
            }
        else:
            payload = {
                "model": self.model_id,
                "input": ["cinevec ping"],
            }
        data = self._post_json(payload)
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
