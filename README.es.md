<div align="center">

<img src="docs/assets/cinevec-logo.png" alt="CineVec" width="96" height="96" />

# CineVec

### Motor de Búsqueda Multimodal Autoalojado para Tu Biblioteca Multimedia · Cine 3D · Marketplace de Plugins

**Deja de recorrer `VID_20240819_final_FINAL2.mp4` buscando un instante de cinco segundos.**  
Describe una escena en lenguaje natural (más de 100 idiomas), pega una captura con `Ctrl+V` o combina rostros con texto — **CineVec** localiza el **segundo exacto** del vídeo y salta directamente a ese fotograma dentro de una sala de proyección WebGL 3D.

🌐 [English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español**

</div>

> ### ⚡ Empieza en 2 Minutos (Sin Docker, Sin Comandos)
>
> **① Pruébalo online primero (sin instalar, móvil y PC)**  
> 👉 Abre la Demo en Vivo: **[https://gundyr.com/cinevec/](https://gundyr.com/cinevec/)**  
> Vista previa de solo lectura — explora Cine 3D, Galaxia Semántica, búsqueda por trama y rostros sin registrarte.
>
> **② Úsalo en tu ordenador (recomendado)**  
> 1. Abre la [página de descarga (GitHub Releases)](https://github.com/Chillwinner/Cinevec/releases)
> 2. En **Assets**, descarga el archivo de tu sistema:
>    - **Windows**: `CineVec-Windows-Portable.zip` (descomprime y abre **`CineVec.exe`**)
>    - **macOS (Apple Silicon)**: `CineVec-macOS-arm64.dmg` (arrastra a Aplicaciones)
>    - **Linux (x64)**: `CineVec-Linux-x64-Portable.tar.gz` (extrae y ejecuta `./launch.sh`)
> 3. En el primer inicio pega tu clave API en la nube y arrastra tus fotos o vídeos.
>
> <sub>Usuarios de NAS / Docker: [Despliegue Docker](#-despliegue-rápido-en-30-segundos) · [Funciones](#-características-principales) · [Galería](#️-galería-visual) · [Plugins](#-marketplace-de-plugins-extensible)</sub>

<div align="center">

<img src="docs/assets/demo.gif" alt="CineVec 3D Cinema Demo" width="100%" />

<sub><i>Grabación real: búsqueda semántica en Cine 3D, desplazamiento entre coincidencias, detección exacta del fotograma <code>00:05</code> y salto directo a reproducción.</i></sub>

<br />

[![GitHub Stars](https://img.shields.io/github/stars/Chillwinner/Cinevec?style=flat-square&logo=github&color=D4A853)](https://github.com/Chillwinner/Cinevec/stargazers)
[![Docker Publish](https://img.shields.io/github/actions/workflow/status/Chillwinner/Cinevec/docker-publish.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=GHCR%20Build)](https://github.com/Chillwinner/Cinevec/actions)
[![EmbeddingGemma 2](https://img.shields.io/badge/Embedding-Gemma%202%20(768d)-4285F4?style=flat-square&logo=google&logoColor=white)](https://ai.google.dev/)
[![Milvus Lite / v2](https://img.shields.io/badge/Vector%20DB-Milvus%20Lite%20%2F%20v2-00A1EA?style=flat-square)](https://milvus.io/)
[![React + Three.js](https://img.shields.io/badge/UI-React%2019%20%2B%20Three.js-111111?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)

</div>

---

## ✨ Características Principales

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 Cine 3D WebGL y Cuadrícula Filmstrip</h3>
      <p>Navega por tus resultados en un <b>Corredor de Cine 3D</b> acelerado por hardware o cambia a una <b>cuadrícula de 4 / 6 columnas</b> con insignias de duración y <b>previsualización de fotogramas al pasar el cursor</b>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>⏱️ Búsqueda Exacta por Fotograma y Salto Instantáneo</h3>
      <p>Las búsquedas en vídeo señalan el <b>segundo exacto</b> (ej. <code>00:05</code>). Haz clic en cualquier resultado para abrir la <b>sala de proyección 96vw</b> reproduciendo desde ese fotograma.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 4 Modos de Búsqueda + Híbrido Multi-Persona</h3>
      <p>Busca por <b>lenguaje natural</b> (100+ idiomas), <b>imagen a fotograma</b> (arrastrar o <code>Ctrl+V</code>), <b>agrupación facial local</b> (Unión / Intersección / Excluir + texto) o <b>etiquetas y nombres</b>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎞️ Sala de Proyección de Nivel Cine</h3>
      <p>Panel <code>Details</code> plegable (<code>D</code>), modo Teatro (<code>T</code>) / Pantalla completa (<code>F</code>), avance cuadro a cuadro (<code>,</code> / <code>.</code>), memoria de posición y volumen, colecciones y acción 3-en-1 sobre el fotograma pausado.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Marketplace de Plugins Integrado</h3>
      <p>Instala plugins de la comunidad o propios mediante cualquier URL <code>registry.json</code> de GitHub o paquete <code>.zip</code> local en <b>Settings → Plugin Center</b>. Sin puertos adicionales y con montaje dinámico en la barra superior.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Escudo de Privacidad y Cero Retención</h3>
      <p><b>Desenfoque seguro</b> en un clic (<code>Alt+B</code>) y <b>Ocultación rápida</b> (<code>Alt+P</code>). El modo opcional <b>Zero-Retention</b> guarda solo vistas previas ligeras y vectores sin duplicar terabytes de originales.</p>
    </td>
  </tr>
</table>

---

## 🖼️ Galería Visual

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-forest.png" alt="Búsqueda Semántica Cine 3D" />
      <br />
      <sub><b>Búsqueda Semántica en Cine 3D</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-dog.png" alt="Coincidencia Cross-Modal" />
      <br />
      <sub><b>Coincidencia Visual Cross-Modal</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/activity-pipeline.png" alt="Panel de Telemetría" />
      <br />
      <sub><b>Telemetría de Hardware y Pipeline</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/library-catalog.png" alt="Catálogo de Biblioteca" />
      <br />
      <sub><b>Catálogo y Colecciones</b></sub>
    </td>
  </tr>
</table>

---

## 🚀 Despliegue Rápido en 30 Segundos

**Cero variables de entorno obligatorias.** Todo funciona listo para usar con SQLite, Milvus Lite, almacenamiento local en disco (sin MinIO), EmbeddingGemma 2 y la interfaz 3D (MinIO opcional con `--profile minio`).

### 🖥️ Aplicación de Escritorio (Windows / macOS Apple Silicon / Linux — Sin Docker)

Descarga el paquete para tu sistema desde [GitHub Releases](https://github.com/Chillwinner/Cinevec/releases) y ejecútalo directamente:
- **Windows (`x64`)**: descomprime `CineVec-Windows-Portable.zip` y abre `CineVec.exe`
- **macOS (`arm64`)**: abre `CineVec-macOS-arm64.dmg` y arrastra `CineVec.app` a Aplicaciones
- **Linux (`x64`)**: extrae `CineVec-Linux-x64-Portable.tar.gz` y ejecuta `./launch.sh`

### ⚡ Opción A: Imágenes Precompiladas en GHCR (Más Rápido)

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
docker compose -f docker-compose.prebuilt.yml up -d
```

**Con aceleración NVIDIA GPU:**

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.gpu.yml

CINEVEC_ENCODER_IMAGE=ghcr.io/chillwinner/cinevec-encoder:latest-gpu \
docker compose -f docker-compose.prebuilt.yml -f docker-compose.gpu.yml up -d
```

### 🛠️ Opción B: Compilar desde Código Fuente

```bash
git clone https://github.com/Chillwinner/Cinevec.git
cd Cinevec
docker compose up -d
```

Abre **`http://localhost:5174`** y haz clic en **`+ Import`** para arrastrar tus fotos o vídeos.

---

## 🧩 Marketplace de Plugins Extensible

El núcleo de CineVec se mantiene limpio y autónomo: los conectores externos se instalan con un clic desde **Settings → Plugin Center** (descarga directa desde GitHub, enlace `registry.json` / `.zip` o archivo `.zip` local), o mediante la API abierta `/api/v1/*` ([docs/plugin-api.md](docs/plugin-api.md)).

| Plugin Oficial | Repositorio | Descripción |
| :--- | :--- | :--- |
| **CineGram** | [Chillwinner/CineGram](https://github.com/Chillwinner/CineGram) | Recolección de medios de grupos/canales de Telegram, previsualización y búsqueda por Bot |
| **CineChat** | [Chillwinner/CineChat](https://github.com/Chillwinner/CineChat) | Importación offline de historiales y caché local de WeChat y QQ |
| **CineAlist** | [Chillwinner/CineAlist](https://github.com/Chillwinner/CineAlist) | Explorador, importador y reproducción en vivo para OpenList / Alist V3 |

---

## ⚙️ Uso Real de Memoria y Estimación en Intel N100

| Componente | RAM Habitual | Disco | Notas |
| :--- | :--- | :--- | :--- |
| **CineVec Core** (API + Milvus Lite + Disco Local + Web) | **~180–300 MB** | 5 GB+ | Sin MinIO; funciona 24/7 en un mini PC N100 o NAS doméstico. |
| **Codificador** (`google/embeddinggemma-2`, solo texto + imagen) | **~1.2–1.6 GB** (o 2–3 GB VRAM) | ~2 GB | Todo junto ~**1.5–1.9 GB RAM**; separable a otro PC para dejar solo ~250 MB en el NAS. |

**Estimación en Intel N100 (CPU 4 núcleos)**: 100 fotos **~15–25 s** · Vídeo de 10 min **~20–40 s** · Película de 1–2 h (tope 360 fotogramas) **~1.5–2.5 min** · Búsqueda semántica/palabras clave **0.1–0.3 s**.
