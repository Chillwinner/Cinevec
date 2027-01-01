import { useEffect, useState } from "react";
import {
  CheckCircle,
  CloudArrowDown,
  Cpu,
  HardDrives,
  Key,
  Lock,
  Plug,
  SpinnerGap,
  UserFocus,
  Warning,
  X,
} from "@phosphor-icons/react";
import { api, type CloudProviderId, type SetupStatus } from "../api";

const CLOUD_PRESETS: Record<
  CloudProviderId,
  { labelZh: string; labelEn: string; model: string; endpoint: string; dim: string; keyUrl: string; keyHint: string }
> = {
  jina: {
    labelZh: "Jina AI · jina-clip-v2（全球 89 语言 · 高免费额度）",
    labelEn: "Jina AI (jina-clip-v2 · 1024d · generous free tier)",
    model: "jina-clip-v2",
    endpoint: "https://api.jina.ai/v1/embeddings",
    dim: "1024",
    keyUrl: "https://jina.ai/embeddings/",
    keyHint: "jina_xxxxxxxxxxxxxxxx",
  },
  openrouter: {
    labelZh: "OpenRouter（多模型聚合 · Cohere Embed v4 等）",
    labelEn: "OpenRouter (cohere/embed-v4 & multimodal models)",
    model: "cohere/embed-v4",
    endpoint: "https://openrouter.ai/api/v1/embeddings",
    dim: "1536",
    keyUrl: "https://openrouter.ai/keys",
    keyHint: "sk-or-v1-xxxxxxxxxxxxxxxx",
  },
  voyage: {
    labelZh: "Voyage AI · voyage-multimodal-3（高精度多模态）",
    labelEn: "Voyage AI (voyage-multimodal-3 · 1024d)",
    model: "voyage-multimodal-3",
    endpoint: "https://api.voyageai.com/v1/multimodalembeddings",
    dim: "1024",
    keyUrl: "https://dash.voyageai.com/api-keys",
    keyHint: "pa-xxxxxxxxxxxxxxxx",
  },
  openai_compat: {
    labelZh: "自定义 OpenAI 兼容 / HuggingFace 接口",
    labelEn: "Custom OpenAI-Compatible / HuggingFace Endpoint",
    model: "",
    endpoint: "",
    dim: "1024",
    keyUrl: "https://huggingface.co/settings/tokens",
    keyHint: "hf_... 或 sk-...",
  },
  dashscope: {
    labelZh: "阿里云百炼 DashScope（国内直连 · 1024维）",
    labelEn: "Aliyun DashScope (multimodal-embedding-v1 · 1024d · CN)",
    model: "multimodal-embedding-v1",
    endpoint: "https://dashscope.aliyuncs.com/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding",
    dim: "1024",
    keyUrl: "https://bailian.console.aliyun.com/?apiKey=1",
    keyHint: "sk-xxxxxxxxxxxxxxxx",
  },
  volcengine: {
    labelZh: "火山方舟 · 豆包视觉向量（国内直连）",
    labelEn: "Volcengine Ark (doubao-embedding-vision · CN)",
    model: "doubao-embedding-vision-251215",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3/embeddings/multimodal",
    dim: "2048",
    keyUrl: "https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey",
    keyHint: "填写火山方舟 API Key",
  },
};
import { useI18n } from "../i18n";
import { Portal } from "./ui";

type SetupTab = "cloud" | "local" | "remote";

function fmtMB(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtSpeed(bps: number): string {
  if (!bps || bps <= 0) return "";
  const mb = bps / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB/s`;
  return `${(bps / 1024).toFixed(0)} KB/s`;
}

export default function FirstRunSetupGate() {
  const { t } = useI18n();
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [tab, setTab] = useState<SetupTab>("cloud");

  // Cloud API state (Global providers first: Jina / OpenRouter / Voyage / Custom, then CN: DashScope / Volcengine)
  const [cloudProvider, setCloudProvider] = useState<CloudProviderId>("jina");
  const [cloudApiKey, setCloudApiKey] = useState("");
  const [cloudModel, setCloudModel] = useState("jina-clip-v2");
  const [cloudEndpoint, setCloudEndpoint] = useState("https://api.jina.ai/v1/embeddings");
  const [cloudDim, setCloudDim] = useState("1024");

  // Local ONNX state
  const [mirror, setMirror] = useState<"huggingface" | "hf-mirror">("huggingface");

  // Remote self-hosted encoder state
  const [remoteUrl, setRemoteUrl] = useState("http://127.0.0.1:8001");
  const [remotePreset, setRemotePreset] = useState("embeddinggemma2");

  // Model 2: Face recognition toggle
  const [faceEnabled, setFaceEnabled] = useState(true);

  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    try {
      const s = await api.setupStatus();
      setStatus(s);
      setFaceEnabled(Boolean(s.face_enabled));
      if (s.remote_url) setRemoteUrl((prev) => (prev === "http://127.0.0.1:8001" ? s.remote_url : prev));
      if (s.cloud_provider) setCloudProvider(s.cloud_provider);
      if (s.cloud_model) setCloudModel(s.cloud_model);
      if (s.cloud_endpoint) setCloudEndpoint(s.cloud_endpoint);
      if (s.cloud_dim) setCloudDim(String(s.cloud_dim));
      if (s.active_mode === "local_onnx") setTab("local");
      else if (s.active_mode === "remote_http") setTab("remote");
      else if (s.active_mode === "cloud_api") setTab("cloud");
    } catch {
      // ignore initial transient startup errors
    }
  }

  useEffect(() => {
    void loadStatus();
    const onOpen = () => {
      setError(null);
      setConfirmSwitch(false);
      setManualOpen(true);
      void loadStatus();
    };
    window.addEventListener("cinevec:open-model-setup", onOpen);
    return () => window.removeEventListener("cinevec:open-model-setup", onOpen);
  }, []);

  const isDownloading = status?.download?.status === "downloading";

  useEffect(() => {
    if (!isDownloading) return;
    const id = window.setInterval(() => {
      void loadStatus();
    }, 800);
    return () => window.clearInterval(id);
  }, [isDownloading]);

  const mustBlock = Boolean(status?.setup_required);
  const visible = mustBlock || manualOpen;
  if (!visible || !status) return null;

  const isLockedSwitch = (targetMode: "cloud_api" | "local_onnx" | "remote_http") =>
    Boolean(status.model_locked && status.configured && status.active_mode !== targetMode);

  async function handleConnectCloud() {
    if (!cloudApiKey.trim()) {
      setError(t("Please enter your API Key.", "请先输入 API Key。"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await api.setupConnectCloud({
        provider: cloudProvider,
        api_key: cloudApiKey.trim(),
        model: cloudModel.trim() || undefined,
        endpoint: cloudEndpoint.trim() || undefined,
        dim: Number(cloudDim) || 1024,
        face_enabled: faceEnabled,
        confirm_model_switch: confirmSwitch,
      });
      setStatus(next);
      setCloudApiKey("");
      if (!next.setup_required) setManualOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Cloud API verification failed", "云端 API 验证失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleStartLocalOnnx() {
    setBusy(true);
    setError(null);
    try {
      const next = await api.setupDownloadLocalOnnx({
        mirror,
        face_enabled: faceEnabled,
        confirm_model_switch: confirmSwitch,
      });
      setStatus(next);
      if (!next.setup_required && next.download.status !== "downloading") {
        setManualOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start download", "启动下载失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectRemote() {
    if (!remoteUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api.setupConnectRemote({
        url: remoteUrl.trim(),
        preset: remotePreset,
        face_enabled: faceEnabled,
        confirm_model_switch: confirmSwitch,
      });
      setStatus(next);
      if (!next.setup_required) setManualOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Connection failed", "连接失败"));
    } finally {
      setBusy(false);
    }
  }

  const dl = status.download;

  return (
    <Portal>
      <div
        className="setup-gate-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={t("AI Model Initialization", "AI 模型初始化")}
      >
        <div className="setup-gate-card">
          <header className="setup-gate-head">
            <div className="setup-gate-title-row">
              <span className="setup-gate-badge">
                <Cpu size={16} />
                <span>{mustBlock ? t("REQUIRED FIRST STEP", "首次使用必做") : t("AI MODELS", "AI 模型配置")}</span>
              </span>
              {!mustBlock ? (
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setManualOpen(false)}
                  aria-label={t("Close", "关闭")}
                >
                  <X size={15} />
                </button>
              ) : null}
            </div>
            <h2>
              {mustBlock
                ? t("Initialize AI Models Before Starting", "开始前，请先完成 AI 模型配置")
                : t("AI Model Configuration", "AI 模型配置")}
            </h2>
            <p className="hint">
              {mustBlock
                ? t(
                    "CineVec uses 2 models: (1) a Multimodal Vector Model for scene & plot search (choose Cloud API Key, Built-in Local ONNX, or Remote Server), and (2) an optional local Face Recognition model (~15 MB).",
                    "CineVec 使用两套模型：① 多模态向量模型（必选，用于搜画面与搜剧情——可直接填云端 API Key 零下载秒用，也可下载本地模型或连显卡机）；② 人脸识别模型（可选，用于按脸搜人）。",
                  )
                : t(
                    `Current active vector model: ${status.active_model_label}`,
                    `当前已启用向量模型：${status.active_model_label}`,
                  )}
            </p>
          </header>

          {/* Mandatory Model-Lock Warning */}
          <div className="setup-gate-warning">
            <Warning size={18} weight="fill" className="setup-gate-warning-icon" />
            <div>
              <strong>
                {t(
                  "Important: Do NOT switch vector models after indexing your library!",
                  "重要提醒：选定向量模型并开始导入媒体后，请勿随意更换模型！",
                )}
              </strong>
              <p>
                {t(
                  "Different models use incompatible vector spaces & dimensions (e.g. DashScope 1024d vs Local ONNX 512d vs EmbeddingGemma 2 768d). Switching later invalidates existing indexes and requires rebuilding.",
                  "不同向量模型的维度与空间互不兼容（如阿里云百炼 1024 维、本地 ONNX 512 维、EmbeddingGemma 2 768 维）。建库后若更换模型，原有索引将全部失效无法检索，必须全库重建。",
                )}
              </p>
              {status.model_locked ? (
                <label className="check-row" style={{ marginTop: 8, color: "#fde68a" }}>
                  <input
                    type="checkbox"
                    checked={confirmSwitch}
                    onChange={(e) => setConfirmSwitch(e.target.checked)}
                  />
                  <span>
                    {t(
                      `I understand: my library already has ${status.indexed_count} indexed items and switching models invalidates them.`,
                      `我已知晓风险：当前库已有 ${status.indexed_count} 条已建索引，更换模型将导致旧索引失效。`,
                    )}
                  </span>
                </label>
              ) : null}
            </div>
          </div>

          {error ? (
            <div className="setup-gate-error">
              <Warning size={15} />
              <span>{error}</span>
            </div>
          ) : null}

          {/* Model 1: Multimodal Vector Model Tabs */}
          <div className="setup-section-label">
            <span>{t("1. Multimodal Vector Model (Required · Scene & Plot Search)", "一、多模态向量模型（必选 · 搜画面 / 搜剧情）")}</span>
          </div>

          <div className="setup-mode-tabs">
            <button
              type="button"
              className={`setup-mode-tab${tab === "cloud" ? " active" : ""}`}
              onClick={() => { setTab("cloud"); setError(null); }}
              disabled={isDownloading}
            >
              <Key size={15} />
              <span>{t("Cloud API Key (0 Download)", "云端 API Key（推荐 · 0 下载）")}</span>
            </button>
            <button
              type="button"
              className={`setup-mode-tab${tab === "local" ? " active" : ""}`}
              onClick={() => { setTab("local"); setError(null); }}
              disabled={isDownloading}
            >
              <HardDrives size={15} />
              <span>{t("Built-in Local ONNX (Offline)", "本地内置模型（离线免费）")}</span>
            </button>
            <button
              type="button"
              className={`setup-mode-tab${tab === "remote" ? " active" : ""}`}
              onClick={() => { setTab("remote"); setError(null); }}
              disabled={isDownloading}
            >
              <Plug size={15} />
              <span>{t("Self-Hosted Server", "连接自建显卡机 / Docker")}</span>
            </button>
          </div>

          {/* Tab Panel 1: Cloud API Key (DashScope / OpenAI-compat) */}
          {tab === "cloud" ? (
            <section className="setup-option-card active" style={{ marginTop: 12 }}>
              <div className="setup-option-top">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="setup-option-icon"><Key size={18} /></span>
                  <div>
                    <h3 style={{ margin: 0 }}>{t("Cloud Multimodal Embedding API", "填入 API Key 直接调用云端多模态模型")}</h3>
                    <p className="hint" style={{ margin: "2px 0 0" }}>
                      {t(
                        "Zero model download, 0 MB local model RAM. Supports Aliyun DashScope and OpenAI-compatible multimodal endpoints.",
                        "无需下载模型、0 本地模型内存占用。支持阿里云百炼（国内直连）与 OpenAI 兼容多模态接口。",
                      )}
                    </p>
                  </div>
                </div>
                <span className="soft-tag">{t("Instant Ready", "填完即用")}</span>
              </div>

              <div className="setup-cloud-grid">
                <label className="field">
                  <span>{t("Platform Preset", "选择平台预设")}</span>
                  <select
                    className="input"
                    value={cloudProvider}
                    onChange={(e) => {
                      const next = e.target.value as CloudProviderId;
                      const p = CLOUD_PRESETS[next];
                      setCloudProvider(next);
                      setCloudModel(p.model);
                      setCloudEndpoint(next === "openai_compat" ? "" : p.endpoint);
                      setCloudDim(p.dim);
                    }}
                    disabled={busy}
                  >
                    {(Object.keys(CLOUD_PRESETS) as CloudProviderId[]).map((pid) => (
                      <option key={pid} value={pid}>
                        {t(CLOUD_PRESETS[pid].labelEn, CLOUD_PRESETS[pid].labelZh)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span>API Key {status.cloud_api_key_configured ? t("(saved)", "（已保存）") : ""}</span>
                    <a
                      href={CLOUD_PRESETS[cloudProvider].keyUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 11, color: "#e5c17b", textDecoration: "none" }}
                    >
                      {t("Get API Key ↗", "获取 Key ↗")}
                    </a>
                  </span>
                  <input
                    className="input"
                    type="password"
                    value={cloudApiKey}
                    onChange={(e) => setCloudApiKey(e.target.value)}
                    placeholder={CLOUD_PRESETS[cloudProvider].keyHint}
                    autoComplete="new-password"
                    disabled={busy}
                  />
                </label>

                <label className="field">
                  <span>{t("Model Name", "模型名称")}</span>
                  <input
                    className="input"
                    value={cloudModel}
                    onChange={(e) => setCloudModel(e.target.value)}
                    placeholder={CLOUD_PRESETS[cloudProvider].model || "model-name"}
                    disabled={busy}
                  />
                </label>

                <label className="field">
                  <span>{t("Endpoint URL (auto-filled for presets)", "接口地址（预设已自动填好，可按需修改）")}</span>
                  <input
                    className="input"
                    value={cloudEndpoint}
                    onChange={(e) => setCloudEndpoint(e.target.value)}
                    placeholder={CLOUD_PRESETS[cloudProvider].endpoint || "https://api.example.com/v1/embeddings"}
                    disabled={busy}
                  />
                </label>
              </div>

              <div className="setup-option-foot">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !cloudApiKey.trim() || (isLockedSwitch("cloud_api") && !confirmSwitch)}
                  onClick={() => void handleConnectCloud()}
                >
                  {busy ? <SpinnerGap size={14} className="spin" /> : <CheckCircle size={14} />}
                  <span>{busy ? t("Verifying API Key...", "正在测试 Key 并检测维度...") : t("Verify API Key & Activate", "测试 Key 并启用")}</span>
                </button>
              </div>
            </section>
          ) : null}

          {/* Tab Panel 2: Built-in Local ONNX */}
          {tab === "local" ? (
            <section className="setup-option-card active" style={{ marginTop: 12 }}>
              <div className="setup-option-top">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="setup-option-icon"><HardDrives size={18} /></span>
                  <div>
                    <h3 style={{ margin: 0 }}>{t("Built-in Local ONNX Model (Chinese-CLIP ViT-B/16)", "一键下载本地内置模型（Chinese-CLIP ONNX · 512维）")}</h3>
                    <p className="hint" style={{ margin: "2px 0 0" }}>
                      {t(
                        "~720 MB, runs 100% offline on CPU without Docker or API cost. Saved inside data/models/.",
                        "约 720 MB，纯本地 CPU 离线运行、零 API 费用、免 Docker，直接保存在同级 data/models/ 目录。",
                      )}
                    </p>
                  </div>
                </div>
                <span className="soft-tag">{t("Offline Free", "完全离线免费")}</span>
              </div>

              <div className="setup-mirror-row">
                <span className="hint">{t("Download source:", "下载源：")}</span>
                <div className="setup-mirror-pills">
                  <button
                    type="button"
                    className={`btn ghost${mirror === "huggingface" ? " active" : ""}`}
                    disabled={isDownloading}
                    onClick={() => setMirror("huggingface")}
                  >
                    HuggingFace
                  </button>
                  <button
                    type="button"
                    className={`btn ghost${mirror === "hf-mirror" ? " active" : ""}`}
                    disabled={isDownloading}
                    onClick={() => setMirror("hf-mirror")}
                  >
                    {t("CN Mirror (hf-mirror)", "国内镜像")}
                  </button>
                </div>
              </div>

              {isDownloading ? (
                <div className="setup-progress-box">
                  <div className="setup-progress-meta">
                    <span>
                      <SpinnerGap size={13} className="spin" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                      {dl.file} ({dl.file_index}/{dl.file_total})
                    </span>
                    <strong>{dl.percent.toFixed(1)}%</strong>
                  </div>
                  <div className="setup-progress-track">
                    <div className="setup-progress-fill" style={{ width: `${Math.max(2, dl.percent)}%` }} />
                  </div>
                  <div className="setup-progress-sub">
                    <span>{fmtMB(dl.bytes_done)} / {fmtMB(dl.bytes_total)}</span>
                    <span>{fmtSpeed(dl.speed_bps)}</span>
                  </div>
                </div>
              ) : dl.status === "error" && dl.error ? (
                <p className="hint" style={{ color: "#f87171", marginTop: 8 }}>{dl.error}</p>
              ) : null}

              <div className="setup-option-foot">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || isDownloading || (isLockedSwitch("local_onnx") && !confirmSwitch)}
                  onClick={() => void handleStartLocalOnnx()}
                >
                  {isDownloading ? (
                    <>
                      <SpinnerGap size={14} className="spin" />
                      <span>{t("Downloading model...", "正在下载模型...")}</span>
                    </>
                  ) : status.local_onnx_ready ? (
                    <>
                      <CheckCircle size={14} />
                      <span>{t("Activate Local Model", "立即启用本地模型")}</span>
                    </>
                  ) : (
                    <>
                      <CloudArrowDown size={14} />
                      <span>{t("Download & Activate", "一键下载并启用")}</span>
                    </>
                  )}
                </button>
              </div>
            </section>
          ) : null}

          {/* Tab Panel 3: Self-Hosted Remote Encoder */}
          {tab === "remote" ? (
            <section className="setup-option-card active" style={{ marginTop: 12 }}>
              <div className="setup-option-top">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="setup-option-icon"><Plug size={18} /></span>
                  <div>
                    <h3 style={{ margin: 0 }}>{t("Connect Self-Hosted Model Server", "连接自建远程编码服务")}</h3>
                    <p className="hint" style={{ margin: "2px 0 0" }}>
                      {t(
                        "Connect to EmbeddingGemma 2 (768d) or Chinese-CLIP HTTP service running on your GPU PC or Docker host.",
                        "连接你自己在局域网显卡机或 Docker 里启动的 EmbeddingGemma 2（768 维）编码服务。",
                      )}
                    </p>
                  </div>
                </div>
                <span className="soft-tag">GPU / NAS</span>
              </div>

              <div className="setup-cloud-grid">
                <label className="field">
                  <span>{t("Encoder URL", "编码服务地址")}</span>
                  <input
                    className="input"
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8001"
                    disabled={busy}
                  />
                </label>
                <label className="field">
                  <span>{t("Model Preset", "模型预设")}</span>
                  <select
                    className="input"
                    value={remotePreset}
                    onChange={(e) => setRemotePreset(e.target.value)}
                    disabled={busy}
                  >
                    <option value="embeddinggemma2">EmbeddingGemma 2 (768d)</option>
                    <option value="chinese_clip">Chinese-CLIP HTTP (512d)</option>
                  </select>
                </label>
              </div>

              <div className="setup-option-foot">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !remoteUrl.trim() || (isLockedSwitch("remote_http") && !confirmSwitch)}
                  onClick={() => void handleConnectRemote()}
                >
                  {busy ? <SpinnerGap size={14} className="spin" /> : <Plug size={14} />}
                  <span>{t("Test & Activate", "测试连接并启用")}</span>
                </button>
              </div>
            </section>
          ) : null}

          {/* Model 2: Independent Face Recognition Model Toggle */}
          <div className="setup-face-card">
            <div className="setup-face-info">
              <span className="setup-option-icon"><UserFocus size={18} /></span>
              <div>
                <strong>
                  {t(
                    `2. Face Recognition Model (Optional · InsightFace ${status.face_model_name} · ~15 MB)`,
                    `二、人脸识别模型（可选 · 独立轻模型 InsightFace ${status.face_model_name} · 约 15 MB）`,
                  )}
                </strong>
                <p className="hint" style={{ margin: "2px 0 0" }}>
                  {t(
                    "Used only for 'Search by Face' & auto people clustering. Runs locally offline and auto-downloads on first face scan; turn off anytime to save CPU/RAM.",
                    "专门用于「按脸搜人」与自动人物聚类（与上方向量模型完全独立）。开启后首次扫描人脸时自动下载本地离线运行，不需要可关闭省内存。",
                  )}
                </p>
              </div>
            </div>
            <label className="check-row" style={{ flexShrink: 0, whiteSpace: "nowrap" }}>
              <input
                type="checkbox"
                checked={faceEnabled}
                onChange={(e) => setFaceEnabled(e.target.checked)}
                disabled={busy || isDownloading}
              />
              <span>{faceEnabled ? t("Enabled", "已开启") : t("Disabled", "暂不开启")}</span>
            </label>
          </div>

          {mustBlock ? (
            <footer className="setup-gate-footer">
              <Lock size={13} />
              <span>
                {t(
                  "Initialization is required once on first launch. Once ready, CineVec unlocks automatically and remembers both model choices.",
                  "首次启动需完成一次初始化；验证通过后自动解锁进入主界面并永久记住配置，下次双击秒开。",
                )}
              </span>
            </footer>
          ) : null}
        </div>
      </div>
    </Portal>
  );
}
