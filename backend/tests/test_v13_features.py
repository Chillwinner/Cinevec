from __future__ import annotations

from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient

from app.infra.config import Settings
from app.infra.file_store import LocalFileStore
from app.main import create_app
from tests.conftest import FakeReader
from tests.fakes import MemoryEncoder, MemoryVectorIndex


def _make_app(tmp_path: Path, encoder=None, index=None):
    settings = Settings(_env_file=None, sqlite_path=tmp_path / "db.sqlite", worker_enabled=False)
    return create_app(
        settings,
        sqlite_path=tmp_path / "db.sqlite",
        source_reader=FakeReader("ok"),
        worker_enabled=False,
        file_store=LocalFileStore(tmp_path / "store", label="pytest"),
        work_root=tmp_path / "work",
        encoder=encoder,
        subtitle_encoder=encoder,
        index=index,
    )


def _source(client: TestClient) -> str:
    return client.post(
        "/api/sources",
        json={
            "name": "platform",
            "endpoint": "http://x",
            "bucket": "b",
            "role": "storage",
            "is_platform_storage": True,
            "access_key": "k",
            "secret_key": "s",
        },
    ).json()["id"]


def test_bookmarks_favorites_shuffle_and_low_power(tmp_path: Path):
    with TestClient(_make_app(tmp_path)) as client:
        sid = _source(client)
        imported = client.post(
            "/api/imports",
            json={
                "source_id": sid,
                "items": [
                    {"object_key": "a.mp4", "vectorize": False},
                    {"object_key": "b.mp4", "vectorize": False},
                ],
            },
        ).json()
        a_id, b_id = imported["assets"][0]["id"], imported["assets"][1]["id"]

        # Favorite patch & filter
        patched = client.patch(f"/api/assets/{a_id}", json={"is_favorite": True})
        assert patched.status_code == 200
        assert patched.json()["is_favorite"] is True
        favs = client.get("/api/assets?favorite_only=true").json()
        assert [it["id"] for it in favs["items"]] == [a_id]

        # Shuffle sort=random
        shuf = client.get("/api/assets?sort=random&limit=10").json()
        assert {it["id"] for it in shuf["items"]} == {a_id, b_id}

        # Bookmarks CRUD
        bm = client.post(
            f"/api/assets/{a_id}/bookmarks",
            json={"start_seconds": 12.5, "end_seconds": 25.0, "label": "Highlight"},
        )
        assert bm.status_code == 201
        bm_id = bm.json()["id"]
        listed = client.get(f"/api/assets/{a_id}/bookmarks").json()["items"]
        assert len(listed) == 1 and listed[0]["label"] == "Highlight"
        assert client.delete(f"/api/bookmarks/{bm_id}").status_code == 200
        assert client.get(f"/api/assets/{a_id}/bookmarks").json()["items"] == []

        # Low-power mode toggle
        assert client.get("/api/jobs/low-power").json()["enabled"] is False
        assert client.put("/api/jobs/low-power", json={"enabled": True}).json()["enabled"] is True
        assert client.get("/api/jobs/low-power").json()["enabled"] is True

        # Media resolver fallback & duplicates endpoint
        res = client.post(f"/api/assets/{a_id}/resolve-play", json={"start_seconds": 10.0})
        assert res.status_code == 200 and res.json()["mode"] == "external_url"
        dups = client.get("/api/duplicates")
        assert dups.status_code == 200 and "groups" in dups.json()


def test_person_or_and_exclude_hybrid_search(tmp_path: Path):
    encoder = MemoryEncoder(dim=8, text_map={"stage": [1, 0, 0, 0, 0, 0, 0, 0]})
    index = MemoryVectorIndex(dim=8)
    with TestClient(_make_app(tmp_path, encoder=encoder, index=index)) as client:
        sid = _source(client)
        imp = client.post(
            "/api/imports",
            json={
                "source_id": sid,
                "items": [
                    {"object_key": "only_a.jpg", "vectorize": False},
                    {"object_key": "both_ab.jpg", "vectorize": False},
                    {"object_key": "only_b.jpg", "vectorize": False},
                ],
            },
        ).json()["assets"]
        id_a, id_ab, id_b = [x["id"] for x in imp]
        meta = client.app.state.container.imports._metadata
        for aid in (id_a, id_ab, id_b):
            meta.update_asset(aid, ready_version=1, version=1, index_state="ready", lifecycle="active")
            index.upsert_records(
                "frame",
                [
                    {
                        "id": f"{aid}:1:frame:0",
                        "vector": [1, 0, 0, 0, 0, 0, 0, 0],
                        "asset_id": aid,
                        "version": 1,
                        "unit_index": 0,
                        "time_seconds": 0.0,
                        "preview_key": "",
                    }
                ],
            )
        p_a = client.post("/api/people", data={"name": "Alice"}).json()["id"]
        p_b = client.post("/api/people", data={"name": "Bob"}).json()["id"]
        client.post(f"/api/assets/{id_a}/people", json={"people": [{"person_id": p_a}]})
        client.post(f"/api/assets/{id_ab}/people", json={"people": [{"person_id": p_a}, {"person_id": p_b}]})
        client.post(f"/api/assets/{id_b}/people", json={"people": [{"person_id": p_b}]})

        # OR (union) -> all 3
        or_res = client.post("/api/search/text", json={"query": "stage", "person_ids": [p_a, p_b], "person_mode": "or"}).json()
        assert {x["asset_id"] for x in or_res["items"]} == {id_a, id_ab, id_b}

        # AND (intersection) -> only both_ab
        and_res = client.post("/api/search/text", json={"query": "stage", "person_ids": [p_a, p_b], "person_mode": "and"}).json()
        assert [x["asset_id"] for x in and_res["items"]] == [id_ab]

        # Exclude Bob -> only_a
        excl_res = client.post(
            "/api/search/text",
            json={"query": "stage", "person_ids": [p_a], "exclude_person_ids": [p_b]},
        ).json()
        assert [x["asset_id"] for x in excl_res["items"]] == [id_a]


def test_protected_space_pin_and_auto_auth_key(tmp_path: Path):
    with TestClient(_make_app(tmp_path)) as client:
        sid = _source(client)
        a_id = client.post(
            "/api/imports",
            json={"source_id": sid, "items": [{"object_key": "secret.mp4", "vectorize": False}]},
        ).json()["assets"][0]["id"]

        # Set PIN -> unlocked
        set_res = client.post("/api/privacy/pin", json={"pin": "2468"})
        assert set_res.status_code == 200
        tok = set_res.json()["unlock_token"]
        headers = {"X-CineVec-Unlock": tok}

        # Mark private
        client.patch(f"/api/assets/{a_id}", json={"is_private": True}, headers=headers)

        # Without unlock header -> hidden
        assert client.get("/api/assets").json()["total"] == 0
        # With unlock header -> visible
        assert client.get("/api/assets", headers=headers).json()["total"] == 1

        # Lock invalidates token
        client.post("/api/privacy/lock", headers=headers)
        assert client.get("/api/assets", headers=headers).json()["total"] == 0

        # Auto-generated JWT signing key on auth/enable
        en = client.post(
            "/api/auth/enable",
            json={"username": "admin", "password": "password123", "password_confirm": "password123", "signing_key_mode": "auto"},
        )
        assert en.status_code == 200, en.text
        assert en.json()["token"]
