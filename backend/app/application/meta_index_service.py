from __future__ import annotations

import re
from typing import Any

from app.domain.lifecycle import VectorLocator

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[。！？!?.\n])\s*")


def _chunk_long_description(description: str, *, chunk_size: int = 250, overlap: int = 50, max_chunks: int = 3) -> list[str]:
    """Split a >400-char description into 1..max_chunks overlapping semantic chunks."""
    text = (description or "").strip()
    if len(text) <= 400:
        return []
    parts = [p.strip() for p in _SENTENCE_SPLIT_RE.split(text) if p.strip()]
    if not parts:
        parts = [text]

    chunks: list[str] = []
    buf = ""
    for part in parts:
        if len(buf) + len(part) <= chunk_size or not buf:
            buf = (buf + " " + part).strip() if buf else part
            continue
        chunks.append(buf)
        if len(chunks) >= max_chunks:
            break
        tail = buf[-overlap:].strip() if overlap > 0 and len(buf) > overlap else ""
        buf = (tail + " " + part).strip() if tail else part
    if buf and len(chunks) < max_chunks:
        chunks.append(buf)

    # Fallback hard window if a single sentence had no punctuation
    if not chunks:
        step = max(chunk_size - overlap, 100)
        for start in range(0, len(text), step):
            seg = text[start : start + chunk_size].strip()
            if seg:
                chunks.append(seg)
            if len(chunks) >= max_chunks:
                break
    return chunks[:max_chunks]


def build_meta_chunks(
    asset: Any,
    *,
    tags: list[str] | None = None,
    people_names: list[str] | None = None,
) -> list[str]:
    """Build 1..4 structured text chunks from series + display_name + tags + people + attributes + description."""
    series = str(getattr(asset, "series", None) or "").strip()
    display_name = str(getattr(asset, "display_name", None) or "").strip()
    description = str(getattr(asset, "description", None) or "").strip()
    raw_attrs = getattr(asset, "attributes", None)
    attrs = raw_attrs if isinstance(raw_attrs, dict) else {}
    clean_tags = [str(t).strip() for t in (tags or []) if str(t or "").strip()]
    clean_people = [str(p).strip() for p in (people_names or []) if str(p or "").strip()]

    has_semantic_meta = bool(series or description or attrs or clean_tags or clean_people)
    if not has_semantic_meta:
        return []

    header_parts: list[str] = []
    if series:
        header_parts.append(f"系列: {series}")
    if display_name:
        header_parts.append(f"片名: {display_name}")
    if clean_tags:
        header_parts.append("标签: " + ", ".join(clean_tags[:20]))
    if clean_people:
        header_parts.append("人物: " + ", ".join(clean_people[:20]))
    if attrs:
        kv_pairs = [
            f"{str(k).strip()}={str(v).strip()}"
            for k, v in attrs.items()
            if str(k or "").strip() and str(v or "").strip()
        ]
        if kv_pairs:
            header_parts.append("属性: " + ", ".join(kv_pairs[:20]))

    header = " | ".join(header_parts)
    desc_head = description[:400].strip() if description else ""
    if header and desc_head:
        chunk0 = f"{header}\n简介: {desc_head}"
    elif desc_head:
        chunk0 = desc_head
    else:
        chunk0 = header

    chunks = [chunk0]
    if len(description) > 400:
        for seg in _chunk_long_description(description, chunk_size=250, overlap=50, max_chunks=3):
            if seg and seg != desc_head:
                chunks.append(seg)
    return chunks[:4]


def extract_display_excerpt(chunk_text: str | None, fallback_description: str | None = None, max_len: int = 160) -> str | None:
    """Format a clean human-readable plot excerpt from a matched chunk."""
    raw = (chunk_text or "").strip()
    if raw:
        if "\n简介: " in raw:
            raw = raw.split("\n简介: ", 1)[1].strip()
        elif raw.startswith("简介: "):
            raw = raw[len("简介: ") :].strip()
    if not raw:
        raw = (fallback_description or "").strip()
    if not raw:
        return None
    if len(raw) > max_len:
        return raw[: max_len - 1].rstrip() + "…"
    return raw


class MetaIndexService:
    """Zero-extra-model semantic indexer for asset plot/description/series/attributes.

    Reuses the primary encoder (EmbeddingGemma 2) and writes into a dedicated
    Milvus `modality="meta"` collection without touching `frames` or `asset.version`.
    """

    MODALITY = "meta"

    def __init__(
        self,
        metadata: Any,
        encoder: Any,
        index: Any,
        *,
        current_space: Any = None,
    ) -> None:
        self._metadata = metadata
        self._encoder = encoder
        self._index = index
        self._current_space = current_space

    def _people_names_for_asset(self, asset_id: str) -> list[str]:
        getter = getattr(self._metadata, "list_people_for_asset", None)
        if not callable(getter):
            return []
        try:
            rows = getter(asset_id) or []
            names: list[str] = []
            for row in rows:
                name = str((row.get("name") if isinstance(row, dict) else getattr(row, "name", "")) or "").strip()
                if name and name not in names:
                    names.append(name)
            return names
        except Exception:
            return []

    def _tags_for_asset(self, asset_id: str) -> list[str]:
        lister = getattr(self._metadata, "list_tags", None)
        if not callable(lister):
            return []
        try:
            return list(lister(asset_id) or [])
        except Exception:
            return []

    def _encode_documents(self, chunks: list[str], title: str | None = None) -> list[list[float]]:
        encode_many = getattr(self._encoder, "encode_texts_for_task", None)
        if callable(encode_many):
            try:
                return list(encode_many(chunks, role="document"))
            except TypeError:
                pass
        encode_one_task = getattr(self._encoder, "encode_text_for_task", None)
        if callable(encode_one_task):
            out: list[list[float]] = []
            for c in chunks:
                try:
                    out.append(list(encode_one_task(c, role="document", title=title)))
                except TypeError:
                    out.append(list(encode_one_task(c, role="document")))
            return out
        return [list(self._encoder.encode_text(c)) for c in chunks]

    def _delete_existing_meta_vectors(self, asset_id: str) -> None:
        if self._index is None or not self._index.available():
            return
        name_fn = getattr(self._index, "name_for", None)
        if not callable(name_fn):
            return
        try:
            col = str(name_fn(self.MODALITY) or "")
        except Exception:
            return
        if not col:
            return
        del_by_asset = getattr(self._index, "delete_by_asset", None)
        if callable(del_by_asset):
            try:
                del_by_asset(asset_id, collections=[col])
                return
            except Exception:
                pass
        del_vecs = getattr(self._index, "delete_vectors", None)
        if callable(del_vecs):
            try:
                refs = [
                    VectorLocator(collection=col, remote_id=f"{asset_id}:meta:{i}"[:128], asset_id=asset_id)
                    for i in range(4)
                ]
                del_vecs(refs)
            except Exception:
                pass

    def reindex_asset_meta(self, asset_id: str) -> dict[str, Any]:
        """Recompute and upsert plot/meta vectors for a single asset in milliseconds.

        Never modifies `frames` or `asset.version`. Silently degrades if encoder/index unavailable.
        """
        asset = self._metadata.get_asset(asset_id)
        if asset is None:
            return {"asset_id": asset_id, "indexed": False, "skipped": True, "reason": "not_found", "chunks": 0}
        if getattr(asset, "excluded", False):
            if hasattr(self._metadata, "replace_asset_text_chunks"):
                self._metadata.replace_asset_text_chunks(asset_id, [])
            self._delete_existing_meta_vectors(asset_id)
            return {"asset_id": asset_id, "indexed": False, "skipped": True, "reason": "excluded", "chunks": 0}

        tags = self._tags_for_asset(asset_id)
        people_names = self._people_names_for_asset(asset_id)
        chunks = build_meta_chunks(asset, tags=tags, people_names=people_names)

        if hasattr(self._metadata, "replace_asset_text_chunks"):
            self._metadata.replace_asset_text_chunks(asset_id, chunks)

        if not chunks:
            self._delete_existing_meta_vectors(asset_id)
            return {"asset_id": asset_id, "indexed": False, "skipped": True, "reason": "empty_meta", "chunks": 0}

        if self._encoder is None or not self._encoder.available() or self._index is None or not self._index.available():
            return {"asset_id": asset_id, "indexed": False, "skipped": True, "reason": "unavailable", "chunks": len(chunks)}

        series = str(getattr(asset, "series", None) or "").strip()
        display_name = str(getattr(asset, "display_name", None) or "").strip()
        title = f"{series} - {display_name}".strip(" -") or None

        vectors = self._encode_documents(chunks, title=title)
        if len(vectors) != len(chunks):
            return {"asset_id": asset_id, "indexed": False, "skipped": True, "reason": "encode_mismatch", "chunks": 0}

        self._delete_existing_meta_vectors(asset_id)
        version = int(getattr(asset, "version", 1) or 1)
        records = []
        for idx, (chunk_text, vec) in enumerate(zip(chunks, vectors)):
            records.append(
                {
                    "id": f"{asset_id}:meta:{idx}"[:128],
                    "vector": vec,
                    "asset_id": asset_id,
                    "version": version,
                    "unit_index": idx,
                    "time_seconds": 0.0,
                    "preview_key": chunk_text[:200],
                }
            )
        written = self._index.upsert_records(self.MODALITY, records)
        return {"asset_id": asset_id, "indexed": True, "skipped": False, "chunks": int(written)}

    def backfill_all(self) -> dict[str, Any]:
        """Backfill plot/meta vectors for all non-excluded assets with metadata."""
        try:
            assets = self._metadata.list_assets(excluded=False, include_private=True, limit=100000)
        except TypeError:
            assets = [a for a in self._metadata.list_assets() if not getattr(a, "excluded", False)]
        indexed = 0
        skipped = 0
        errors = 0
        for asset in assets:
            try:
                res = self.reindex_asset_meta(asset.id)
                if res.get("indexed"):
                    indexed += 1
                else:
                    skipped += 1
            except Exception:
                errors += 1
        return {"indexed": indexed, "skipped": skipped, "errors": errors, "total": len(assets)}
