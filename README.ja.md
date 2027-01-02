<div align="center">

<img src="docs/assets/cinevec-logo.png" alt="CineVec" width="96" height="96" />

# CineVec

### セルフホスト型ホームメディア検索エンジン · 3D シネマ UI · 拡張プラグインマーケットプレイス

**`VID_20240819_final_FINAL2.mp4` の中から 5 秒のシーンを探してシークバーを行き来する日々はもう終わり。**  
自然な言葉でシーンを入力したり、`Ctrl+V` でスクリーンショットを貼り付けたり、人物と視覚情報を組み合わせるだけで、**CineVec** が動画内の**正確なタイムスタンプ**を特定し、WebGL 3D シネマでその瞬間へ即座にジャンプします。

🌐 [English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md)

[![GitHub Stars](https://img.shields.io/github/stars/Chillwinner/Cinevec?style=for-the-badge&logo=github&color=D4A853)](https://github.com/Chillwinner/Cinevec/stargazers)
[![Docker Publish](https://img.shields.io/github/actions/workflow/status/Chillwinner/Cinevec/docker-publish.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=GHCR%20Build)](https://github.com/Chillwinner/Cinevec/actions)
[![EmbeddingGemma 2](https://img.shields.io/badge/Embedding-Gemma%202%20(768d)-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev/)
[![Milvus Lite / v2](https://img.shields.io/badge/Vector%20DB-Milvus%20Lite%20%2F%20v2-00A1EA?style=for-the-badge)](https://milvus.io/)
[![React + Three.js](https://img.shields.io/badge/UI-React%2019%20%2B%20Three.js-111111?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)

<p align="center">
  <a href="https://gundyr.com/cinevec/"><img src="https://img.shields.io/badge/%E3%82%AA%E3%83%B3%E3%83%A9%E3%82%A4%E3%83%B3%E3%83%87%E3%83%A2-3D%20%E3%82%B7%E3%83%8D%E3%83%9E%E3%82%92%E8%A9%A6%E3%81%99-D4A853?style=for-the-badge&logo=googlechrome&logoColor=white" alt="オンラインデモを試す" height="36" /></a>
  &nbsp;&nbsp;
  <a href="https://github.com/Chillwinner/Cinevec/releases"><img src="https://img.shields.io/badge/Windows%20%E3%83%9D%E3%83%BC%E3%82%BF%E3%83%96%E3%83%AB-CineVec.exe-1B1B1E?style=for-the-badge&logo=windows&logoColor=D4A853" alt="Windows 版をダウンロード" height="36" /></a>
</p>
<sub>インストール不要の閲覧専用デモ（<b>EmbeddingGemma 2</b> + オープン素材） · その他：<a href="https://github.com/Chillwinner/Cinevec/releases">macOS (arm64)</a> · <a href="https://github.com/Chillwinner/Cinevec/releases">Linux (x64)</a> · <a href="#-30秒クイックデプロイ">Docker</a></sub>

[🚀 30秒デプロイ](#-30秒クイックデプロイ) • [✨ 主な機能](#-主な機能) • [🖼️ ギャラリー](#️-ビジュアルショーケース) • [🧩 プラグイン](#-拡張プラグインマーケットプレイス) • [⚙️ 推奨スペック](#️-推奨スペックと-embeddinggemma-2)

<br />

<img src="docs/assets/demo.gif" alt="CineVec 3D Cinema Demo" width="100%" />

<sub><i>実機録画：3D シネマでのセマンティック検索、結果のスワイプ、動画フレーム <code>00:05</code> のピンポイント検出と即座のジャンプ再生。</i></sub>

</div>

---

## ✨ 主な機能

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 3D WebGL シネマ &amp; フィルムストリップ</h3>
      <p>ハードウェアアクセラレーションによる <b>3D シネマ廊下</b> で結果を滑らかに閲覧。<b>4列 / 6列グリッド</b>への切り替え、動画再生時間バッジ、<b>ホバーによるキーフレームスクラブ</b>にも対応しています。</p>
    </td>
    <td width="50%" valign="top">
      <h3>⏱️ フレーム単位の正確な動画検索 &amp; ジャンプ</h3>
      <p>動画検索では一致した<b>正確な秒数</b>（例: <code>00:05</code>）を表示。クリックするだけで <b>96vw シアター上映室</b> がそのフレームから直接再生を開始します。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧠 4つの検索モード + 複数人物ハイブリッド検索</h3>
      <p><b>自然言語検索</b>（100言語以上）、<b>画像検索</b>（ドラッグ＆ドロップ / <code>Ctrl+V</code>）、<b>ローカル顔クラスタリング</b>（OR / AND / 除外 + テキスト）、<b>タグ・ファイル名検索</b>を統合。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎞️ シアター級スクリーニングルーム</h3>
      <p>開閉可能な <code>Details</code> パネル（<code>D</code>）、シアター（<code>T</code>）/ フルスクリーン（<code>F</code>）、コマ送り（<code>,</code> / <code>.</code>）、再生位置の記憶、コレクション管理、一時停止フレームの類似検索・カバー設定・PNG保存に対応。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 内蔵プラグインマーケットプレイス</h3>
      <p><b>Settings → Plugin Center</b> から GitHub の <code>registry.json</code> URL やローカル <code>.zip</code> でプラグインをワンクリック導入。追加ポート不要でナビゲーションバーへ動的に統合されます。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ プライバシー保護 &amp; ゼロリテンション</h3>
      <p>ワンクリックの<b>セーフブラー</b>（<code>Alt+B</code>）と<b>クイック非表示</b>（<code>Alt+P</code>）。オプションの<b>ゼロリテンションモード</b>では軽量なプレビューとベクトルのみを保持します。</p>
    </td>
  </tr>
</table>

---

## 🖼️ ビジュアルショーケース

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-forest.png" alt="3D Cinema Semantic Search" />
      <br />
      <sub><b>3D シネマ・セマンティック検索</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/search-3d-dog.png" alt="Cross-Modal Matching" />
      <br />
      <sub><b>クロスモーダル視覚マッチング</b></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/activity-pipeline.png" alt="Telemetry Dashboard" />
      <br />
      <sub><b>ハードウェア監視 &amp; パイプライン</b></sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/library-catalog.png" alt="Library Catalog" />
      <br />
      <sub><b>ライブラリ &amp; コレクション管理</b></sub>
    </td>
  </tr>
</table>

---

## 🚀 30秒クイックデプロイ

**必須の環境変数はゼロ。** SQLite・Milvus Lite・純ローカルディスク保存（MinIO 不要）・EmbeddingGemma 2・3D UI がそのまま起動します（MinIO は `--profile minio` で任意起動）。

### 🖥️ デスクトップ版バイナリ（Windows / macOS Apple Silicon / Linux・Docker 不要）

[GitHub Releases](https://github.com/Chillwinner/Cinevec/releases) からお使いの環境向けパッケージをダウンロードしてそのまま起動できます：
- **Windows (`x64`)**：`CineVec-Windows-Portable.zip` を解凍して `CineVec.exe` を実行
- **macOS (`arm64`)**：`CineVec-macOS-arm64.dmg` から `CineVec.app` をインストール
- **Linux (`x64`)**：`CineVec-Linux-x64-Portable.tar.gz` を展開して `./launch.sh` を実行

### ⚡ 方法 A：ビルド済み GHCR イメージで即起動（最速）

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
docker compose -f docker-compose.prebuilt.yml up -d
```

**NVIDIA GPU アクセラレーションを使う場合：**

```bash
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.prebuilt.yml
curl -fsSLO https://raw.githubusercontent.com/Chillwinner/Cinevec/main/docker-compose.gpu.yml

CINEVEC_ENCODER_IMAGE=ghcr.io/chillwinner/cinevec-encoder:latest-gpu \
docker compose -f docker-compose.prebuilt.yml -f docker-compose.gpu.yml up -d
```

### 🛠️ 方法 B：ソースからビルドして起動

```bash
git clone https://github.com/Chillwinner/Cinevec.git
cd Cinevec
docker compose up -d
```

ブラウザで **`http://localhost:5174`** を開き、**`+ Import`** から写真や動画をドロップするだけで自動的にインデックスされます。

---

## 🧩 拡張プラグインマーケットプレイス

CineVec コアはシンプルかつクリーンに保たれ、外部収集ツールや自動化連携は独立プラグインとして拡張できます。**Settings → Plugin Center** から以下の公式プラグインを GitHub からワンクリックで導入でき、`registry.json` / `.zip` URL やローカル `.zip` アップロード、`/api/v1/*` REST API（[docs/plugin-api.md](docs/plugin-api.md)）にも対応しています。

| 公式プラグイン | リポジトリ | 説明 |
| :--- | :--- | :--- |
| **CineGram** | [Chillwinner/CineGram](https://github.com/Chillwinner/CineGram) | Telegram グループ/チャンネルのメディア収集・プレビュー・Bot 検索 |
| **CineChat** | [Chillwinner/CineChat](https://github.com/Chillwinner/CineChat) | WeChat / QQ のローカルチャット履歴・キャッシュからのオフライン取り込み |
| **CineAlist** | [Chillwinner/CineAlist](https://github.com/Chillwinner/CineAlist) | OpenList / Alist V3 クラウドドライブの閲覧・取り込み・直接再生 |

---

## ⚙️ 実測メモリ使用量と N100 処理時間の目安

| コンポーネント | 通常メモリ使用量 | ディスク | 備考 |
| :--- | :--- | :--- | :--- |
| **CineVec コア** (API + Milvus Lite + ローカル保存 + Web) | **約 180–300 MB** | 5 GB+ | MinIO 不要。N100 ミニ PC や家庭用 NAS で 24 時間常駐可能。 |
| **エンコーダー** (`google/embeddinggemma-2`・テキスト＋画像のみ) | **約 1.2–1.6 GB**（GPU なら 2–3 GB VRAM） | 約 2 GB | 全体合計約 **1.5–1.9 GB**。別 PC に外出しすれば本体のみ ~250 MB。 |

**Intel N100 (4 コア CPU) での処理時間目安**：写真 100 枚 **約 15–25 秒** / 10 分動画 **約 20–40 秒** / 1–2 時間映画（最大 360 フレーム）**約 1.5–2.5 分** / 意味・キーワード検索 **0.1–0.3 秒**。
