<div align="center">

<img src="docs/assets/cinevec-logo.png" alt="CineVec" width="96" height="96" />

# CineVec

### 自建家庭影音库多模态搜索引擎 · 3D 影院界面 · 可扩展插件市场

**告别在 `VID_20240819_final_FINAL2.mp4` 里大海捞针。**  
用自然语言描述画面（支持 100+ 种语言）、按 `Ctrl+V` 直接粘贴截图，或结合人物与视觉语义联合检索 —— **CineVec** 精准定位到视频里的**具体那一秒**，并在 WebGL 3D 影院放映室里一键跳帧播放。

🌐 [English](README.md) · **简体中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

[![GitHub Stars](https://img.shields.io/github/stars/Chillwinner/Cinevec?style=for-the-badge&logo=github&color=D4A853)](https://github.com/Chillwinner/Cinevec/stargazers)
[![Docker Publish](https://img.shields.io/github/actions/workflow/status/Chillwinner/Cinevec/docker-publish.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=GHCR%20Build)](https://github.com/Chillwinner/Cinevec/actions)
[![EmbeddingGemma 2](https://img.shields.io/badge/Embedding-Gemma%202%20(768d)-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev/)
[![Milvus Lite / v2](https://img.shields.io/badge/Vector%20DB-Milvus%20Lite%20%2F%20v2-00A1EA?style=for-the-badge)](https://milvus.io/)
[![React + Three.js](https://img.shields.io/badge/UI-React%2019%20%2B%20Three.js-111111?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)

<p align="center">
  <a href="https://gundyr.com/cinevec/"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-3D%20%E5%BD%B1%E9%99%A2%E5%8F%AA%E8%AF%BB%E6%BC%94%E7%A4%BA-D4A853?style=for-the-badge&logo=googlechrome&logoColor=white" alt="在线体验 CineVec" height="36" /></a>
  &nbsp;&nbsp;
  <a href="https://github.com/Chillwinner/Cinevec/releases"><img src="https://img.shields.io/badge/Windows%20%E4%BE%BF%E6%90%BA%E7%89%88-%E4%B8%8B%E8%BD%BD%20CineVec.exe-1B1B1E?style=for-the-badge&logo=windows&logoColor=D4A853" alt="下载 Windows 便携版 CineVec.exe" height="36" /></a>
</p>
<sub>免部署只读演示（<b>EmbeddingGemma 2</b> + 开源/公有领域素材） · 其他桌面版：<a href="https://github.com/Chillwinner/Cinevec/releases">macOS (arm64)</a> · <a href="https://github.com/Chillwinner/Cinevec/releases">Linux (x64)</a> · <a href="#-30-秒快速部署">Docker 部署</a></sub>

[🚀 30 秒部署](#-30-秒快速部署) • [✨ 核心功能](#-核心功能) • [🖼️ 界面预览](#️-界面预览) • [🧩 插件市场](#-可扩展插件市场) • [🧱 系统架构](#-乐高积木式架构) • [⌨️ 快捷键](#️-常用快捷键) • [⚙️ 硬件需求](#️-推荐配置与-embeddinggemma-2)

<br />

<img src="docs/assets/demo.gif" alt="CineVec 3D 影院语义搜索与视频精准跳帧演示" width="100%" />

<sub><i>真实界面录制：3D 影院自然语言检索、滑动浏览多个命中结果、视频精准定位至 <code>00:05</code> 帧并点击直接跳帧播放。</i></sub>

</div>

---

## ✨ 核心功能

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 3D WebGL 影院 &amp; 胶片网格</h3>
      <p>在硬件加速的 <b>3D 弧形影院走廊</b> 丝滑滑动浏览结果，或一键切至 <b>4 列 / 6 列胶片网格</b>，卡片右上角自带视频时长徽章，<b>鼠标悬停左右滑动即可实时预览视频关键帧</b>。</p>
    </td>
    <td width="50%" valign="top">
      <h3>⏱️ 视频帧级精准定位 &amp; 一键跳帧</h3>
      <p>查视频直接命中<b>精确时间戳</b>（如 <code>00:05</code>），图片则干净展示不带多余时间码。点击任意结果即可在 <b>96vw 影院放映室</b> 从命中那一秒起播。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 四大检索模式 + 多人物混合筛选</h3>
      <p>支持<b>多语言语义搜索</b>（100+ 语言）、<b>以图搜帧</b>（拖拽或 <code>Ctrl+V</code>）、<b>本地人脸聚类</b>（多人物并集 / 交集 / 排除 + 语义联合搜索）以及极速<b>标签/文件名检索</b>。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎞️ 影院级放映室（Screening Room）</h3>
      <p>可折叠 <code>Details</code> 详情抽屉（<code>D</code>）、剧场（<code>T</code>）/ 全屏（<code>F</code>）、逐帧步进（<code>,</code> / <code>.</code>）、倍速与音量记忆、断点续播、收藏夹，以及<b>暂停定格三合一</b>（找相似 / 设封面 / 存 PNG）。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 内置可扩展插件市场</h3>
      <p>在 <b>设置 → 插件中心</b> 粘贴任意 GitHub <code>registry.json</code> 链接或上传本地 <code>.zip</code> 即可一键安装。零额外端口、隔离持久化数据目录、热挂载顶部导航栏、一键无痕卸载。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ 一键隐私保护 &amp; 零留存模式</h3>
      <p>一键开启<b>隐私模糊护盾</b>（<code>Alt+B</code>，悬停局部预览）与<b>快速隐藏</b>（<code>Alt+P</code>，自动暂停播放）。可选<b>零留存模式</b>，仅存轻量预览图与向量，不重复复制数 TB 源文件。</p>
    </td>
  </tr>
</table>

---

## 🖼️ 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-forest.png" alt="CineVec 3D 影院语义搜索" />
      <br />
      <sub><b>3D 影院语义搜索</b> — 自然语言跨模态检索与余弦相似度排序</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-dog.png" alt="CineVec 96vw 影院放映室与关键帧时间轴" />
      <br />
      <sub><b>96vw 影院放映室 &amp; 关键帧时间轴</b> — 精准跳至命中帧（<code>TC 00:05.0</code>）并展开右侧详情抽屉</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/activity-pipeline.png" alt="CineVec 硬件监控仪表盘" />
      <br />
      <sub><b>硬件遥测与四阶段流水线</b> — 实时 CPU / 内存 / GPU 状态监控</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/library-catalog.png" alt="CineVec 资料库与收藏夹" />
      <br />
      <sub><b>资料库与收藏夹管理</b> — 筛选、批量打标签、自定义封面与安全清理</sub>
    </td>
  </tr>
</table>

---

## 🚀 30 秒快速部署

**0 必填环境变量，开箱即用。** 默认内置 **SQLite + Milvus Lite + 纯本地磁盘存储（免 MinIO）+ EmbeddingGemma 2 + 3D 影院前端**（如需 MinIO 可加 `--profile minio` 启用）。

### 🖥️ 桌面便携版（Windows / macOS Apple Silicon / Linux，免 Docker）

适合没有 NAS / 软路由、不想折腾 Docker 的桌面端用户（内置 SQLite + `LocalNumpyVectorIndex`，与 Web 端一致的 3D 影院界面），前往 [GitHub Releases](https://github.com/Chillwinner/Cinevec/releases) 下载：
- **Windows (`x64`)**：从 GitHub Releases 下载 **`CineVec-Windows-Portable.zip`** 解压，双击 **`CineVec.exe`** 即用（所有数据存放在同级 `data/` 目录，拷走即可完整备份）。
- **macOS (`Apple Silicon arm64`)**：下载 **`CineVec-macOS-arm64.dmg`**，将 **`CineVec.app`** 拖入应用程序目录（首次打开请右键选择“打开”，或执行一次 `xattr -cr /Applications/CineVec.app`）；数据默认存放在 `~/Library/Application Support/CineVec/`。
- **Linux (`x64`)**：下载 **`CineVec-Linux-x64-Portable.tar.gz`** 解压后运行 `./launch.sh`（可选运行 `./install-desktop-entry.sh` 创建桌面菜单图标；若系统未安装 WebKitGTK 会自动回退到系统浏览器运行）。
- 本机源码打包命令：`python desktop/build_portable.py`。

### ⚡ 方式一：直接拉取 GHCR 预构建镜像（最快，免本地编译！）

```bash
# 1. 下载预构建编排文件（或直接 git clone 仓库）
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml

# 2. 一键启动（CPU / NAS / Mac 通用）
docker compose -f docker-compose.prebuilt.yml up -d
```

**NVIDIA 显卡 GPU 加速启动**（需已安装 NVIDIA Container Toolkit）：

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.gpu.yml

CINEVEC_ENCODER_IMAGE=ghcr.io/chillwinner/cinevec-encoder:latest-gpu \
docker compose -f docker-compose.prebuilt.yml -f docker-compose.gpu.yml up -d
```

### 🛠️ 方式二：从源码本地编译启动（Docker Compose）

```bash
git clone https://github.com/Chillwinner/Cinevec.git
cd Cinevec

# CPU / Apple Silicon / NAS：
docker compose up -d

# 或 NVIDIA GPU 加速：
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

> 🎉 **启动完成！** 浏览器打开 **`http://localhost:5174`**，点击底部 **`+ Import`** 即可拖入本地照片或视频自动索引。  
> ⏳ *首次启动说明*：`encoder` 容器首次启动会自动下载 `google/embeddinggemma-2`（约 2 GB）并缓存到 `hf_cache` 持久化卷；模型预热期间 Web 前端立即可打开访问。

### 🔧 方式三：按需自由拼装替换任意组件

仅在需要自定义时复制 `.env.docker.example` 为 `.env`：

```bash
cp .env.docker.example .env
```

| 使用场景 | 在 `.env` 中设置 | 启动命令 |
| :--- | :--- | :--- |
| **免 MinIO（直接存本地硬盘）** | `CINEVEC_STORAGE_BACKEND=local` | `docker compose up -d --no-deps encoder backend web` |
| **接入已有 S3 / R2 / 阿里云 OSS** | 填写 `CINEVEC_S3_ENDPOINT` / `BUCKET` / `ACCESS_KEY` / `SECRET_KEY` | `docker compose up -d --no-deps encoder backend web` |
| **模型外置到另一台显卡机 / Mac** | `CINEVEC_ENCODER_URL=http://<显卡机IP>:8001` | `docker compose up -d minio minio-init backend web` |
| **切换至独立 Milvus v2 集群** | `CINEVEC_VECTOR_BACKEND=milvus_rest`, `CINEVEC_VECTOR_URI=http://<milvus>:19530` | `docker compose up -d` |
| **开启账号密码登录保护** | `CINEVEC_AUTH_ENABLED=true`, `CINEVEC_JWT_SECRET=<随机密钥>` | `docker compose up -d` |

---

## 🧩 可扩展插件市场

CineVec 本体保持 **100% 纯净、轻量化、无绑定外部源** —— 所有第三方采集工具、云盘同步器、机器人与自定义解析器均作为**独立插件**按需扩展：

- **📥 一键安装**：进入 **设置 → 插件中心**，可直接从 GitHub 一键下载以下官方开源插件，也支持粘贴 `registry.json` / `.zip` 链接或上传本地 `.zip` 包。
- **🔌 零端口原生融合**：启用后的插件自动挂载到顶栏导航，自动获得隔离的 `/api/v1/*` 令牌，数据独立保存在 `data/plugins/_data/<plugin_id>/`。
- **🧹 一键无痕卸载**：停用或卸载插件后导航入口立即消失，可自由选择保留或一并清理该插件导入的资产。
- **📡 开放 REST API**：支持开发者基于 `/api/v1/*` 构建任意扩展，详见 [docs/plugin-api.md](docs/plugin-api.md)。

| 官方开源插件 | 仓库地址 | 功能说明 |
| :--- | :--- | :--- |
| **CineGram** | [Chillwinner/CineGram](https://github.com/Chillwinner/CineGram) | Telegram 群组/频道媒体浏览采集、预览与 Bot 搜片（可选仅建索引或保存本地原片） |
| **CineChat** | [Chillwinner/CineChat](https://github.com/Chillwinner/CineChat) | 微信 / QQ 本地聊天记录与缓存图片视频离线导入，按时间线浏览并保留聊天上下文 |
| **CineAlist** | [Chillwinner/CineAlist](https://github.com/Chillwinner/CineAlist) | OpenList / Alist V3 网盘媒体浏览、递归扫描导入与在线预览播放 |

---

## 🧱 乐高积木式架构

```
┌──────────────────────────────────────────────────────────────────────┐
│                   React 19 + Three.js 3D 影院前端                     │
│        3D 影院走廊 · 胶片网格 · 96vw 影院放映室 · 5 语种 HUD          │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ HTTP / REST
┌──────────────────────────────────▼───────────────────────────────────┐
│                    CineVec 核心后端 (FastAPI · Python)               │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────────────────┐  │
│  │ SQLite 元数据 │  │ 双通道并发 Worker │  │ 插件宿主 & /api/v1 API │  │
│  │ 与人脸图谱    │  │ FFmpeg + 向量化   │  │ 零端口内置插件市场      │  │
│  └──────────────┘  └────────┬─────────┘  └────────────────────────┘  │
└─────────────────────────────┼────────────────────────────────────────┘
         ┌────────────────────┼────────────────────┐
         ▼                    ▼                    ▼
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐
│  Milvus Lite    │  │  MinIO / S3 /   │  │   EmbeddingGemma 2      │
│  (或 Milvus v2) │  │  本地磁盘存储    │  │   (独立 HTTP GPU / CPU  │
│  768 维向量检索  │  │  预览帧与媒体    │  │    多模态编码微服务)     │
└─────────────────┘  └─────────────────┘  └─────────────────────────┘
```

---

## ⌨️ 常用快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Ctrl+V` | 全局剪贴板贴图，立刻以图搜帧 |
| `Alt+B` | 开启 / 关闭 **隐私模糊护盾**（悬停卡片局部预览） |
| `Alt+P` | 开启 / 关闭 **快速隐藏** 遮罩界面（自动暂停媒体） |
| `?` | 打开全局快捷键速查弹窗 |
| `D` / `\` | 在放映室展开 / 收起右侧 `Details` 详情面板 |
| `T` / `F` | 放映室切换剧场模式 / 全屏模式 |
| `,` / `.` | 暂停视频时向前 / 向后逐帧步进 |
| `[` / `]` | 在放映室无缝切换上一条 / 下一条结果 |

---

## ⚙️ 实际内存占用与软路由（N100）耗时预估

核心本体与编码模型完全解耦，默认纯本地存储（**不启动 MinIO**），编码器仅加载**文字 + 图像**双模态（默认关闭音频塔 `EMBED_DISABLE_AUDIO=true`），常见 4 GB 内存的软路由或入门 NAS 都能轻松运行：

### 1. 正常使用内存占用

| 组件 | 常驻内存 | 磁盘空间 | 说明 |
| :--- | :--- | :--- | :--- |
| **CineVec 本体**（后端 + Milvus Lite + 纯本地存储 + Web） | **约 180–300 MB** | 5 GB+ | 无 MinIO 开销，软路由 / NAS / 小鸡 24 小时常驻几乎无感。 |
| **编码模型**（`google/embeddinggemma-2`，仅文字+图片） | **约 1.2–1.6 GB**（或 2–3 GB 显存 GPU） | ~2 GB 缓存 | 整套同机运行正常约 **1.5–1.9 GB 内存**；也可外置到平时用的电脑/显卡机，软路由只跑 ~250 MB 本体。 |

### 2. 常见软路由（Intel N100 4 核 CPU）导入与检索预估耗时

| 操作场景 | Intel N100（纯 CPU） | 入门显卡（如 RTX 3060 / 4060） | 备注 |
| :--- | :--- | :--- | :--- |
| **100 张图片导入建索引** | 约 **15–25 秒** | 约 **2–4 秒** | 后台异步排队，不影响前台浏览 |
| **10 分钟短视频导入**（自适应 ~100 帧） | 约 **20–40 秒** | 约 **5–10 秒** | FFmpeg 并发抽帧 + 批量推理 |
| **1–2 小时电影长片导入**（自适应上限 360 帧） | 约 **1.5–2.5 分钟** | 约 **15–30 秒** | 长片自动放宽抽帧间隔并封顶 360 帧，不爆内存 |
| **语义 / 剧情 / 关键词检索** | **0.1–0.3 秒** | **< 0.1 秒** | 千级/万级资源库均毫秒级返回 |

---

## 📝 更新日志

### 2027/01/01（`v1.9`）
- **Windows 便携版全面升级为新手「打开即用」版本（瘦身至 ~101 MB）**：
  - 首次打开自动弹出**双模型必做初始化门禁**（未完成接入前锁定不可跳过），并醒目提示**「选定向量模型建库后请勿随意更换，否则旧索引将失效」**，同时给出基于多模态检索排名的推荐梯队（最低建议达到 `EmbeddingGemma 2` 量级）；
  - **一、多模态向量模型 2 选 1**：① **云端 API Key（推荐 · 0 下载 / 0 本地内存）**，海外置顶、国内在下，内置 **Google Gemini (`gemini-embedding-2`)、Voyage AI (`voyage-multimodal-3.5`)、OpenRouter (`cohere/embed-v4`)、Jina AI (`jina-clip-v2`)、自定义 OpenAI 兼容/HuggingFace、阿里云百炼 (`qwen3-vl-embedding`)、火山方舟 (`doubao-embedding-vision`)** 7 大平台预设；② **连接自建编码服务（默认 `8081` 端口，如 `EmbeddingGemma 2`）**；
  - **二、人脸识别模型独立开关**：明确展示第二套本地轻模型（`InsightFace buffalo_sc`，约 15 MB），不需要按脸搜人可直接关闭省内存。

### 2026/12/30（`v1.8`）
- **新增 Windows 绿色便携桌面版（免 Docker，双击 `CineVec.exe` 即用）**：
  - 新增 `desktop/cinevec_desktop.py` 与一键打包脚本 `desktop/build_portable.py`，基于 Edge WebView2 + Windows 10/11 原生深色标题栏封装，与 Web 端共享同一套 3D 影院界面，关闭窗口自动优雅退出后端与插件守护进程、零进程残留；
  - 新增免外部进程的便携本地向量库驱动 **`LocalNumpyVectorIndex`**（`CINEVEC_VECTOR_BACKEND=local_numpy`，SQLite + NumPy 精确余弦检索，彻底摆脱 Windows 原生环境对 Milvus 守护进程的依赖），并支持 FastAPI 单进程直出前端 SPA（`CINEVEC_STATIC_DIR`）；
  - 新增 `.github/workflows/desktop-windows.yml`，支持自动编译并冒烟验证 `CineVec-Windows-Portable.zip`。
- **Web 与桌面端暗金质感微调**：补齐自定义细暗金滚动条、暖金选区高亮与面板/搜索栏顶部微高光层次，消除桌面 WebView2 原生浅灰滚动条违和感。

### 2026/12/24（`v1.7`）
- **默认存储切换为纯本地磁盘（免 MinIO）**：默认媒体与封面直接落盘至 `data/store`，MinIO 移入可选 `--profile minio`；全链路视频播放与缩略图改为分块流式响应，大幅降低常驻内存与 OOM 风险。
- **失效来源体检与回收站完善**：新增「检测失效来源」体检（支持 CineAlist / CineGram / 外接 S3，严格保护已存本地原片 `origin="hosted"` 不被误删）；资料库补齐多选浮动操作栏删除、回收站彻底删除与一键清空。
- **插件中心内置 GitHub 一键下载**：直接对接 CineGram、CineChat、CineAlist 官方开源仓库，支持一键下载/更新，同时保留粘贴 `registry.json` / `.zip` 链接与本地上传。
- **设置页新增只读 S3 协议导入 & 关键词搜索增强**：设置页拆分「默认本地存储」与「S3 协议数据源导入」（支持直达桶目录浏览导入与只读增量扫描）；关键词搜索新增系列名、模糊编号与自定义属性匹配，并修复热门标签浮层样式与偏移。
- **代码分层解耦与内存修复**：后端单体 `api.py` 拆分为 9 个独立业务路由模块，前端三大页面抽离独立子模块，修复多项前后端内存/句柄泄漏，并补齐 `CONTRIBUTING.md` 与 PR CI 规范。

### 2026/12/24（`v1.6`）
- **OpenList / Alist 网盘工作区（`CineAlist`）**：新增完整 `clouddrive` 插件工作区，同时兼容 OpenList 与 Alist V3 —— 单框粘贴地址自动识别、左侧网盘挂载与快捷收藏、扫描子目录、按文件夹/按月份分组、双保存模式（仅建索引 / 保存原片到本地）、代理缩略图缩放缓存与 `/p/` 站内直播解析。
- **插件 4 阶段实时导入传输台**：为 CineAlist 与 CineGram 新增 `PluginImportPipeline`（4 列交互阶段卡片 + 单文件实时进度/速率检查器 + 可折叠日志），由后端 `plugin_host_service.py` 的 `pipeline` NDJSON 流驱动。
- **放映室省空间提示条优化**：将省空间提示条从画面正中移至底部非遮挡横栏并移除背景压暗，预览图片和视频封面不再被遮挡。

### 2026/12/23（`v1.5`）
- **新增 3D 语义星海**：首页切换「星海」即可把库内已有向量投影成 3D 星云，悬停点亮相关画面与金色引力星轨，搜索后自动高亮命中结果，低配机照样流畅。
- **新增本地文件夹自动同步**：在「设置 → 本地文件夹同步」中添加目录后，自动同步文件新增与删除，零拷贝直连播放、不改动原文件。
- **播放器与界面精简**：视频进度条换成自定义暗金控制条，悬停直接预览缩略图并标记命中点/书签；播放页顶栏和右侧详情栏分「基础 / 更多」精简收纳；设置页改为分类 Tab；资料库常用分组放明面、筛选收进抽屉，并统一梳理了全站中文文案。
- **搜索与整理增强**：支持框选搜图、编号精准匹配、智能分组、精彩片段、多版本折叠、标签管理、人物页分页与一键隐藏单次人脸、`Ctrl+K` 快捷搜索，以及 SQLite 读写并发优化。
- **插件宿主增强**：自动向插件注入 `CINEVEC_FFMPEG_PATH`，方便插件直接复用内置 FFmpeg 生成视频缩略图。

### 2026/12/22（`v1.4`）
- **新增按剧情/简介语义查询（`[综合 | 画面 | 剧情]`）**：零新增模型，100% 复用 `google/embeddinggemma-2` 将剧情简介、系列、属性、标签与人物写入独立 `meta` 向量集合；支持双路 RRF 融合排序、编辑剧情后毫秒级**删旧导新**重算（无需重抽帧），以及 `POST /api/meta/backfill` 存量补全。
- **补全开放导入 API 通用字段**：`POST /api/v1/imports` 与 `PATCH /api/v1/assets/{id}` 新增 `series`（系列）、`attributes`（通用键值扩展属性）、`is_private` / `is_favorite` 以及 `people[].avatar_base64`（一步传人物头像与姓名）。
- **导入流程零损提速约 3 倍 + 长片自适应抽帧**：上线 FFmpeg 4 路并发分段抽帧、GPU 批量图像推理（`/api/v1/embed/images`）、SQLite 单事务批量关联写库，并新增 **长片自适应采样** 模式（≤15 分每 5 秒、15–45 分每 10 秒、>45 分每 15 秒上限 360 帧）。
- **全站暗金影院 UI 深度精修与动效升级**：彻底消除切页黑屏闪烁，封装全局暗金圆角毛玻璃下拉框 `<CinemaSelect />` 消灭原生直角下拉框，统一全站弹窗为 `20px` 大圆角磨砂卡片与充裕内边距，升级 CineChat 微信/QQ 丝滑滑动药丸切换。

### 2026/12/21（`v1.3`）
- 新增离线微信 / QQ 插件 **CineChat**（`archive` 工作区、系统原生文件夹选择器、双平台目录记忆）及工具栏一键「保留原文件到库」开关。

---

## 🤝 社区与致谢

[![LINUX DO](https://img.shields.io/badge/Community-LINUX_DO-111827?style=flat-square)](https://linux.do/)

本项目认可并支持 [**LINUX DO**](https://linux.do/) 社区的开源分享精神，感谢 [LINUX DO 社区](https://linux.do/) 为开发者提供真诚、友善、专业的技术交流与开源展示平台。

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源。欢迎自部署、二次开发与编写社区插件 —— 如果 CineVec 帮你轻松管理了影音库，欢迎点一颗 ⭐ Star！
