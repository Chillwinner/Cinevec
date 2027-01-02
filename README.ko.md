<div align="center">

<img src="docs/assets/cinevec-logo.png" alt="CineVec" width="96" height="96" />

# CineVec

### 셀프호스팅 홈 미디어 검색 엔진 · 3D 시네마 UI · 확장형 플러그인 마켓플레이스

**`VID_20240819_final_FINAL2.mp4`에서 5초짜리 장면을 찾느라 타임라인을 헤매지 마세요.**  
자연어로 장면을 입력하거나 `Ctrl+V`로 스크린샷을 붙여넣고 인물과 시각적 설명을 조합하면, **CineVec**이 영상 속 **정확한 타임스탬프**를 찾아 WebGL 3D 시네마에서 바로 해당 프레임으로 점프합니다.

🌐 [English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md)

[![GitHub Stars](https://img.shields.io/github/stars/Chillwinner/Cinevec?style=for-the-badge&logo=github&color=D4A853)](https://github.com/Chillwinner/Cinevec/stargazers)
[![Docker Publish](https://img.shields.io/github/actions/workflow/status/Chillwinner/Cinevec/docker-publish.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=GHCR%20Build)](https://github.com/Chillwinner/Cinevec/actions)
[![EmbeddingGemma 2](https://img.shields.io/badge/Embedding-Gemma%202%20(768d)-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev/)
[![Milvus Lite / v2](https://img.shields.io/badge/Vector%20DB-Milvus%20Lite%20%2F%20v2-00A1EA?style=for-the-badge)](https://milvus.io/)
[![React + Three.js](https://img.shields.io/badge/UI-React%2019%20%2B%20Three.js-111111?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)

<p align="center">
  <a href="https://gundyr.com/cinevec/"><img src="https://img.shields.io/badge/%EC%98%A8%EB%9D%BC%EC%9D%B8%20%EB%8D%B0%EB%AA%A8-3D%20%EC%8B%9C%EB%84%A4%EB%A7%88%20%EC%B2%B4%ED%97%98-D4A853?style=for-the-badge&logo=googlechrome&logoColor=white" alt="온라인 데모 체험" height="36" /></a>
  &nbsp;&nbsp;
  <a href="https://github.com/Chillwinner/Cinevec/releases"><img src="https://img.shields.io/badge/Windows%20%ED%8F%AC%ED%84%B0%EB%B8%94-CineVec.exe-1B1B1E?style=for-the-badge&logo=windows&logoColor=D4A853" alt="Windows 포터블 다운로드" height="36" /></a>
</p>
<sub>설치 없이 체험하는 읽기 전용 데모(<b>EmbeddingGemma 2</b> + 오픈 미디어) · 기타 플랫폼: <a href="https://github.com/Chillwinner/Cinevec/releases">macOS (arm64)</a> · <a href="https://github.com/Chillwinner/Cinevec/releases">Linux (x64)</a> · <a href="#-30초-빠른-배포">Docker</a></sub>

[🚀 30초 빠른 배포](#-30초-빠른-배포) • [✨ 주요 기능](#-주요-기능) • [🖼️ 갤러리](#️-화면-미리보기) • [🧩 플러그인](#-확장형-플러그인-마켓플레이스) • [⚙️ 권장 사양](#️-권장-사양-및-embeddinggemma-2)

<br />

<img src="docs/assets/demo.gif" alt="CineVec 3D Cinema Demo" width="100%" />

<sub><i>실제 화면 녹화: 3D 시네마 시맨틱 검색, 결과 스와이프, 영상 <code>00:05</code> 프레임 정확 탐지 및 즉시 점프 재생.</i></sub>

</div>

---

## ✨ 주요 기능

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 3D WebGL 시네마 &amp; 필름스트립 그리드</h3>
      <p>하드웨어 가속 <b>3D 시네마 복도</b>에서 결과를 부드럽게 탐색하거나 <b>4열 / 6열 그리드</b>로 전환하세요. 영상 길이 배지와 <b>마우스 호버 키프레임 스크럽</b>으로 플레이어를 열지 않고도 미리볼 수 있습니다.</p>
    </td>
    <td width="50%" valign="top">
      <h3>⏱️ 프레임 단위 영상 검색 &amp; 즉시 점프</h3>
      <p>영상 검색 시 일치하는 <b>정확한 시간</b>(예: <code>00:05</code>)을 표시합니다. 클릭 한 번으로 <b>96vw 시어터 상영실</b>이 해당 프레임부터 바로 재생됩니다.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 4가지 검색 모드 + 다중 인물 하이브리드</h3>
      <p><b>100+ 언어 자연어 검색</b>, <b>이미지 검색</b>(드래그 / <code>Ctrl+V</code>), <b>로컬 얼굴 클러스터링</b>(합집합 / 교집합 / 제외 + 텍스트), <b>태그 및 파일명 검색</b>을 모두 지원합니다.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎞️ 시어터급 상영실 (Screening Room)</h3>
      <p>접이식 <code>Details</code> 패널(<code>D</code>), 시어터(<code>T</code>)/전체화면(<code>F</code>), 프레임 단위 이동(<code>,</code> / <code>.</code>), 재생 위치 기억, 컬렉션, 일시정지 프레임 유사검색·커버 지정·PNG 저장을 제공합니다.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 내장 플러그인 마켓플레이스</h3>
      <p><b>Settings → Plugin Center</b>에서 GitHub <code>registry.json</code> URL 또는 로컬 <code>.zip</code>으로 플러그인을 원클릭 설치하세요. 별도 포트 없이 상단 네비게이션에 자동 통합됩니다.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ 프라이버시 쉴드 &amp; 제로 리텐션</h3>
      <p>원클릭 <b>세이프 블러</b>(<code>Alt+B</code>)와 <b>빠른 숨김</b>(<code>Alt+P</code>). 선택적 <b>제로 리텐션</b> 모드로 원본 복제 없이 가벼운 프리뷰와 벡터만 유지할 수 있습니다.</p>
    </td>
  </tr>
</table>

---

## 🖼️ 화면 미리보기

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-forest.png" alt="3D Cinema Semantic Search" />
      <br />
      <sub><b>3D 시네마 시맨틱 검색</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-dog.png" alt="Cross-Modal Matching" />
      <br />
      <sub><b>크로스모달 시각 매칭</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/activity-pipeline.png" alt="Telemetry Dashboard" />
      <br />
      <sub><b>하드웨어 모니터링 &amp; 파이프라인</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/library-catalog.png" alt="Library Catalog" />
      <br />
      <sub><b>라이브러리 &amp; 컬렉션 관리</b></sub>
    </td>
  </tr>
</table>

---

## 🚀 30초 빠른 배포

**필수 환경변수 0개.** SQLite, Milvus Lite, 로컬 디스크 저장(MinIO 불필요), EmbeddingGemma 2, 3D UI가 바로 실행됩니다(MinIO는 `--profile minio`로 선택 사용).

### 🖥️ 데스크톱 바이너리 (Windows / macOS Apple Silicon / Linux · Docker 불필요)

[GitHub Releases](https://github.com/Chillwinner/Cinevec/releases)에서 OS에 맞는 패키지를 내려받아 바로 실행할 수 있습니다:
- **Windows (`x64`)**: `CineVec-Windows-Portable.zip` 압축 해제 후 `CineVec.exe` 실행
- **macOS (`arm64`)**: `CineVec-macOS-arm64.dmg`에서 `CineVec.app` 설치
- **Linux (`x64`)**: `CineVec-Linux-x64-Portable.tar.gz` 압축 해제 후 `./launch.sh` 실행

### ⚡ 방법 A: GHCR 사전 빌드 이미지로 즉시 실행 (가장 빠름)

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
docker compose -f docker-compose.prebuilt.yml up -d
```

**NVIDIA GPU 가속 사용 시:**

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.gpu.yml

CINEVEC_ENCODER_IMAGE=ghcr.io/chillwinner/cinevec-encoder:latest-gpu \
docker compose -f docker-compose.prebuilt.yml -f docker-compose.gpu.yml up -d
```

### 🛠️ 방법 B: 소스에서 직접 빌드

```bash
git clone https://github.com/Chillwinner/Cinevec.git
cd Cinevec
docker compose up -d
```

브라우저에서 **`http://localhost:5174`** 를 열고 **`+ Import`** 로 사진이나 영상을 끌어다 놓으면 자동으로 인덱싱됩니다.

---

## 🧩 확장형 플러그인 마켓플레이스

CineVec 코어는 깔끔하고 가볍게 유지되며, 외부 수집기나 자동화 도구는 독립 플러그인으로 확장할 수 있습니다. **Settings → Plugin Center**에서 아래 공식 플러그인을 GitHub에서 원클릭으로 다운로드하거나 `registry.json` / `.zip` URL 및 로컬 `.zip` 업로드, `/api/v1/*` REST API([docs/plugin-api.md](docs/plugin-api.md))를 이용할 수 있습니다.

| 공식 플러그인 | 저장소 | 설명 |
| :--- | :--- | :--- |
| **CineGram** | [Chillwinner/CineGram](https://github.com/Chillwinner/CineGram) | Telegram 그룹/채널 미디어 수집, 미리보기 및 Bot 검색 |
| **CineChat** | [Chillwinner/CineChat](https://github.com/Chillwinner/CineChat) | WeChat / QQ 로컬 채팅 기록 및 캐시 오프라인 가져오기 |
| **CineAlist** | [Chillwinner/CineAlist](https://github.com/Chillwinner/CineAlist) | OpenList / Alist V3 클라우드 드라이브 탐색, 가져오기 및 실시간 재생 |

---

## ⚙️ 실제 메모리 사용량 및 N100 성능 예상

| 구성 요소 | 평소 메모리 사용량 | 디스크 | 비고 |
| :--- | :--- | :--- | :--- |
| **CineVec 코어** (API + Milvus Lite + 로컬 저장 + Web) | **약 180–300 MB** | 5 GB+ | MinIO 없이 N100 미니 PC·가정용 NAS에서 24시간 구동 가능. |
| **임베딩 모델** (`google/embeddinggemma-2`, 텍스트+이미지 전용) | **약 1.2–1.6 GB** (GPU 2–3 GB VRAM) | ~2 GB | 전체 합계 **약 1.5–1.9 GB**. 별도 PC로 분리 시 본체만 ~250 MB. |

**Intel N100 (4코어 CPU) 예상 소요 시간**: 사진 100장 **15–25초** / 10분 영상 **20–40초** / 1–2시간 영화(최대 360프레임) **1.5–2.5분** / 시맨틱·키워드 검색 **0.1–0.3초**.
