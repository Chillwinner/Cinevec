"""CineVec Cross-Platform Desktop Launcher (Windows / macOS / Linux).

Launch CineVec to start the embedded FastAPI backend (pure local disk + SQLite +
zero-daemon LocalNumpyVectorIndex) and open the native WebView desktop window
rendering the exact CineVec 3D Cinema UI. Closing the window gracefully stops
the backend and all plugin daemons with zero orphan processes.
"""

from __future__ import annotations

import argparse
import ctypes
import inspect
import os
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

if sys.platform == "win32":
    # Ensure NO child process (ffmpeg, plugins, third-party tools) ever flashes a black console window
    _ORIG_POPEN = subprocess.Popen
    _NO_WIN = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)

    class _SilentPopen(_ORIG_POPEN):  # type: ignore[misc,valid-type]
        def __init__(self, *args, **kwargs):
            kwargs.setdefault("creationflags", _NO_WIN)
            super().__init__(*args, **kwargs)

    subprocess.Popen = _SilentPopen  # type: ignore[misc]


def _is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def _app_dir() -> Path:
    """Directory where CineVec.exe lives (portable root for user data/)."""
    if _is_frozen():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def _bundle_dir() -> Path:
    """Directory containing bundled read-only assets (web_dist, backend code)."""
    if _is_frozen():
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            return Path(meipass).resolve()
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def _load_optional_env_file(env_file: Path) -> None:
    if not env_file.is_file():
        return
    try:
        for raw_line in env_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
    except Exception:
        pass


def _pick_free_port(preferred: int = 8008) -> int:
    for port in (preferred, 18008, 28008, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", port))
                return int(s.getsockname()[1])
            except OSError:
                continue
    return preferred


def _is_macos_app_bundle(app_root: Path, *, platform: str | None = None, frozen: bool | None = None) -> bool:
    plat = platform or sys.platform
    is_frozen = _is_frozen() if frozen is None else frozen
    return (
        plat == "darwin"
        and is_frozen
        and app_root.name == "MacOS"
        and app_root.parent.name == "Contents"
        and app_root.parent.parent.suffix == ".app"
    )


def _is_dir_writable(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".cinevec_write_test"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return True
    except OSError:
        return False


def _resolve_data_dir(app_root: Path, *, platform: str | None = None, frozen: bool | None = None) -> Path:
    """Resolve user data directory per platform.

    - CINEVEC_DATA_DIR always takes precedence.
    - Windows & Linux portable: <app_root>/data (Linux falls back to ~/.local/share/CineVec if read-only).
    - macOS .app bundle: ~/Library/Application Support/CineVec (since .app bundles are read-only / translocated).
    """
    override = os.environ.get("CINEVEC_DATA_DIR", "").strip()
    if override:
        return Path(override).expanduser().resolve()

    plat = platform or sys.platform
    is_frozen = _is_frozen() if frozen is None else frozen

    if plat == "darwin" and is_frozen:
        return (Path.home() / "Library" / "Application Support" / "CineVec").resolve()

    portable_data = (app_root / "data").resolve()
    if plat.startswith("linux") and is_frozen and not _is_dir_writable(portable_data):
        xdg_data = os.environ.get("XDG_DATA_HOME", "").strip()
        base = Path(xdg_data).expanduser() if xdg_data else (Path.home() / ".local" / "share")
        return (base / "CineVec").resolve()

    return portable_data


def _load_platform_env_files(app_root: Path, data_dir: Path | None = None) -> None:
    candidates: list[Path] = []
    if _is_macos_app_bundle(app_root):
        if data_dir is not None:
            candidates.append(data_dir / "cinevec.env")
        candidates.append(app_root.parents[2] / "cinevec.env")
    else:
        candidates.append(app_root / "cinevec.env")
        if data_dir is not None:
            candidates.append(data_dir / "cinevec.env")
    for env_file in candidates:
        _load_optional_env_file(env_file)


def _configure_environment(app_root: Path, bundle_root: Path, port: int, data_dir: Path) -> Path:
    # Load any remaining user overrides from cinevec.env
    _load_platform_env_files(app_root, data_dir)

    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "store").mkdir(parents=True, exist_ok=True)
    (data_dir / "work").mkdir(parents=True, exist_ok=True)
    (data_dir / "models" / "insightface").mkdir(parents=True, exist_ok=True)

    # Locate bundled web/dist
    static_candidates = [
        bundle_root / "web_dist",
        app_root / "web_dist",
        app_root.parent / "Resources" / "web_dist",
        app_root / "web" / "dist",
    ]
    static_dir = next((p for p in static_candidates if (p / "index.html").is_file()), None)

    os.environ["CINEVEC_DESKTOP_MODE"] = "1"
    os.environ["CINEVEC_LOAD_DOTENV"] = "0"
    os.environ["PICA_LOAD_DOTENV"] = "0"
    os.environ.setdefault("CINEVEC_HOST", "127.0.0.1")
    os.environ["CINEVEC_PORT"] = str(port)
    os.environ.setdefault("CINEVEC_SQLITE_PATH", str(data_dir / "pica.db"))
    os.environ.setdefault("CINEVEC_WORK_DIR", str(data_dir / "work"))
    os.environ.setdefault("CINEVEC_STORAGE_BACKEND", "local")
    os.environ.setdefault("CINEVEC_STORAGE_LOCAL_DIR", str(data_dir / "store"))
    os.environ.setdefault("CINEVEC_VECTOR_BACKEND", "local_numpy")
    os.environ.setdefault("CINEVEC_LOCAL_VECTOR_PATH", str(data_dir / "vectors_local.db"))
    os.environ.setdefault("CINEVEC_ENCODER_PRESET", "embeddinggemma2")
    os.environ.setdefault("CINEVEC_ENCODER_URL", "http://127.0.0.1:8081")
    os.environ.setdefault("CINEVEC_FACE_CACHE_DIR", str(data_dir / "models" / "insightface"))
    os.environ.setdefault("CINEVEC_WORKER_ENABLED", "true")
    if static_dir is not None:
        os.environ["CINEVEC_STATIC_DIR"] = str(static_dir)

    # Ensure backend package is importable when running from source
    backend_dir = bundle_root / "backend"
    if backend_dir.is_dir() and str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))

    # Apply saved first-run model setup (local ONNX or remote HTTP) if already configured
    try:
        from app.application.model_setup_service import apply_saved_setup_to_env

        apply_saved_setup_to_env(data_dir)
    except Exception:
        pass

    return data_dir


def _wait_for_health(url: str, timeout_seconds: float = 25.0) -> bool:
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.15)
    return False


def _apply_windows_chrome(window_title: str, icon_path: Path | None) -> None:
    """Enable Windows 10/11 immersive dark titlebar and set the custom CineVec window/taskbar icon."""
    if sys.platform != "win32":
        return
    try:
        user32 = ctypes.windll.user32
        dwmapi = ctypes.windll.dwmapi
        WM_SETICON = 0x0080
        ICON_SMALL = 0
        ICON_BIG = 1
        IMAGE_ICON = 1
        LR_LOADFROMFILE = 0x0010
        SM_CXICON = 11
        SM_CYICON = 12
        SM_CXSMICON = 49
        SM_CYSMICON = 50
        for _ in range(30):
            hwnd = user32.FindWindowW(None, window_title)
            if hwnd:
                val = ctypes.c_int(1)
                # Attribute 20 (Win11 / Win10 20H1+), fallback 19 (older Win10)
                dwmapi.DwmSetWindowAttribute(hwnd, 20, ctypes.byref(val), ctypes.sizeof(val))
                dwmapi.DwmSetWindowAttribute(hwnd, 19, ctypes.byref(val), ctypes.sizeof(val))
                if icon_path is not None and icon_path.is_file():
                    icon_str = str(icon_path)
                    cx_big = user32.GetSystemMetrics(SM_CXICON)
                    cy_big = user32.GetSystemMetrics(SM_CYICON)
                    cx_sm = user32.GetSystemMetrics(SM_CXSMICON)
                    cy_sm = user32.GetSystemMetrics(SM_CYSMICON)
                    h_big = user32.LoadImageW(None, icon_str, IMAGE_ICON, cx_big, cy_big, LR_LOADFROMFILE)
                    h_sm = user32.LoadImageW(None, icon_str, IMAGE_ICON, cx_sm, cy_sm, LR_LOADFROMFILE)
                    if h_big:
                        user32.SendMessageW(hwnd, WM_SETICON, ICON_BIG, h_big)
                    if h_sm:
                        user32.SendMessageW(hwnd, WM_SETICON, ICON_SMALL, h_sm)
                break
            time.sleep(0.1)
    except Exception:
        pass


def _ensure_stdio(log_path: Path) -> None:
    """In PyInstaller --windowed mode, sys.stdout/sys.stderr are None.
    Libraries like uvicorn/logging call .isatty()/.write() on them, so bind them to a log file.
    """
    if sys.stdout is None or sys.stderr is None:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        fh = open(log_path, "a", encoding="utf-8", buffering=1)
        if sys.stdout is None:
            sys.stdout = fh  # type: ignore[assignment]
        if sys.stderr is None:
            sys.stderr = fh  # type: ignore[assignment]


def _run_browser_fallback(base_url: str, server: object, server_thread: threading.Thread) -> int:
    """Fallback mode: open system browser and keep embedded backend alive until terminated."""
    stop_event = threading.Event()

    def _handle_stop(_signum: int, _frame: object) -> None:
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _handle_stop)
        except Exception:
            pass

    print(f"[CineVec] Running in browser mode at {base_url} (press Ctrl+C to quit)")
    try:
        webbrowser.open(base_url)
    except Exception:
        pass

    try:
        while not stop_event.is_set() and server_thread.is_alive():
            stop_event.wait(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        setattr(server, "should_exit", True)
        server_thread.join(timeout=8.0)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="CineVec Portable Desktop")
    parser.add_argument("--port", type=int, default=8008, help="Preferred local port")
    parser.add_argument("--browser", action="store_true", help="Open in system browser instead of native WebView")
    parser.add_argument("--headless-smoke", action="store_true", help="Start server, verify endpoints, and exit")
    parser.add_argument("--gui-smoke", action="store_true", help="Open real WebView window, wait for load, then exit")
    args = parser.parse_args()

    app_root = _app_dir()
    bundle_root = _bundle_dir()
    # Pre-load env file so CINEVEC_DATA_DIR overrides apply before opening desktop.log
    _load_platform_env_files(app_root)
    data_dir = _resolve_data_dir(app_root)
    _ensure_stdio(data_dir / "desktop.log")
    port = _pick_free_port(args.port)
    _configure_environment(app_root, bundle_root, port, data_dir)

    import uvicorn
    from app.main import create_app

    fastapi_app = create_app()
    config = uvicorn.Config(
        fastapi_app,
        host="127.0.0.1",
        port=port,
        log_config=None,
        log_level="warning",
        access_log=False,
    )
    server = uvicorn.Server(config)
    server.install_signal_handlers = lambda: None  # type: ignore[method-assign]

    server_thread = threading.Thread(target=server.run, name="cinevec-backend", daemon=True)
    server_thread.start()

    base_url = f"http://127.0.0.1:{port}"
    if not _wait_for_health(f"{base_url}/api/health", timeout_seconds=30.0):
        print("[CineVec] Backend failed to start within timeout.", file=sys.stderr)
        server.should_exit = True
        server_thread.join(timeout=5.0)
        return 1

    if args.headless_smoke:
        try:
            for ep in ("/", "/api/health", "/api/status", "/api/sources", "/api/plugins/marketplace"):
                with urllib.request.urlopen(f"{base_url}{ep}", timeout=15.0) as r:
                    if r.status != 200:
                        raise RuntimeError(f"Endpoint {ep} returned HTTP {r.status}")
            print(f"[CineVec] Headless smoke test PASSED on {base_url}")
            exit_code = 0
        except Exception as exc:
            print(f"[CineVec] Headless smoke test FAILED: {exc}", file=sys.stderr)
            exit_code = 1
        finally:
            server.should_exit = True
            server_thread.join(timeout=8.0)
        return exit_code

    if args.browser:
        return _run_browser_fallback(base_url, server, server_thread)

    try:
        import webview
    except Exception as exc:
        print(f"[CineVec] pywebview unavailable ({exc}), falling back to system browser.", file=sys.stderr)
        return _run_browser_fallback(base_url, server, server_thread)

    window_title = "CineVec"
    window = webview.create_window(
        title=window_title,
        url=base_url,
        width=1360,
        height=860,
        min_size=(1024, 680),
        background_color="#0A0A0C",
        text_select=True,
    )

    icon_name = "cinevec.ico" if sys.platform == "win32" else "cinevec.png"
    icon_candidates = [
        bundle_root / icon_name,
        app_root / icon_name,
        app_root.parent / "Resources" / icon_name,
        app_root / "desktop" / icon_name,
    ]
    icon_path = next((p for p in icon_candidates if p.is_file()), None)

    if sys.platform == "win32":
        def _on_shown() -> None:
            threading.Thread(target=_apply_windows_chrome, args=(window_title, icon_path), daemon=True).start()

        window.events.shown += _on_shown

    gui_smoke_ok = {"loaded": False}
    if args.gui_smoke:
        def _on_loaded() -> None:
            gui_smoke_ok["loaded"] = True
            def _close_later() -> None:
                time.sleep(1.5)
                try:
                    window.destroy()
                except Exception:
                    pass
            threading.Thread(target=_close_later, daemon=True).start()

        window.events.loaded += _on_loaded

    start_kwargs: dict[str, object] = {"debug": False}
    if sys.platform == "win32":
        start_kwargs["gui"] = "edgechromium"
    elif sys.platform == "darwin":
        start_kwargs["gui"] = "cocoa"
    else:
        start_kwargs["gui"] = None
        if icon_path is not None and "icon" in inspect.signature(webview.start).parameters:
            start_kwargs["icon"] = str(icon_path)

    fallback_browser = False
    try:
        webview.start(**start_kwargs)
    except Exception as exc:
        if args.gui_smoke:
            print(f"[CineVec] GUI smoke test FAILED: {exc}", file=sys.stderr)
            server.should_exit = True
            server_thread.join(timeout=8.0)
            return 1
        if sys.platform.startswith("linux"):
            print(
                f"[CineVec] Native WebView unavailable ({exc}).\n"
                "  To enable the native window on Linux, install WebKitGTK:\n"
                "    Ubuntu/Debian: sudo apt install python3-gi gir1.2-webkit2-4.1\n"
                "    Fedora:        sudo dnf install python3-gobject webkit2gtk4.1\n"
                "    Arch Linux:    sudo pacman -S python-gobject webkit2gtk-4.1\n"
                "  Falling back to system browser...",
                file=sys.stderr,
            )
            fallback_browser = True
        else:
            server.should_exit = True
            server_thread.join(timeout=8.0)
            raise

    if fallback_browser:
        return _run_browser_fallback(base_url, server, server_thread)

    server.should_exit = True
    server_thread.join(timeout=8.0)

    if args.gui_smoke and not gui_smoke_ok["loaded"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
