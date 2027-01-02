<div align="center">

<img src="docs/assets/cinevec-logo.png" alt="CineVec" width="96" height="96" />

# CineVec

### Self-Hosted Home Media Library Search Engine · 3D Cinema UI · Extensible Plugin Marketplace

**Stop scrubbing through `VID_20240819_final_FINAL2.mp4` to find one five-second moment.**  
Describe a scene in plain English (or 100+ languages), paste a screenshot with `Ctrl+V`, or pick a person — **CineVec** jumps straight to that exact second inside a 3D cinema room.

🌐 **English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

> ### ⚡ Start in 2 Minutes (No Coding, No Docker Required)
>
> **① Try it online first (no install, works on phone & desktop)**  
> 👉 Open the Live Demo: **[https://gundyr.com/cinevec/](https://gundyr.com/cinevec/)**  
> Read-only preview — try 3D Cinema, Semantic Galaxy, plot search, and face clustering with no sign-up.
>
> **② Run it on your computer (recommended for most users)**  
> 1. Open the [Download Page (GitHub Releases)](https://github.com/Chillwinner/Cinevec/releases)
> 2. Under **Assets**, download the file for your system:
>    - **Windows**: `CineVec-Windows-Portable.zip` (unzip and double-click **`CineVec.exe`**)
>    - **macOS (Apple Silicon)**: `CineVec-macOS-arm64.dmg` (drag **`CineVec.app`** to Applications)
>    - **Linux (x64)**: `CineVec-Linux-x64-Portable.tar.gz` (extract and run `./launch.sh`)
> 3. On first launch, follow the prompt to paste a **cloud API key** (no big model download), then drop in your photos or videos.  
>    <sub>💡 Security prompt tip: on Windows click *More info → Run anyway*; on macOS right-click the app → *Open*.</sub>
>
> <sub>NAS / server / Docker users: [Docker Setup](#-quick-deployment-30-seconds) · [Features](#-key-features) · [Gallery](#️-visual-showcase) · [Plugins](#-extensible-plugin-marketplace) · [Specs](#️-realistic-memory-usage--intel-n100-estimates)</sub>

<div align="center">

<img src="docs/assets/demo.gif" alt="CineVec 3D Cinema Semantic Search & Frame-Accurate Jump Demo" width="100%" />

<sub><i>Real-time recording: type a description, swipe matches in 3D, pinpoint frame <code>00:05</code>, and jump straight into playback.</i></sub>

<br />

[![GitHub Stars](https://img.shields.io/github/stars/Chillwinner/Cinevec?style=flat-square&logo=github&color=D4A853)](https://github.com/Chillwinner/Cinevec/stargazers)
[![Docker Publish](https://img.shields.io/github/actions/workflow/status/Chillwinner/Cinevec/docker-publish.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=GHCR%20Build)](https://github.com/Chillwinner/Cinevec/actions)
[![EmbeddingGemma 2](https://img.shields.io/badge/Embedding-Gemma%202%20(768d)-4285F4?style=flat-square&logo=google&logoColor=white)](https://ai.google.dev/)
[![Milvus Lite / v2](https://img.shields.io/badge/Vector%20DB-Milvus%20Lite%20%2F%20v2-00A1EA?style=flat-square)](https://milvus.io/)
[![React + Three.js](https://img.shields.io/badge/UI-React%2019%20%2B%20Three.js-111111?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)

</div>

---

## ✨ Key Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 3D WebGL Cinema &amp; Filmstrip Grid</h3>
      <p>Glide through search results in a hardware-accelerated <b>3D Cinema Corridor</b>, or toggle to a <b>4-col / 6-col Filmstrip Grid</b> with top-right video duration badges and <b>hover keyframe scrubbing</b> — preview clips without opening the player.</p>
    </td>
    <td width="50%" valign="top">
      <h3>⏱️ Frame-Accurate Video Search &amp; Jump</h3>
      <p>Video queries match the <b>exact second</b> (e.g. <code>00:05</code>) inside a clip — images stay clean without fake timestamps. Click any match to launch the <b>96vw Cinema Screening Room</b> starting at that exact frame.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 4 Search Modes + Multi-Person Hybrid</h3>
      <p>Search by <b>natural language</b> (100+ languages), <b>image-to-frame</b> (drag &amp; drop or <code>Ctrl+V</code>), <b>local face clustering</b> (Union / Intersection / Exclude + text semantics), or instant <b>tags &amp; filenames</b>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎞️ Theater-Grade Screening Room</h3>
      <p>Collapsible <code>Details</code> drawer (<code>D</code>), Theater (<code>T</code>) &amp; Fullscreen (<code>F</code>), frame stepping (<code>,</code> / <code>.</code>), speed &amp; volume memory, resume playback, collections, and <b>pause-frame 3-in-1</b> (Find Similar / Set Cover / Save PNG).</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Built-in Plugin Marketplace</h3>
      <p>Install community or custom plugins via any GitHub <code>registry.json</code> URL or local <code>.zip</code> inside <b>Settings → Plugin Center</b>. Zero extra ports, isolated data dir, dynamic topbar navigation, and one-click clean uninstall.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Privacy Shield &amp; Zero-Retention</h3>
      <p>One-click <b>Safe Blur</b> (<code>Alt+B</code>, hover to preview) and <b>Quick Hide</b> (<code>Alt+P</code>). Optional <b>Zero-Retention</b> mode keeps only lightweight previews &amp; vectors without duplicating terabytes of NAS/S3 originals.</p>
    </td>
  </tr>
</table>

---

## 🖼️ Visual Showcase

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-forest.png" alt="CineVec 3D Cinema Semantic Search" />
      <br />
      <sub><b>3D Cinema Semantic Search</b> — Natural language retrieval with cosine ranking</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-dog.png" alt="CineVec 96vw Screening Room & Keyframe Timeline" />
      <br />
      <sub><b>96vw Screening Room &amp; Keyframe Timeline</b> — Jump to matched timestamp (<code>TC 00:05.0</code>) with collapsible Details drawer</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/activity-pipeline.png" alt="CineVec Telemetry Dashboard" />
      <br />
      <sub><b>Hardware Telemetry &amp; 4-Stage Pipeline</b> — Live CPU / RAM / GPU monitoring</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/library-catalog.png" alt="CineVec Library & Collections" />
      <br />
      <sub><b>Library Catalog &amp; Collections</b> — Filtering, batch tagging, covers &amp; safe purge</sub>
    </td>
  </tr>
</table>

---

## 🚀 Quick Deployment (30 Seconds)

**Zero required environment variables.** Everything runs out of the box with embedded **SQLite**, **Milvus Lite**, **Pure Local Disk Storage (no MinIO required)**, **EmbeddingGemma 2**, and the **3D Cinema UI** (MinIO remains optional via `--profile minio`).

### 🖥️ Desktop Portable App (Windows / macOS Apple Silicon / Linux — Zero Docker)

For desktop users without a NAS or Docker Desktop (pure local SQLite + `LocalNumpyVectorIndex`, identical 3D Cinema UI). Download directly from [GitHub Releases](https://github.com/Chillwinner/Cinevec/releases):
- **Windows (`x64`)**: Download & unzip **`CineVec-Windows-Portable.zip`** from GitHub Releases and double-click **`CineVec.exe`** (all data stays in the portable `data/` folder beside the executable).
- **macOS (`Apple Silicon arm64`)**: Download **`CineVec-macOS-arm64.dmg`**, drag **`CineVec.app`** to Applications (first launch: right-click → Open, or `xattr -cr /Applications/CineVec.app`). User data is stored in `~/Library/Application Support/CineVec/`.
- **Linux (`x64`)**: Download & extract **`CineVec-Linux-x64-Portable.tar.gz`** and run `./launch.sh` (optional `./install-desktop-entry.sh` for app menu integration; falls back to system browser automatically if WebKitGTK is absent).
- Local build command on any platform: `python desktop/build_portable.py`.

### ⚡ Option A: Pre-Built Images via GHCR (Fastest — No Local Build!)

```bash
# 1. Download the prebuilt compose file (or git clone the repo)
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml

# 2. Start everything (CPU / NAS / Mac)
docker compose -f docker-compose.prebuilt.yml up -d
```

**With NVIDIA GPU acceleration** (requires [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html)):

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.gpu.yml

CINEVEC_ENCODER_IMAGE=ghcr.io/chillwinner/cinevec-encoder:latest-gpu \
docker compose -f docker-compose.prebuilt.yml -f docker-compose.gpu.yml up -d
```

### 🛠️ Option B: Build from Source (Docker Compose)

```bash
git clone https://github.com/Chillwinner/Cinevec.git
cd Cinevec

# CPU / Apple Silicon / NAS:
docker compose up -d

# Or with NVIDIA GPU:
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

> 🎉 **Done!** Open **`http://localhost:5174`** in your browser and click **`+ Import`** to drop in your photos or videos.  
> ⏳ *First launch note*: The `encoder` container downloads `google/embeddinggemma-2` (~2 GB) once into the persistent `hf_cache` volume. The Web UI is accessible immediately while the model warms up.

### 🔧 Option C: Swap Any Component (Modular Recipes)

Copy `.env.docker.example` to `.env` **only** when you want to customize:

```bash
cp .env.docker.example .env
```

| Use Case | Set in `.env` | Command |
| :--- | :--- | :--- |
| **Skip MinIO (store on local disk)** | `CINEVEC_STORAGE_BACKEND=local` | `docker compose up -d --no-deps encoder backend web` |
| **Use existing S3 / R2 / OSS** | `CINEVEC_S3_ENDPOINT`, `BUCKET`, `ACCESS_KEY`, `SECRET_KEY` | `docker compose up -d --no-deps encoder backend web` |
| **Offload GPU encoder to another PC** | `CINEVEC_ENCODER_URL=http://<gpu-host>:8001` | `docker compose up -d minio minio-init backend web` |
| **Use standalone Milvus v2 cluster** | `CINEVEC_VECTOR_BACKEND=milvus_rest`, `CINEVEC_VECTOR_URI=http://<milvus>:19530` | `docker compose up -d` |
| **Enable Login Authentication** | `CINEVEC_AUTH_ENABLED=true`, `CINEVEC_JWT_SECRET=<random-secret>` | `docker compose up -d` |

---

## 🧩 Extensible Plugin Marketplace

CineVec Core remains **100% clean, neutral, and self-contained** — external collectors, cloud syncers, bots, and custom media resolvers are installed as **independent plugins**:

- **📥 One-Click Install**: Open **Settings → Plugin Center** to one-click download official open-source plugins directly from GitHub, paste any `registry.json` / `.zip` URL, or upload a local `.zip` bundle.
- **🔌 Zero-Port Native Mounting**: Enabled plugins mount directly into CineVec's topbar, receive a scoped Bearer token for `/api/v1/*`, and store state under `data/plugins/_data/<plugin_id>/`.
- **🧹 Clean Uninstall**: Disable or remove a plugin anytime to instantly unmount its UI — with your choice to keep or clean up imported assets.
- **📡 Open REST API**: Build custom integrations against `/api/v1/*` — see [docs/plugin-api.md](docs/plugin-api.md).

| Official Plugin | Repository | Description |
| :--- | :--- | :--- |
| **CineGram** | [Chillwinner/CineGram](https://github.com/Chillwinner/CineGram) | Telegram group/channel media collector, preview hub, and Bot search (index-only or save local originals) |
| **CineChat** | [Chillwinner/CineChat](https://github.com/Chillwinner/CineChat) | Offline WeChat & QQ chat export and local cache media importer with timeline browsing & context |
| **CineAlist** | [Chillwinner/CineAlist](https://github.com/Chillwinner/CineAlist) | OpenList & Alist V3 cloud-drive media browser, recursive importer, and live playback resolver |

---

## 🧱 Lego-Block Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                   React 19 + Three.js 3D Cinema UI                   │
│       3D Corridor · Filmstrip Grid · 96vw Screening Room · HUD       │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ HTTP / REST
┌──────────────────────────────────▼───────────────────────────────────┐
│                    CineVec Core (FastAPI · Python)                   │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────────────────┐  │
│  │ SQLite Meta  │  │ Dual-Lane Worker │  │ Plugin Host & /api/v1  │  │
│  │ & Face Graph │  │ FFmpeg + Embed   │  │ Zero-Port Marketplace  │  │
│  └──────────────┘  └────────┬─────────┘  └────────────────────────┘  │
└─────────────────────────────┼────────────────────────────────────────┘
         ┌────────────────────┼────────────────────┐
         ▼                    ▼                    ▼
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐
│  Milvus Lite    │  │  MinIO / S3 /   │  │   EmbeddingGemma 2      │
│  (or Milvus v2) │  │  Local Disk     │  │   (Isolated HTTP GPU /  │
│  768-d Vectors  │  │  Previews/Media │  │    CPU Encoder Service) │
└─────────────────┘  └─────────────────┘  └─────────────────────────┘
```

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+V` | Paste an image from clipboard anywhere to run Image-to-Frame search |
| `Alt+B` | Toggle **Safe Blur** privacy shield (hover cards to preview) |
| `Alt+P` | Toggle **Quick Hide** privacy overlay (pauses media) |
| `?` | Open global keyboard shortcuts cheat sheet |
| `D` / `\` | Toggle Screening Room `Details` inspector drawer |
| `T` / `F` | Toggle Theater / Fullscreen mode in Screening Room |
| `,` / `.` | Step backward / forward one video frame while paused |
| `[` / `]` | Previous / Next result inside Screening Room |

---

## ⚙️ Realistic Memory Usage & Intel N100 Estimates

CineVec is built for **lightweight home self-hosting**. By default it stores files directly on local disk (**no MinIO**) and loads only the **text + vision** towers (`EMBED_DISABLE_AUDIO=true`), fitting comfortably on a 4 GB RAM soft-router or home NAS:

### 1. Normal Memory Footprint

| Component | Typical RAM | Disk | Notes |
| :--- | :--- | :--- | :--- |
| **CineVec Core** (API + Milvus Lite + Local Disk + Web) | **~180–300 MB** | 5 GB+ | No MinIO overhead; runs 24/7 effortlessly on an N100 mini PC or NAS. |
| **Encoder** (`google/embeddinggemma-2`, text + image only) | **~1.2–1.6 GB** (or 2–3 GB VRAM) | ~2 GB cache | Whole stack uses **~1.5–1.9 GB RAM** together, or offload the encoder to a desktop GPU so the NAS only uses ~250 MB. |

### 2. Estimated Speed on Common Hardware (Intel N100 vs Entry GPU)

| Task | Intel N100 (4-core CPU) | Entry GPU (e.g. RTX 3060 / 4060) | Notes |
| :--- | :--- | :--- | :--- |
| **Import 100 photos** | **~15–25s** | **~2–4s** | Background async queue |
| **Import 10-min video** (adaptive ~100 frames) | **~20–40s** | **~5–10s** | Parallel FFmpeg sampling + batched inference |
| **Import 1–2h movie** (adaptive cap 360 frames) | **~1.5–2.5 min** | **~15–30s** | Adaptive interval capped at 360 frames to stay lean |
| **Semantic / Plot / Keyword search** | **0.1–0.3s** | **< 0.1s** | Instant across thousands of media items |

**Why `google/embeddinggemma-2`?**
1. **100+ Languages in One 768-d Space** — Search in English, Chinese, Japanese, Korean, or Spanish seamlessly.
2. **Full-Frame Vision** — Passes uncropped widescreen frames directly to the vision encoder.
3. **Lean Footprint** — Audio tower disabled by default (`~300M` params saved) while keeping sharp visual-semantic accuracy.
4. **Apache 2.0 & Precision Guard** — Enforces `bfloat16` on supported CUDA GPUs or `float32` on CPU (preventing fp16 overflow).

---

## 💻 Local Development (Without Docker)

```bash
# 1. Encoder (Python 3.11+)
cd encoder && python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn server:app --host 127.0.0.1 --port 8001

# 2. Backend
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8008

# 3. Frontend (Node 20+)
cd web && npm install && npm run dev
```

---

## 📝 Changelog

### 2027/01/01 (`v1.9`)
- **Slim Beginner-Ready Windows Portable Desktop Edition (~101 MB)**:
  - Added a mandatory **Two-Model First-Run Setup Gate** with prominent warnings **not to swap vector models after indexing** plus a benchmark-backed model recommendation guide (minimum baseline: `EmbeddingGemma 2`);
  - **1. Multimodal Vector Model (2 clean choices)**: (a) **Cloud API Key (0 download, 0 MB local model RAM)** with 7 presets (Global first, CN below) — **Google Gemini (`gemini-embedding-2`), Voyage AI (`voyage-multimodal-3.5`), OpenRouter (`cohere/embed-v4`), Jina AI (`jina-clip-v2`), Custom OpenAI-Compatible / HuggingFace, Aliyun DashScope (`qwen3-vl-embedding`), and Volcengine Ark (`doubao-embedding-vision`)**; (b) **Self-Hosted Encoder Server** (default `http://127.0.0.1:8081`, e.g. `EmbeddingGemma 2`);
  - **2. Independent Face Recognition Toggle**: Clearly exposes the separate local InsightFace `buffalo_sc` (~15 MB) model so users can enable or disable face clustering on first launch.

### 2026/12/30 (`v1.8`)
- **Windows Portable Desktop Edition (`CineVec.exe`, Zero Docker)**:
  - Added `desktop/cinevec_desktop.py` and `desktop/build_portable.py` using native Edge WebView2 with Windows 10/11 immersive dark titlebar and graceful shutdown on window close;
  - Added zero-daemon **`LocalNumpyVectorIndex`** (`CINEVEC_VECTOR_BACKEND=local_numpy`, SQLite + NumPy exact cosine search) and single-process SPA static serving (`CINEVEC_STATIC_DIR`) so the portable bundle runs natively on Windows without Docker or Milvus daemons;
  - Added `.github/workflows/desktop-windows.yml` to automatically build and smoke-test `CineVec-Windows-Portable.zip`.
- **Dark-Gold Tactile Polish**: Added ultra-thin custom dark-gold scrollbars, warm gold text selection, and subtle specular glass hairlines on panels, modals, and the search dock.

### 2026/12/24 (`v1.7`)
- **Pure Local Disk Storage by Default (No MinIO)**: Stores media and covers directly in `data/store` by default (MinIO moved to optional `--profile minio`); switched media streaming to chunked reads to minimize RSS and prevent OOM.
- **Source-Health Verification & Full Recycle Bin**: Added on-demand dead-source verification for CineAlist, CineGram, and external S3 sources while strictly protecting local originals (`origin="hosted"`); added Library batch delete bar, permanent delete, and empty recycle bin.
- **GitHub One-Click Plugin Center**: Built-in official catalog for CineGram, CineChat, and CineAlist with one-click GitHub download/update alongside registry URL / `.zip` link paste and local `.zip` upload.
- **Read-Only S3 Protocol Import & Expanded Keyword Search**: Added dedicated S3 protocol data import in Settings; expanded keyword search to match series, fuzzy codes, and custom attributes, and replaced the native `<datalist>` with a styled Dark-Gold tag bar.
- **Layered Refactoring & Memory Leak Fixes**: Split backend `api.py` into 9 domain routers, modularized large frontend pages, fixed backend/frontend memory and handle leaks, and added `CONTRIBUTING.md`, `.editorconfig`, PR template, and CI workflow.

### 2026/12/24 (`v1.6`)
- **OpenList / Alist Cloud-Drive Workspace (`CineAlist`)**: Full `clouddrive` plugin workspace supporting both OpenList and Alist V3 — 1-box URL connect, sidebar mounts & shortcuts, recursive subfolder scan, By-Folder / By-Month grouping, dual storage mode (`Index Only` vs `Save Originals`), cached thumbnail downscaling, and live `/p/` playback resolution.
- **Live 4-Stage Plugin Transfer Console**: Added `PluginImportPipeline` (4-column interactive stage deck + per-file speed/progress inspector + collapsible logs) for both CineAlist and CineGram, backed by `pipeline` NDJSON streaming in `plugin_host_service.py`.
- **Screening Room Space-Saver Bar**: Moved the space-saver preview overlay to a non-blocking bottom bar and removed background dimming so preview images and video covers remain clearly visible.

### 2026/12/23 (`v1.5`)
- **3D Semantic Galaxy**: Added a new `Galaxy` view on the homepage powered by lightweight PCA projection of existing vectors. Hover any card to illuminate related items and golden constellation lines; highlights search hits automatically.
- **Local Watched Folders**: Monitor local folders under **Settings → Watched Folders** to auto-sync added and deleted files with zero-copy playback (original files are never touched).
- **Custom Player & Cleaner UI**: Replaced the native video control bar with a dark-gold scrubber featuring hover thumbnail previews and hit/bookmark ticks; streamlined the Screening Room top bar & details panel (`Basic` / `More`), grouped Settings into tabs, and moved Library filters into a collapsible drawer.
- **Search & Library Upgrades**: Added drag-to-crop visual search, `Exact Code` match boosting, Smart Collections, Highlight Clips wall, variant stacking, Tag Manager, People pagination, `Ctrl+K` quick palette, and read-only SQLite WAL concurrency.
- **Plugin Host Enhancement**: Automatically passes `CINEVEC_FFMPEG_PATH` to plugins so plugins like CineChat can generate video thumbnails without requiring a separate system FFmpeg install.

### 2026/12/22 (`v1.4`)
- **Semantic Plot / Synopsis Search (`[All | Visual | Plot]`)**: Reuses `google/embeddinggemma-2` with zero extra model overhead to index `description`, `series`, `attributes`, `tags`, and `people` into an isolated Milvus `meta` collection. Supports dual-path RRF fusion, live millisecond re-indexing on edits (deletes old plot vectors and inserts new ones without re-extracting frames), and `POST /api/meta/backfill`.
- **Extended Universal Import API**: Added `series`, `attributes` (arbitrary key-value metadata), `is_private`, `is_favorite`, and `people[].avatar_base64` to `POST /api/v1/imports` and `PATCH /api/v1/assets/{id}`.
- **Zero-Loss Import Speedup (~3x Faster) & Adaptive Long-Video Sampling**: Added 4-way parallel segmented FFmpeg frame extraction, true batched GPU image encoding (`/api/v1/embed/images`), single-transaction SQLite vector association, and a new **Adaptive Sampling** preset (`≤15m: 5s/f`, `15–45m: 10s/f`, `>45m: 15s/f`, capped at 360 frames).
- **Full-Site Dark-Gold Cinema UI Polish**: Eliminated route-switch black flashes, replaced all native `<select>` menus with rounded frosted-glass `<CinemaSelect />`, upgraded all modals (Settings, Guide, About, Screening Room, Plugin drawers) to unified `20px` rounded glass cards with smooth motion, and added sliding pill transitions in CineChat.

### 2026/12/21 (`v1.3`)
- Added **CineChat** plugin (`archive` workspace) for offline WeChat & QQ media importing with native folder picker and per-platform directory memory, plus one-click `Save Originals` toolbar toggle.

---

## 🤝 Community & Acknowledgments

[![LINUX DO](https://img.shields.io/badge/Community-LINUX_DO-111827?style=flat-square)](https://linux.do/)

This project endorses and supports the open-source sharing spirit of the [**LINUX DO**](https://linux.do/) community. Special thanks to the [LINUX DO](https://linux.do/) community for providing an open, friendly, and technical platform for developers to share and exchange ideas.

---

## 📄 License

Released under the [MIT License](LICENSE). Open source for personal and self-hosted use — star ⭐ the repository if CineVec helps organize your media library!
