from __future__ import annotations

import json
import re
import sqlite3
import threading
from pathlib import Path
from typing import Any

import numpy as np

from app.domain.errors import DependencyError, NotConfiguredError
from app.domain.lifecycle import VectorDeleteResult, as_vector_locators, serialize_vector_refs
from app.infra.milvus_rest import collection_name
from app.infra.redact import redact

_SHARED_DB_LOCK = threading.RLock()
_SHARED_CONNS: dict[Path, tuple[sqlite3.Connection, threading.RLock]] = {}

_RE_ASSET_IN = re.compile(r'asset_id\s+in\s+\[(.*?)\]', re.IGNORECASE | re.DOTALL)
_RE_ASSET_EQ = re.compile(r'asset_id\s*==\s*(".*?"|\'.*?\')', re.IGNORECASE)


def _parse_asset_filter(filter_expr: str | None) -> set[str] | None:
    """Parse Milvus-style asset_id filter expressions into a Python set for fast masking."""
    if not filter_expr or not filter_expr.strip():
        return None
    m_in = _RE_ASSET_IN.search(filter_expr)
    if m_in:
        raw_list = f"[{m_in.group(1)}]"
        try:
            vals = json.loads(raw_list)
            if isinstance(vals, list):
                return {str(v) for v in vals}
        except Exception:
            parts = [p.strip().strip('"').strip("'") for p in m_in.group(1).split(",") if p.strip()]
            return set(parts)
    m_eq = _RE_ASSET_EQ.search(filter_expr)
    if m_eq:
        raw = m_eq.group(1).strip()
        try:
            return {str(json.loads(raw))}
        except Exception:
            return {raw.strip('"').strip("'")}
    return None


def _normalize_vec(vec: list[float], expected_dim: int) -> np.ndarray:
    arr = np.asarray(vec, dtype=np.float32)
    if arr.ndim != 1 or arr.shape[0] != expected_dim:
        raise DependencyError(f"向量维度 {arr.shape[0] if arr.ndim == 1 else arr.shape} 与配置 {expected_dim} 不一致，拒绝写入。")
    norm = float(np.linalg.norm(arr))
    if norm > 1e-12:
        arr = arr / norm
    return arr


class LocalNumpyVectorIndex:
    """Zero-daemon portable local vector index backed by SQLite + NumPy exact cosine search.

    Designed for Windows Portable Desktop & lightweight single-binary deployments where
    spawning an external Milvus daemon is undesirable.
    """

    def __init__(
        self,
        db_path: str | Path,
        *,
        profile: str = "default",
        model_id: str = "unset",
        model_version: str = "unset",
        dim: int | None = None,
        preprocess_version: str = "",
        auto_create: bool = True,
    ) -> None:
        self._db_path = Path(db_path)
        self._profile = profile
        self._model_id = model_id
        self._model_version = model_version
        self._dim = dim
        self._preprocess_version = preprocess_version
        self._auto_create = auto_create
        self._lock = threading.RLock()
        self._cache: dict[str, tuple[list[dict[str, Any]], np.ndarray]] = {}
        self._probe_error: str | None = None

    def available(self) -> bool:
        return bool(str(self._db_path).strip()) and self._dim is not None and int(self._dim) > 0

    def status_message(self) -> str:
        if self._dim is None:
            return "已启用本地轻量向量库，但未提供向量维度，不会写入。"
        if self._probe_error:
            return f"本地轻量向量库初始化失败：{self._probe_error}"
        return f"已启用便携本地向量库（SQLite + NumPy 精确余弦检索：{self._db_path}），免 Docker、免外部进程。"

    def public_status(self) -> dict[str, Any]:
        return {
            "status": "error" if self._probe_error else ("ok" if self.available() else "configured"),
            "backend": "local_numpy",
            "message": self.status_message(),
            "uri_configured": True,
            "token_configured": False,
            "db": str(self._db_path),
            "profile": self._profile,
            "model_id": self._model_id,
            "model_version": self._model_version,
            "dim": self._dim,
            "preprocess_version": self._preprocess_version,
            "auto_create": self._auto_create,
            "metric": "COSINE",
        }

    def name_for(self, modality: str) -> str:
        if not self._dim:
            raise NotConfiguredError("未配置向量维度，无法确定集合名称。")
        return collection_name(
            self._profile,
            self._model_id,
            self._model_version,
            int(self._dim),
            modality,
            preprocess_version=self._preprocess_version,
        )

    def _conn_and_lock(self) -> tuple[sqlite3.Connection, threading.RLock]:
        resolved = self._db_path.resolve()
        with _SHARED_DB_LOCK:
            pair = _SHARED_CONNS.get(resolved)
            if pair is not None:
                return pair
            self._db_path.parent.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(str(self._db_path), check_same_thread=False, timeout=30.0)
            conn.execute("PRAGMA journal_mode = WAL")
            conn.execute("PRAGMA synchronous = NORMAL")
            conn.execute("PRAGMA cache_size = -8000")
            conn.execute("PRAGMA temp_store = MEMORY")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS local_vectors (
                    collection TEXT NOT NULL,
                    id TEXT NOT NULL,
                    asset_id TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1,
                    unit_index INTEGER NOT NULL DEFAULT 0,
                    time_seconds REAL NOT NULL DEFAULT 0.0,
                    preview_key TEXT NOT NULL DEFAULT '',
                    dim INTEGER NOT NULL,
                    vec BLOB NOT NULL,
                    PRIMARY KEY (collection, id)
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_local_vectors_col_asset ON local_vectors(collection, asset_id)"
            )
            conn.commit()
            pair = (conn, threading.RLock())
            _SHARED_CONNS[resolved] = pair
            return pair

    def probe(self) -> dict[str, Any]:
        try:
            conn, lock = self._conn_and_lock()
            with lock:
                rows = conn.execute("SELECT COUNT(DISTINCT collection) FROM local_vectors").fetchone()
                count = int(rows[0]) if rows else 0
            self._probe_error = None
            return {
                "ok": True,
                "message": f"本地轻量向量库已就绪（{self._db_path}）。",
                "collection_count": count,
            }
        except Exception as exc:
            self._probe_error = redact(str(exc))
            raise DependencyError(f"无法打开本地向量库：{self._probe_error}") from exc

    def ensure_collection(self, modality: str) -> str:
        if not self._dim:
            raise NotConfiguredError("未配置向量维度，拒绝创建集合。")
        self._conn_and_lock()
        return self.name_for(modality)

    def _invalidate(self, collection: str) -> None:
        with self._lock:
            self._cache.pop(collection, None)

    def _load_collection(self, collection: str) -> tuple[list[dict[str, Any]], np.ndarray]:
        with self._lock:
            cached = self._cache.get(collection)
            if cached is not None:
                return cached
        dim = int(self._dim or 0)
        conn, lock = self._conn_and_lock()
        with lock:
            rows = conn.execute(
                """
                SELECT id, asset_id, version, unit_index, time_seconds, preview_key, vec
                FROM local_vectors
                WHERE collection = ? AND dim = ?
                """,
                (collection, dim),
            ).fetchall()
        metas: list[dict[str, Any]] = []
        if not rows:
            mat = np.empty((0, dim), dtype=np.float32)
        else:
            vecs = []
            for r in rows:
                metas.append(
                    {
                        "id": r[0],
                        "asset_id": r[1],
                        "version": int(r[2]),
                        "unit_index": int(r[3]),
                        "time_seconds": float(r[4]),
                        "preview_key": r[5] or None,
                    }
                )
                vecs.append(np.frombuffer(r[6], dtype=np.float32))
            mat = np.vstack(vecs).astype(np.float32, copy=False)
        with self._lock:
            self._cache[collection] = (metas, mat)
        return metas, mat

    def upsert_records(self, modality: str, records: list[dict[str, Any]]) -> int:
        name = self.ensure_collection(modality)
        if not records:
            return 0
        dim = int(self._dim or 0)
        rows = []
        for item in records:
            normed = _normalize_vec(list(item["vector"]), dim)
            rows.append(
                (
                    name,
                    str(item["id"]),
                    str(item["asset_id"]),
                    int(item["version"]),
                    int(item["unit_index"]),
                    float(item.get("time_seconds") or 0.0),
                    str(item.get("preview_key") or ""),
                    dim,
                    normed.tobytes(),
                )
            )
        conn, lock = self._conn_and_lock()
        with lock:
            conn.executemany(
                """
                INSERT INTO local_vectors(collection, id, asset_id, version, unit_index, time_seconds, preview_key, dim, vec)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(collection, id) DO UPDATE SET
                    asset_id=excluded.asset_id,
                    version=excluded.version,
                    unit_index=excluded.unit_index,
                    time_seconds=excluded.time_seconds,
                    preview_key=excluded.preview_key,
                    dim=excluded.dim,
                    vec=excluded.vec
                """,
                rows,
            )
            conn.commit()
        self._invalidate(name)
        return len(rows)

    def search(
        self,
        modality: str,
        vector: list[float],
        *,
        limit: int,
        offset: int = 0,
        filter_expr: str | None = None,
    ) -> list[dict[str, Any]]:
        name = self.ensure_collection(modality)
        dim = int(self._dim or 0)
        q = _normalize_vec(list(vector), dim)
        metas, mat = self._load_collection(name)
        if mat.shape[0] == 0:
            return []

        allowed_assets = _parse_asset_filter(filter_expr)
        if allowed_assets is not None:
            idx_list = [i for i, m in enumerate(metas) if m["asset_id"] in allowed_assets]
            if not idx_list:
                return []
            sub_mat = mat[idx_list]
            scores = sub_mat @ q
            order = np.argsort(-scores)
            start = max(int(offset), 0)
            end = start + max(int(limit), 0)
            hits = []
            for pos in order[start:end]:
                orig_idx = idx_list[int(pos)]
                m = metas[orig_idx]
                hits.append({**m, "score": float(scores[int(pos)])})
            return hits

        scores = mat @ q
        k = max(int(limit) + max(int(offset), 0), 0)
        if k <= 0:
            return []
        if k < scores.shape[0]:
            part = np.argpartition(-scores, k - 1)[:k]
            order = part[np.argsort(-scores[part])]
        else:
            order = np.argsort(-scores)
        start = max(int(offset), 0)
        return [{**metas[int(i)], "score": float(scores[int(i)])} for i in order[start : start + int(limit)]]

    def delete_vectors(self, refs: list) -> VectorDeleteResult:
        serialized = serialize_vector_refs(refs)
        if not self.available():
            return VectorDeleteResult(False, False, True, "本地向量库未配置。", serialized)
        if not refs:
            return VectorDeleteResult(True, True, False, "没有需要删除的向量引用。", [])
        try:
            locators = as_vector_locators(refs)
        except ValueError as exc:
            return VectorDeleteResult(False, False, True, str(exc), serialized)
        try:
            by_col: dict[str, list[str]] = {}
            assets_by_col: dict[str, set[str]] = {}
            for loc in locators:
                by_col.setdefault(loc.collection, []).append(loc.remote_id)
                if getattr(loc, "asset_id", ""):
                    assets_by_col.setdefault(loc.collection, set()).add(loc.asset_id)
            conn, lock = self._conn_and_lock()
            touched: list[str] = []
            with lock:
                for col, ids in by_col.items():
                    if ids:
                        ph = ",".join("?" for _ in ids)
                        conn.execute(f"DELETE FROM local_vectors WHERE collection = ? AND id IN ({ph})", (col, *ids))
                    aids = list(assets_by_col.get(col) or [])
                    if aids:
                        ph = ",".join("?" for _ in aids)
                        conn.execute(f"DELETE FROM local_vectors WHERE collection = ? AND asset_id IN ({ph})", (col, *aids))
                    touched.append(col)
                conn.commit()
            for col in touched:
                self._invalidate(col)
            return VectorDeleteResult(
                attempted=True,
                succeeded=True,
                pending=False,
                message=f"已在本地向量库集合 {', '.join(touched)} 删除向量。",
                refs=[loc.key() for loc in locators],
            )
        except Exception as exc:
            return VectorDeleteResult(True, False, True, redact(f"本地向量库删除失败：{exc}"), serialized)

    def delete_by_asset(self, asset_id: str, collections: list[str] | None = None) -> VectorDeleteResult:
        clean_asset = (asset_id or "").strip()
        if not clean_asset:
            return VectorDeleteResult(True, True, False, "缺少资产 ID，无需删除向量。", [])
        if not self.available():
            return VectorDeleteResult(False, False, True, "本地向量库未配置。", [clean_asset])
        targets = list(dict.fromkeys(c.strip() for c in (collections or []) if c and c.strip()))
        if not targets and self._dim:
            targets = [self.name_for("frame"), self.name_for("subtitle"), self.name_for("meta")]
        if not targets:
            return VectorDeleteResult(True, True, False, "没有可清理的向量集合。", [])
        try:
            conn, lock = self._conn_and_lock()
            with lock:
                for col in targets:
                    conn.execute("DELETE FROM local_vectors WHERE collection = ? AND asset_id = ?", (col, clean_asset))
                conn.commit()
            for col in targets:
                self._invalidate(col)
            return VectorDeleteResult(
                attempted=True,
                succeeded=True,
                pending=False,
                message=f"已在本地向量库按 asset_id={clean_asset} 删除向量。",
                refs=[f"{col}::asset:{clean_asset}" for col in targets],
            )
        except Exception as exc:
            return VectorDeleteResult(True, False, True, redact(f"本地向量库按 asset_id 删除失败：{exc}"), [clean_asset])

    def fetch_representative_vectors(
        self,
        modality: str = "frame",
        asset_ids: list[str] | None = None,
        *,
        limit: int = 160,
    ) -> dict[str, list[float]]:
        if not self.available():
            return {}
        try:
            name = self.name_for(modality)
        except Exception:
            return {}
        dim = int(self._dim or 0)
        wanted = [aid.strip() for aid in (asset_ids or []) if aid and aid.strip()]
        conn, lock = self._conn_and_lock()
        out: dict[str, tuple[int, list[float]]] = {}
        with lock:
            if wanted:
                ph = ",".join("?" for _ in wanted)
                rows = conn.execute(
                    f"""
                    SELECT asset_id, unit_index, vec
                    FROM local_vectors
                    WHERE collection = ? AND dim = ? AND asset_id IN ({ph})
                    ORDER BY unit_index ASC
                    """,
                    (name, dim, *wanted),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT asset_id, unit_index, vec
                    FROM local_vectors
                    WHERE collection = ? AND dim = ?
                    ORDER BY unit_index ASC
                    LIMIT ?
                    """,
                    (name, dim, max(limit * 4, 64)),
                ).fetchall()
        for aid, uidx, blob in rows:
            aid_s = str(aid)
            if aid_s in out:
                continue
            out[aid_s] = (int(uidx), np.frombuffer(blob, dtype=np.float32).tolist())
            if not wanted and len(out) >= limit:
                break
        return {k: v[1] for k, v in out.items()}
