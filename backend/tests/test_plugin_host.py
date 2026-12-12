from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def _make_plugin_zip(manifest: dict, script_body: str = "") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest))
        if script_body:
            zf.writestr("main.py", script_body)
    return buf.getvalue()


def test_plugin_host_install_dynamic_nav_action_and_uninstall(tmp_path: Path):
    app = create_app(sqlite_path=tmp_path / "pica.db", worker_enabled=False)
    client = TestClient(app)

    # Initially no dynamic nav pages
    assert client.get("/api/plugins/nav").json()["items"] == []

    manifest = {
        "id": "demo-collector",
        "name": "Demo Collector",
        "version": "1.0.0",
        "description": "Neutral test plugin",
        "runtime": "python",
        "capabilities": ["ingest", "resolver"],
        "nav_entry": {"label": "Demo", "icon": "puzzle"},
        "workspace": "collector",
        "entry": "main.py",
        "config_schema": [
            {"key": "api_secret", "label": "Secret", "type": "password"},
            {"key": "default_private", "label": "Private", "type": "boolean"},
        ],
    }
    script = (
        "import json, os, sys\n"
        "act = sys.argv[1]\n"
        "payload = json.loads(sys.stdin.read() or '{}')\n"
        "if act == 'auth_status':\n"
        "    print(json.dumps({'type': 'result', 'data': {'authenticated': True, 'has_token': bool(os.environ.get('CINEVEC_API_TOKEN'))}}))\n"
        "elif act == 'resolve':\n"
        "    print(json.dumps({'type': 'result', 'data': {'play_url': 'https://example.test/stream.mp4', 'external_url': payload.get('locator')}}))\n"
    )
    zip_bytes = _make_plugin_zip(manifest, script)

    # Install via ZIP
    res = client.post(
        "/api/plugins/install/zip",
        files={"file": ("demo.zip", zip_bytes, "application/zip")},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["id"] == "demo-collector"
    assert body["enabled"] is True

    # Dynamic nav immediately shows Demo!
    nav = client.get("/api/plugins/nav").json()["items"]
    assert len(nav) == 1
    assert nav[0]["id"] == "demo-collector"
    assert nav[0]["label"] == "Demo"

    # Run sync action & verify auto-minted token was injected
    act_res = client.post("/api/plugins/installed/demo-collector/actions/auth_status", json={"payload": {}})
    assert act_res.status_code == 200, act_res.text
    assert act_res.json()["data"]["authenticated"] is True
    assert act_res.json()["data"]["has_token"] is True

    # Config password masking & default_private guard
    patched = client.patch(
        "/api/plugins/installed/demo-collector",
        json={"config": {"api_secret": "top-secret-123", "default_private": True}},
    )
    assert patched.status_code == 200
    assert patched.json()["config"]["api_secret"] == "••••••••"
    assert "default_private" not in patched.json()["config"]  # blocked when vault locked

    # Disable -> disappears from dynamic nav immediately!
    dis = client.patch("/api/plugins/installed/demo-collector", json={"enabled": False})
    assert dis.status_code == 200
    assert client.get("/api/plugins/nav").json()["items"] == []

    # Re-enable -> reappears
    client.patch("/api/plugins/installed/demo-collector", json={"enabled": True})
    assert len(client.get("/api/plugins/nav").json()["items"]) == 1

    # Uninstall -> gone completely
    un = client.delete("/api/plugins/installed/demo-collector")
    assert un.status_code == 200
    assert un.json()["deleted"] is True
    assert client.get("/api/plugins/nav").json()["items"] == []
    assert client.get("/api/plugins/installed").json()["items"] == []


def test_plugin_host_rejects_zip_slip(tmp_path: Path):
    app = create_app(sqlite_path=tmp_path / "pica.db", worker_enabled=False)
    client = TestClient(app)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps({"id": "evil", "name": "Evil", "version": "1.0.0"}))
        zf.writestr("../escape.txt", "pwned")
    res = client.post(
        "/api/plugins/install/zip",
        files={"file": ("evil.zip", buf.getvalue(), "application/zip")},
    )
    assert res.status_code == 400
