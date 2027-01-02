"""Build CineVec Portable Desktop bundles for Windows, macOS (Apple Silicon), and Linux.

Outputs:
- Windows: dist/CineVec-Portable/CineVec.exe + dist/CineVec-Windows-Portable.zip
- macOS:   dist/CineVec.app + dist/CineVec-macOS-arm64.dmg
- Linux:   dist/CineVec-Linux-Portable/CineVec + dist/CineVec-Linux-x64-Portable.tar.gz
"""

from __future__ import annotations

import os
import platform
import shutil
import stat
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
WEB_DIST = WEB_DIR / "dist"
BACKEND_DIR = ROOT / "backend"
DESKTOP_DIR = ROOT / "desktop"
OUT_ROOT = ROOT / "dist"


def _arch_label() -> str:
    machine = platform.machine().lower()
    if machine in ("arm64", "aarch64"):
        return "arm64"
    if machine in ("x86_64", "amd64"):
        return "x64"
    return machine or "unknown"


def _run(cmd: list[str], cwd: Path) -> None:
    print(f"[build] Running: {' '.join(cmd)} (cwd={cwd})")
    res = subprocess.run(cmd, cwd=str(cwd), check=False)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}")


def _env_example_text() -> str:
    return (
        "# Optional: rename this file to cinevec.env to customize CineVec Desktop\n"
        "# Point to a local or remote EmbeddingGemma 2 encoder server for semantic search:\n"
        "# CINEVEC_ENCODER_URL=http://127.0.0.1:8081\n"
        "# CINEVEC_ENCODER_PRESET=embeddinggemma2\n"
        "# CINEVEC_FACE_ENABLED=true\n"
        "# Optional: override data directory:\n"
        "# CINEVEC_DATA_DIR=/path/to/cinevec-data\n"
    )


def _build_pyinstaller_cmd(dist_staging: Path, build_work: Path, target_platform: str) -> list[str]:
    sep = ";" if target_platform == "win32" else ":"
    icon_args: list[str] = []
    extra_args: list[str] = []

    if target_platform == "win32":
        ico = DESKTOP_DIR / "cinevec.ico"
        if ico.is_file():
            icon_args.extend(["--icon", str(ico), "--add-data", f"{ico}{sep}."])
        extra_args.append("--windowed")
        conda_lib_bin = Path(sys.base_prefix) / "Library" / "bin"
        if conda_lib_bin.is_dir():
            for pattern in ("ffi*.dll", "sqlite3.dll", "libssl*.dll", "libcrypto*.dll", "liblzma*.dll", "libbz2*.dll"):
                for dll in sorted(conda_lib_bin.glob(pattern)):
                    extra_args.extend(["--add-binary", f"{dll}{sep}."])
    elif target_platform == "darwin":
        icns = DESKTOP_DIR / "cinevec.icns"
        png = DESKTOP_DIR / "cinevec.png"
        if icns.is_file():
            icon_args.extend(["--icon", str(icns)])
        if png.is_file():
            icon_args.extend(["--add-data", f"{png}{sep}."])
        extra_args.extend([
            "--windowed",
            "--osx-bundle-identifier",
            "com.cinevec.desktop",
            "--collect-submodules",
            "webview",
        ])
    else:
        png = DESKTOP_DIR / "cinevec.png"
        if png.is_file():
            icon_args.extend(["--add-data", f"{png}{sep}."])
        extra_args.extend([
            "--collect-submodules",
            "webview",
        ])

    return [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--name",
        "CineVec",
        "--distpath",
        str(dist_staging),
        "--workpath",
        str(build_work),
        "--specpath",
        str(build_work),
        "--paths",
        str(BACKEND_DIR),
        *icon_args,
        *extra_args,
        "--add-data",
        f"{WEB_DIST}{sep}web_dist",
        "--collect-submodules",
        "app",
        "--collect-submodules",
        "uvicorn",
        "--collect-data",
        "imageio_ffmpeg",
        "--hidden-import",
        "uvicorn.logging",
        "--hidden-import",
        "uvicorn.loops.auto",
        "--hidden-import",
        "uvicorn.protocols.http.auto",
        "--hidden-import",
        "uvicorn.protocols.websockets.auto",
        "--hidden-import",
        "uvicorn.lifespan.on",
        "--hidden-import",
        "multipart",
        "--hidden-import",
        "python_multipart",
        "--hidden-import",
        "jwt",
        "--hidden-import",
        "boto3",
        "--exclude-module",
        "pymilvus",
        "--exclude-module",
        "milvus_lite",
        "--exclude-module",
        "torch",
        "--exclude-module",
        "matplotlib",
        "--exclude-module",
        "tkinter",
        str(DESKTOP_DIR / "cinevec_desktop.py"),
    ]


def _package_windows(dist_staging: Path) -> None:
    portable_dir = OUT_ROOT / "CineVec-Portable"
    zip_path = OUT_ROOT / "CineVec-Windows-Portable.zip"

    built_dir = dist_staging / "CineVec"
    if not (built_dir / "CineVec.exe").is_file():
        raise RuntimeError("Expected CineVec.exe was not produced.")

    if portable_dir.exists():
        shutil.rmtree(portable_dir)
    shutil.move(str(built_dir), str(portable_dir))

    (portable_dir / "cinevec.env.example").write_text(_env_example_text(), encoding="utf-8")
    (portable_dir / "使用说明.txt").write_text(
        "CineVec Windows 绿色便携版\n"
        "==========================\n"
        "1. 双击 CineVec.exe 即可直接启动桌面端，关闭窗口自动退出后台进程并释放内存。\n"
        "2. 所有数据库、本地媒体文件、向量索引和插件都保存在同级 data/ 文件夹中，拷走即可完整备份。\n"
        "3. 如需接入局域网或本机 EmbeddingGemma 2 语义编码服务，可将 cinevec.env.example 改名为 cinevec.env 并填写 CINEVEC_ENCODER_URL。\n"
        "4. 在「设置 → 插件中心」可直接从 GitHub 一键下载安装 CineGram / CineChat / CineAlist 插件。\n",
        encoding="utf-8",
    )

    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for file_path in sorted(portable_dir.rglob("*")):
            if file_path.is_file():
                arcname = Path("CineVec-Portable") / file_path.relative_to(portable_dir)
                zf.write(file_path, arcname.as_posix())

    size_mb = zip_path.stat().st_size / (1024 * 1024)
    print(f"[build] Done! Portable dir: {portable_dir}")
    print(f"[build] Done! Portable zip: {zip_path} ({size_mb:.1f} MB)")


def _package_macos(dist_staging: Path) -> None:
    arch = _arch_label()
    app_out = OUT_ROOT / "CineVec.app"
    dmg_path = OUT_ROOT / f"CineVec-macOS-{arch}.dmg"
    dmg_staging = OUT_ROOT / "_dmg_staging"

    built_app = dist_staging / "CineVec.app"
    if not (built_app / "Contents" / "MacOS" / "CineVec").is_file():
        raise RuntimeError("Expected CineVec.app bundle was not produced.")

    if app_out.exists():
        shutil.rmtree(app_out)
    shutil.move(str(built_app), str(app_out))

    # Ad-hoc sign so Apple Silicon macOS allows local execution cleanly
    if shutil.which("codesign"):
        _run(["codesign", "--force", "--deep", "--sign", "-", str(app_out)], cwd=ROOT)

    if dmg_staging.exists():
        shutil.rmtree(dmg_staging)
    dmg_staging.mkdir(parents=True, exist_ok=True)
    shutil.copytree(app_out, dmg_staging / "CineVec.app", symlinks=True)
    os.symlink("/Applications", dmg_staging / "Applications")

    (dmg_staging / "cinevec.env.example").write_text(_env_example_text(), encoding="utf-8")
    (dmg_staging / "README-macOS.txt").write_text(
        "CineVec macOS Desktop (Apple Silicon)\n"
        "=====================================\n"
        "1. Drag CineVec.app into the Applications folder.\n"
        "2. First launch (unsigned open-source build): right-click CineVec.app -> Open,\n"
        "   or run once in Terminal:\n"
        "     xattr -cr /Applications/CineVec.app\n"
        "3. User data (SQLite DB, local media, vector index, plugins) is stored in:\n"
        "     ~/Library/Application Support/CineVec/\n"
        "   You can place cinevec.env there to customize encoder or data paths.\n",
        encoding="utf-8",
    )

    if dmg_path.exists():
        dmg_path.unlink()
    _run(
        [
            "hdiutil",
            "create",
            "-volname",
            "CineVec",
            "-srcfolder",
            str(dmg_staging),
            "-ov",
            "-format",
            "UDZO",
            str(dmg_path),
        ],
        cwd=ROOT,
    )
    shutil.rmtree(dmg_staging, ignore_errors=True)

    size_mb = dmg_path.stat().st_size / (1024 * 1024)
    print(f"[build] Done! macOS app: {app_out}")
    print(f"[build] Done! macOS dmg: {dmg_path} ({size_mb:.1f} MB)")


def _make_executable(path: Path) -> None:
    mode = path.stat().st_mode
    path.chmod(mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def _package_linux(dist_staging: Path) -> None:
    arch = _arch_label()
    portable_dir = OUT_ROOT / "CineVec-Linux-Portable"
    tar_path = OUT_ROOT / f"CineVec-Linux-{arch}-Portable.tar.gz"

    built_dir = dist_staging / "CineVec"
    if not (built_dir / "CineVec").is_file():
        raise RuntimeError("Expected CineVec Linux binary was not produced.")

    if portable_dir.exists():
        shutil.rmtree(portable_dir)
    shutil.move(str(built_dir), str(portable_dir))

    png = DESKTOP_DIR / "cinevec.png"
    if png.is_file():
        shutil.copy2(png, portable_dir / "cinevec.png")

    (portable_dir / "cinevec.env.example").write_text(_env_example_text(), encoding="utf-8")

    launch_sh = portable_dir / "launch.sh"
    launch_sh.write_text(
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        "DIR=\"$(cd \"$(dirname \"${BASH_SOURCE[0]}\")\" && pwd)\"\n"
        "cd \"$DIR\"\n"
        "exec \"$DIR/CineVec\" \"$@\"\n",
        encoding="utf-8",
        newline="\n",
    )
    _make_executable(launch_sh)

    install_desktop_sh = portable_dir / "install-desktop-entry.sh"
    install_desktop_sh.write_text(
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        "DIR=\"$(cd \"$(dirname \"${BASH_SOURCE[0]}\")\" && pwd)\"\n"
        "TARGET=\"${XDG_DATA_HOME:-$HOME/.local/share}/applications/cinevec.desktop\"\n"
        "mkdir -p \"$(dirname \"$TARGET\")\"\n"
        "cat > \"$TARGET\" <<EOF\n"
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Name=CineVec\n"
        "Comment=Lightweight Multimodal Video & Image Semantic Search\n"
        "Exec=$DIR/launch.sh\n"
        "Icon=$DIR/cinevec.png\n"
        "Terminal=false\n"
        "Categories=AudioVideo;Video;Graphics;\n"
        "EOF\n"
        "echo \"Installed desktop entry to $TARGET\"\n",
        encoding="utf-8",
        newline="\n",
    )
    _make_executable(install_desktop_sh)

    (portable_dir / "README-Linux.txt").write_text(
        "CineVec Linux Portable\n"
        "======================\n"
        "1. Run ./launch.sh (or ./CineVec) to start the desktop app.\n"
        "   Optional: run ./install-desktop-entry.sh to add CineVec to your app launcher.\n"
        "2. All data (SQLite DB, local media, vector index, plugins) is stored in ./data/\n"
        "   beside the executable (portable). If the folder is read-only, it falls back to\n"
        "   ~/.local/share/CineVec/.\n"
        "3. Native desktop window requires WebKitGTK (if absent, CineVec automatically falls\n"
        "   back to opening your default browser, or you can pass --browser explicitly):\n"
        "     Ubuntu/Debian: sudo apt install python3-gi gir1.2-webkit2-4.1\n"
        "     Fedora:        sudo dnf install python3-gobject webkit2gtk4.1\n"
        "     Arch Linux:    sudo pacman -S python-gobject webkit2gtk-4.1\n"
        "4. Rename cinevec.env.example to cinevec.env to point to a local/LAN EmbeddingGemma 2 server.\n",
        encoding="utf-8",
        newline="\n",
    )

    if tar_path.exists():
        tar_path.unlink()
    with tarfile.open(tar_path, "w:gz", compresslevel=6) as tf:
        tf.add(portable_dir, arcname="CineVec-Linux-Portable")

    size_mb = tar_path.stat().st_size / (1024 * 1024)
    print(f"[build] Done! Linux portable dir: {portable_dir}")
    print(f"[build] Done! Linux portable tar.gz: {tar_path} ({size_mb:.1f} MB)")


def main() -> int:
    # 1. Build frontend production bundle if missing
    if not (WEB_DIST / "index.html").is_file():
        npm_cmd = "npm.cmd" if sys.platform == "win32" else "npm"
        _run([npm_cmd, "run", "build"], cwd=WEB_DIR)

    # 2. Run PyInstaller (--onedir for instant startup & zero temp-extraction lag)
    build_work = DESKTOP_DIR / "build_work"
    dist_staging = OUT_ROOT / "_pyinstaller_dist"
    if dist_staging.exists():
        shutil.rmtree(dist_staging)
    if build_work.exists():
        shutil.rmtree(build_work)

    pyinstaller_cmd = _build_pyinstaller_cmd(dist_staging, build_work, sys.platform)
    _run(pyinstaller_cmd, cwd=ROOT)

    # 3. Package platform-specific portable artifact
    try:
        if sys.platform == "win32":
            _package_windows(dist_staging)
        elif sys.platform == "darwin":
            _package_macos(dist_staging)
        elif sys.platform.startswith("linux"):
            _package_linux(dist_staging)
        else:
            raise RuntimeError(f"Unsupported desktop build platform: {sys.platform}")
    finally:
        shutil.rmtree(dist_staging, ignore_errors=True)
        shutil.rmtree(build_work, ignore_errors=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
