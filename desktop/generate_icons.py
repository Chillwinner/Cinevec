"""Generate CineVec web, README, and cross-platform Desktop icon assets from the master logo image."""

from __future__ import annotations

import io
import struct
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "assets" / "cinevec-logo-source.jpg"
WEB_PUBLIC = ROOT / "web" / "public"
DOCS_ASSETS = ROOT / "docs" / "assets"
DESKTOP_DIR = ROOT / "desktop"


def _crop_center(img: Image.Image, box_size: int, center_x: int = 1000, center_y: int = 999) -> Image.Image:
    half = box_size // 2
    left = max(0, center_x - half)
    top = max(0, center_y - half)
    right = min(img.width, left + box_size)
    bottom = min(img.height, top + box_size)
    return img.crop((left, top, right, bottom)).convert("RGBA")


def _make_rounded_badge(
    cropped: Image.Image,
    size: int,
    radius_ratio: float = 0.22,
    border_alpha: int = 72,
    border_width_ratio: float = 0.012,
    boost_small: bool = False,
) -> Image.Image:
    work = cropped.copy()
    if boost_small:
        work = ImageEnhance.Contrast(work).enhance(1.10)
        work = ImageEnhance.Brightness(work).enhance(1.06)

    scale = 4
    hi = size * scale
    radius = int(hi * radius_ratio)

    base = work.resize((hi, hi), Image.Resampling.LANCZOS)

    mask = Image.new("L", (hi, hi), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle((0, 0, hi - 1, hi - 1), radius=radius, fill=255)

    out = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask=mask)

    if border_alpha > 0:
        bw = max(scale, int(round(hi * border_width_ratio)))
        inset = bw // 2 + 1
        overlay = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
        odraw = ImageDraw.Draw(overlay)
        odraw.rounded_rectangle(
            (inset, inset, hi - 1 - inset, hi - 1 - inset),
            radius=max(0, radius - inset),
            outline=(212, 168, 83, border_alpha),
            width=bw,
        )
        out = Image.alpha_composite(out, overlay)

    return out.resize((size, size), Image.Resampling.LANCZOS)


def _save_icns(path: Path, entries: list[tuple[bytes, Image.Image]]) -> None:
    """Write a standard Apple .icns container with PNG-compressed icon chunks."""
    chunks: list[bytes] = []
    for ostype, img in entries:
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        payload = buf.getvalue()
        chunks.append(ostype + struct.pack(">I", 8 + len(payload)) + payload)
    body = b"".join(chunks)
    header = b"icns" + struct.pack(">I", 8 + len(body))
    path.write_bytes(header + body)


def main() -> int:
    if not SRC.is_file():
        raise FileNotFoundError(f"Master logo source not found: {SRC}")

    src_img = Image.open(SRC).convert("RGB")
    WEB_PUBLIC.mkdir(parents=True, exist_ok=True)
    DOCS_ASSETS.mkdir(parents=True, exist_ok=True)
    DESKTOP_DIR.mkdir(parents=True, exist_ok=True)

    # Tighter crop for tiny icons (16-48px) so the gold emblem stays legible
    crop_tight = _crop_center(src_img, 1180)
    # Standard balanced crop for larger badges (64-512px)
    crop_std = _crop_center(src_img, 1320)

    # 1. Windows multi-size .ico (used by CineVec.exe & WebView2 taskbar/titlebar icon)
    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    ico_frames = [
        _make_rounded_badge(
            crop_tight if s <= 48 else crop_std,
            s,
            radius_ratio=0.22,
            border_alpha=88 if s <= 48 else 72,
            border_width_ratio=0.025 if s <= 32 else 0.012,
            boost_small=(s <= 48),
        )
        for s in ico_sizes
    ]
    ico_frames[-1].save(
        DESKTOP_DIR / "cinevec.ico",
        format="ICO",
        sizes=[(s, s) for s in ico_sizes],
        append_images=ico_frames[:-1],
    )

    # 1b. Linux desktop PNG icon (512x512) & macOS multi-size .icns
    desktop_png = _make_rounded_badge(crop_std, 512, border_alpha=72, border_width_ratio=0.009)
    desktop_png.save(DESKTOP_DIR / "cinevec.png", format="PNG")

    icns_specs: list[tuple[bytes, int]] = [
        (b"icp4", 16),    # 16x16
        (b"icp5", 32),    # 32x32 / 16x16@2x
        (b"icp6", 64),    # 64x64 / 32x32@2x
        (b"ic07", 128),   # 128x128
        (b"ic11", 64),    # 32x32@2x
        (b"ic12", 128),   # 64x64@2x
        (b"ic08", 256),   # 256x256
        (b"ic13", 512),   # 256x256@2x
        (b"ic09", 512),   # 512x512
        (b"ic14", 1024),  # 512x512@2x
        (b"ic10", 1024),  # 1024x1024
    ]
    size_cache: dict[int, Image.Image] = {}
    icns_entries: list[tuple[bytes, Image.Image]] = []
    for ostype, s in icns_specs:
        if s not in size_cache:
            size_cache[s] = _make_rounded_badge(
                crop_tight if s <= 48 else crop_std,
                s,
                radius_ratio=0.22,
                border_alpha=88 if s <= 48 else 72,
                border_width_ratio=0.025 if s <= 32 else (0.012 if s <= 256 else 0.009),
                boost_small=(s <= 48),
            )
        icns_entries.append((ostype, size_cache[s]))
    _save_icns(DESKTOP_DIR / "cinevec.icns", icns_entries)

    # 2. Browser favicons & PWA icons
    ico_frames[-1].save(
        WEB_PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
        append_images=[ico_frames[0], ico_frames[2], ico_frames[3]],
    )
    _make_rounded_badge(crop_tight, 16, border_alpha=85, border_width_ratio=0.03, boost_small=True).save(
        WEB_PUBLIC / "favicon-16x16.png", format="PNG"
    )
    _make_rounded_badge(crop_tight, 32, border_alpha=90, border_width_ratio=0.025, boost_small=True).save(
        WEB_PUBLIC / "favicon-32x32.png", format="PNG"
    )
    # Apple touch icon should be opaque square (iOS applies its own mask)
    crop_std.convert("RGB").resize((180, 180), Image.Resampling.LANCZOS).save(
        WEB_PUBLIC / "apple-touch-icon.png", format="PNG"
    )
    _make_rounded_badge(crop_std, 192, border_alpha=72, border_width_ratio=0.010).save(
        WEB_PUBLIC / "icon-192.png", format="PNG"
    )
    _make_rounded_badge(crop_std, 512, border_alpha=70, border_width_ratio=0.009).save(
        WEB_PUBLIC / "icon-512.png", format="PNG"
    )
    _make_rounded_badge(crop_std, 256, border_alpha=80, border_width_ratio=0.012).save(
        WEB_PUBLIC / "logo-mark.png", format="PNG"
    )

    # 3. README / GitHub project logo
    _make_rounded_badge(crop_std, 512, border_alpha=75, border_width_ratio=0.008).save(
        DOCS_ASSETS / "cinevec-logo.png", format="PNG"
    )

    print("Generated icons successfully:")
    for p in (
        DESKTOP_DIR / "cinevec.ico",
        DESKTOP_DIR / "cinevec.png",
        DESKTOP_DIR / "cinevec.icns",
        WEB_PUBLIC / "favicon.ico",
        WEB_PUBLIC / "favicon-16x16.png",
        WEB_PUBLIC / "favicon-32x32.png",
        WEB_PUBLIC / "apple-touch-icon.png",
        WEB_PUBLIC / "icon-192.png",
        WEB_PUBLIC / "icon-512.png",
        WEB_PUBLIC / "logo-mark.png",
        DOCS_ASSETS / "cinevec-logo.png",
    ):
        print(f"  - {p.relative_to(ROOT)} ({p.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
