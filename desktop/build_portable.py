"""Build CineVec Windows Portable Desktop bundle (dist/CineVec-Portable/CineVec.exe + .zip)."""

from __future__ import annotations

import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
WEB_DIST = WEB_DIR / "dist"
BACKEND_DIR = ROOT / "backend"
DESKTOP_DIR = ROOT / "desktop"
OUT_ROOT = ROOT / "dist"
PORTABLE_DIR = OUT_ROOT / "CineVec-Portable"
ZIP_PATH = OUT_ROOT / "CineVec-Windows-Portable.zip"


def _run(cmd: list[str], cwd: Path) -> None:
    print(f"[build] Running: {' '.join(cmd)} (cwd={cwd})")
    res = subprocess.run(cmd, cwd=str(cwd), check=False)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}")


def main() -> int:
    # 1. Build frontend production bundle if missing or stale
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

    sep = ";" if sys.platform == "win32" else ":"
    icon_path = DESKTOP_DIR / "cinevec.ico"
    icon_args: list[str] = []
    if icon_path.is_file():
        if sys.platform == "win32":
            icon_args.extend(["--icon", str(icon_path)])
        icon_args.extend(["--add-data", f"{icon_path}{sep}."])

    extra_binaries: list[str] = []
    conda_lib_bin = Path(sys.base_prefix) / "Library" / "bin"
    if sys.platform == "win32" and conda_lib_bin.is_dir():
        for pattern in ("ffi*.dll", "sqlite3.dll", "libssl*.dll", "libcrypto*.dll", "liblzma*.dll", "libbz2*.dll"):
            for dll in sorted(conda_lib_bin.glob(pattern)):
                extra_binaries.extend(["--add-binary", f"{dll}{sep}."])

    pyinstaller_cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--windowed",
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
        *extra_binaries,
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
    _run(pyinstaller_cmd, cwd=ROOT)

    built_dir = dist_staging / "CineVec"
    if not (built_dir / ("CineVec.exe" if sys.platform == "win32" else "CineVec")).is_file():
        raise RuntimeError("Expected CineVec executable was not produced.")

    if PORTABLE_DIR.exists():
        shutil.rmtree(PORTABLE_DIR)
    shutil.move(str(built_dir), str(PORTABLE_DIR))
    shutil.rmtree(dist_staging, ignore_errors=True)
    shutil.rmtree(build_work, ignore_errors=True)

    # 3. Write portable helper config & quickstart readme
    (PORTABLE_DIR / "cinevec.env.example").write_text(
        "# Optional: rename this file to cinevec.env to customize CineVec Portable\n"
        "# Point to a local or remote EmbeddingGemma 2 encoder server for semantic search:\n"
        "# CINEVEC_ENCODER_URL=http://127.0.0.1:8001\n"
        "# CINEVEC_ENCODER_PRESET=embeddinggemma2\n"
        "# CINEVEC_FACE_ENABLED=true\n",
        encoding="utf-8",
    )
    (PORTABLE_DIR / "使用说明.txt").write_text(
        "CineVec Windows 绿色便携版\n"
        "==========================\n"
        "1. 双击 CineVec.exe 即可直接启动桌面端，关闭窗口自动退出后台进程并释放内存。\n"
        "2. 所有数据库、本地媒体文件、向量索引和插件都保存在同级 data/ 文件夹中，拷走即可完整备份。\n"
        "3. 如需接入局域网或本机 EmbeddingGemma 2 语义编码服务，可将 cinevec.env.example 改名为 cinevec.env 并填写 CINEVEC_ENCODER_URL。\n"
        "4. 在「设置 → 插件中心」可直接从 GitHub 一键下载安装 CineGram / CineChat / CineAlist 插件。\n",
        encoding="utf-8",
    )

    # 4. Package portable .zip
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for file_path in sorted(PORTABLE_DIR.rglob("*")):
            if file_path.is_file():
                arcname = Path("CineVec-Portable") / file_path.relative_to(PORTABLE_DIR)
                zf.write(file_path, arcname.as_posix())

    size_mb = ZIP_PATH.stat().st_size / (1024 * 1024)
    print(f"[build] Done! Portable dir: {PORTABLE_DIR}")
    print(f"[build] Done! Portable zip: {ZIP_PATH} ({size_mb:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
