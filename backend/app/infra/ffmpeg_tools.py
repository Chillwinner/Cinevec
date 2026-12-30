from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

from app.domain.errors import NotConfiguredError
from app.domain.media import VideoInfo
from app.infra.config import Settings


def resolve_ffmpeg(settings: Settings | None = None) -> str:
    candidates: list[str] = []
    if settings and settings.ffmpeg_path:
        candidates.append(settings.ffmpeg_path)
    which = shutil.which("ffmpeg")
    if which:
        candidates.append(which)
    for known in (
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ):
        candidates.append(known)
    try:
        import imageio_ffmpeg

        candidates.append(imageio_ffmpeg.get_ffmpeg_exe())
    except Exception:
        pass
    for path in candidates:
        if path and Path(path).is_file():
            return path
    raise NotConfiguredError(
        "本机未找到 FFmpeg 可执行文件。当前未改动系统安装。可在虚拟环境使用 imageio-ffmpeg，或设置环境变量 PICA_FFMPEG_PATH 指向已有二进制。"
    )


_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def ffmpeg_status(settings: Settings | None = None) -> dict:
    try:
        exe = resolve_ffmpeg(settings)
        result = subprocess.run([exe, "-version"], capture_output=True, text=True, check=False, timeout=10, creationflags=_NO_WINDOW)
        line = (result.stdout or result.stderr or "").splitlines()
        version = line[0] if line else "ok"
        return {"status": "ok", "message": f"已解析到 FFmpeg：{version}", "path": exe}
    except NotConfiguredError as exc:
        return {"status": "unconfigured", "message": exc.message, "path": None}


def probe_video(path: Path, settings: Settings | None = None) -> VideoInfo:
    exe = resolve_ffmpeg(settings)
    try:
        result = subprocess.run(
            [exe, "-hide_banner", "-i", str(path)],
            capture_output=True,
            text=True,
            check=False,
            timeout=25,
            creationflags=_NO_WINDOW,
        )
    except subprocess.TimeoutExpired as exc:
        from app.domain.errors import AppError

        raise AppError("media_probe_timeout", f"解析视频元信息超时：{path.name}") from exc
    text = (result.stderr or "") + "\n" + (result.stdout or "")
    duration = 0.0
    match = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if match:
        hours, minutes, seconds = int(match.group(1)), int(match.group(2)), float(match.group(3))
        duration = hours * 3600 + minutes * 60 + seconds
    fps = 0.0
    fps_match = re.search(r"(\d+(?:\.\d+)?)\s*fps", text)
    if fps_match:
        fps = float(fps_match.group(1))
    width = height = 0
    size_match = re.search(r", (\d{2,5})x(\d{2,5})", text)
    if size_match:
        width, height = int(size_match.group(1)), int(size_match.group(2))
    approx = int(round(duration * fps)) if duration and fps else 0
    if duration <= 0:
        from app.domain.errors import AppError

        raise AppError("media_probe_failed", f"无法解析视频时长：{path.name}")
    return VideoInfo(
        path=str(path),
        duration_seconds=duration,
        fps=fps or 0.0,
        width=width,
        height=height,
        approx_frames=approx,
    )


def extract_png_at(
    path: Path,
    time_seconds: float,
    settings: Settings | None = None,
    *,
    threads: int | None = None,
) -> bytes:
    exe = resolve_ffmpeg(settings)
    cmd = [
        exe,
        "-hide_banner",
        "-loglevel",
        "error",
    ]
    if threads and threads > 0:
        cmd.extend(["-threads", str(int(threads))])
    cmd.extend(
        [
            "-ss",
            f"{max(time_seconds, 0):.3f}",
            "-i",
            str(path),
            "-frames:v",
            "1",
            "-f",
            "image2pipe",
            "-vcodec",
            "png",
            "-",
        ]
    )
    # -ss 放在输入前做快速定位；单帧管道输出，避免一次抽出全部帧。
    try:
        result = subprocess.run(cmd, capture_output=True, check=False, timeout=45, creationflags=_NO_WINDOW)
    except subprocess.TimeoutExpired as exc:
        from app.domain.errors import AppError

        raise AppError("frame_extract_timeout", f"抽帧超时（t={time_seconds:.3f}s）：{path.name}") from exc
    if result.returncode != 0 or not result.stdout:
        from app.domain.errors import AppError

        err = (result.stderr or b"").decode("utf-8", "ignore")[:300]
        raise AppError("frame_extract_failed", f"抽帧失败（t={time_seconds:.3f}s）：{err or '无输出'}")
    return result.stdout


def extract_frames_streaming(
    path: Path,
    timestamps: list[float],
    settings: Settings | None = None,
    *,
    max_edge: int = 960,
    threads: int | None = None,
) -> dict[int, bytes]:
    """Extract multiple uniformly spaced frames in a single FFmpeg process via MJPEG pipe.

    Returns a mapping ``{index: jpeg_bytes}``. Falls back cleanly to empty dict on non-uniform
    schedules or decode failure so callers can use ``extract_png_at`` seamlessly.
    """
    if len(timestamps) < 3:
        return {}
    diffs = [timestamps[i + 1] - timestamps[i] for i in range(len(timestamps) - 1)]
    avg_step = sum(diffs) / len(diffs)
    if avg_step <= 0.1:
        return {}
    if any(abs(d - avg_step) > max(0.35, avg_step * 0.2) for d in diffs):
        return {}

    exe = resolve_ffmpeg(settings)
    fps_expr = f"1/{avg_step:.6f}"
    vf = f"fps={fps_expr},scale='min({int(max_edge)},iw)':-2"

    def _run_segment(start_t: float, count: int, seg_threads: int) -> list[bytes]:
        cmd = [exe, "-hide_banner", "-loglevel", "error", "-threads", str(max(1, seg_threads))]
        if start_t > 0.05:
            cmd.extend(["-ss", f"{start_t:.3f}"])
        cmd.extend(
            [
                "-i",
                str(path),
                "-vf",
                vf,
                "-frames:v",
                str(count),
                "-f",
                "image2pipe",
                "-vcodec",
                "mjpeg",
                "-q:v",
                "4",
                "-",
            ]
        )
        try:
            res = subprocess.run(cmd, capture_output=True, check=False, timeout=180, creationflags=_NO_WINDOW)
        except subprocess.TimeoutExpired:
            return []
        if res.returncode != 0 or not res.stdout:
            return []
        raw_out = res.stdout
        out_frames: list[bytes] = []
        p = 0
        while True:
            s = raw_out.find(b"\xff\xd8", p)
            if s < 0:
                break
            e = raw_out.find(b"\xff\xd9", s + 2)
            if e < 0:
                break
            out_frames.append(raw_out[s : e + 2])
            p = e + 2
        return out_frames

    # Parallel 4-way segmented extraction for longer videos (>=24 frames): ~3x faster with zero quality loss.
    if len(timestamps) >= 24:
        from concurrent.futures import ThreadPoolExecutor

        workers = 4
        n = len(timestamps)
        base_chunk = n // workers
        rem = n % workers
        segments: list[tuple[int, float, int]] = []
        cursor = 0
        for w in range(workers):
            cnt = base_chunk + (1 if w < rem else 0)
            if cnt > 0:
                segments.append((cursor, timestamps[cursor], cnt))
                cursor += cnt
        seg_threads = max(1, int(threads) // workers) if (threads and threads > 0) else 2
        with ThreadPoolExecutor(max_workers=len(segments)) as pool:
            seg_results = list(pool.map(lambda seg: _run_segment(seg[1], seg[2], seg_threads), segments))
        out_map: dict[int, bytes] = {}
        for (start_idx, _, cnt), seg_frames in zip(segments, seg_results):
            for offset, blob in enumerate(seg_frames[:cnt]):
                out_map[start_idx + offset] = blob
        if len(out_map) >= max(2, len(timestamps) // 2):
            return out_map

    single_threads = int(threads) if (threads and threads > 0) else 0
    frames = _run_segment(timestamps[0], len(timestamps), single_threads)
    return {i: frames[i] for i in range(min(len(frames), len(timestamps)))}


def build_storyboard_webp(
    frame_blobs: list[bytes],
    *,
    cols: int = 4,
    rows: int = 3,
    cell_w: int = 320,
    cell_h: int = 180,
    quality: int = 72,
) -> tuple[bytes, int] | None:
    """Assemble up to cols*rows frames into a single lightweight WebP sprite sheet."""
    if not frame_blobs:
        return None
    from io import BytesIO
    from PIL import Image, ImageOps

    limit = cols * rows
    if len(frame_blobs) > limit:
        picked = [frame_blobs[round(i * (len(frame_blobs) - 1) / (limit - 1))] for i in range(limit)]
    else:
        picked = list(frame_blobs)
    used_rows = max(1, (len(picked) + cols - 1) // cols)
    sheet = Image.new("RGB", (cols * cell_w, used_rows * cell_h), (10, 10, 12))
    placed = 0
    for idx, blob in enumerate(picked):
        try:
            with Image.open(BytesIO(blob)) as im:
                tile = ImageOps.fit(im.convert("RGB"), (cell_w, cell_h), method=Image.Resampling.BILINEAR)
                sheet.paste(tile, ((idx % cols) * cell_w, (idx // cols) * cell_h))
                placed += 1
        except Exception:
            continue
    if placed == 0:
        return None
    buf = BytesIO()
    sheet.save(buf, format="WEBP", quality=quality, method=4)
    return buf.getvalue(), placed
