import { useEffect, useState } from "react";
import {
  CheckCircle,
  Cpu,
  Key,
  Lock,
  Plug,
  SpinnerGap,
  Sparkle,
  UserFocus,
  Warning,
  X,
} from "@phosphor-icons/react";
import { api, type CloudProviderId, type SetupStatus } from "../api";
import { useI18n } from "../i18n";
import { Collapse, Md3IconBtn, Md3Switch, Md3Tabs, Portal, usePresence } from "./ui";

type SetupTab = "cloud" | "remote";

const CLOUD_PRESETS: Record<
  CloudProviderId,
  {
    tier: string;
    labelZh: string;
    labelEn: string;
    model: string;
    endpoint: string;
    dim: string;
    keyUrl: string;
    keyHint: string;
  }
> = {
  gemini: {
    tier: "T0",
    labelZh: "Google Gemini · gemini-embedding-2（T0 旗舰 · 768维 · 强烈推荐）",
    labelEn: "Google Gemini (gemini-embedding-2 · T0 Flagship · 768d)",
    model: "gemini-embedding-2",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent",
    dim: "768",
    keyUrl: "https://aistudio.google.com/apikey",
    keyHint: "AIzaSy...",
  },
  voyage: {
    tier: "T0",
    labelZh: "Voyage AI · voyage-multimodal-3.5（T0 跨模态检索榜首 · 1024维）",
    labelEn: "Voyage AI (voyage-multimodal-3.5 · T0 Retrieval Leader · 1024d)",
    model: "voyage-multimodal-3.5",
    endpoint: "https://api.voyageai.com/v1/multimodalembeddings",
    dim: "1024",
    keyUrl: "https://dash.voyageai.com/api-keys",
    keyHint: "pa-xxxxxxxxxxxxxxxx",
  },
  openrouter: {
    tier: "T1",
    labelZh: "OpenRouter · cohere/embed-v4（海外顶级多模态聚合 · 1536维）",
    labelEn: "OpenRouter (cohere/embed-v4 & multimodal models · 1536d)",
    model: "cohere/embed-v4",
    endpoint: "https://openrouter.ai/api/v1/embeddings",
    dim: "1536",
    keyUrl: "https://openrouter.ai/keys",
    keyHint: "sk-or-v1-xxxxxxxxxxxxxxxx",
  },
  jina: {
    tier: "T1",
    labelZh: "Jina AI · jina-clip-v2（89 语言 · 免费额度高 · 1024维）",
    labelEn: "Jina AI (jina-clip-v2 · 89 langs · generous free tier · 1024d)",
    model: "jina-clip-v2",
    endpoint: "https://api.jina.ai/v1/embeddings",
    dim: "1024",
    keyUrl: "https://jina.ai/embeddings/",
    keyHint: "jina_xxxxxxxxxxxxxxxx",
  },
  openai_compat: {
    tier: "Custom",
    labelZh: "自定义 OpenAI 兼容 / HuggingFace 接口",
    labelEn: "Custom OpenAI-Compatible / HuggingFace Endpoint",
    model: "",
    endpoint: "",
    dim: "1024",
    keyUrl: "https://huggingface.co/settings/tokens",
    keyHint: "hf_... 或 sk-...",
  },
  dashscope: {
    tier: "T0-CN",
    labelZh: "阿里云百炼 DashScope · qwen3-vl-embedding（国内直连 T0 旗舰）",
    labelEn: "Aliyun DashScope (qwen3-vl-embedding · CN T0 Flagship)",
    model: "qwen3-vl-embedding",
    endpoint: "https://dashscope.aliyuncs.com/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding",
    dim: "1024",
    keyUrl: "https://bailian.console.aliyun.com/?apiKey=1",
    keyHint: "sk-xxxxxxxxxxxxxxxx",
  },
  volcengine: {
    tier: "T1-CN",
    labelZh: "火山方舟 · doubao-embedding-vision（国内直连旗舰）",
    labelEn: "Volcengine Ark (doubao-embedding-vision · CN)",
    model: "doubao-embedding-vision-251215",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3/embeddings/multimodal",
    dim: "2048",
    keyUrl: "https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey",
    keyHint: "填写火山方舟 API Key",
  },
};

export default function FirstRunSetupGate() {
  const { t } = useI18n();
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [tab, setTab] = useState<SetupTab>("cloud");

  // Cloud API state (Global T0/T1 providers on top, CN providers below)
  const [cloudProvider, setCloudProvider] = useState<CloudProviderId>("gemini");
  const [cloudApiKey, setCloudApiKey] = useState("");
  const [cloudModel, setCloudModel] = useState("gemini-embedding-2");
  const [cloudEndpoint, setCloudEndpoint] = useState(CLOUD_PRESETS.gemini.endpoint);
  const [cloudDim, setCloudDim] = useState("768");

  // Self-hosted remote encoder state (default port 8081)
  const [remoteUrl, setRemoteUrl] = useState("http://127.0.0.1:8081");

  // Model 2: Independent face recognition toggle
  const [faceEnabled, setFaceEnabled] = useState(true);

  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    try {
      const s = await api.setupStatus();
      setStatus(s);
      setFaceEnabled(Boolean(s.face_enabled));
      if (s.remote_url) setRemoteUrl((prev) => (prev === "http://127.0.0.1:8081" ? s.remote_url : prev));
      if (s.cloud_provider && s.cloud_provider in CLOUD_PRESETS) {
        setCloudProvider(s.cloud_provider);
        setCloudModel(s.cloud_model || CLOUD_PRESETS[s.cloud_provider].model);
        setCloudEndpoint(s.cloud_endpoint || CLOUD_PRESETS[s.cloud_provider].endpoint);
        if (s.cloud_dim) setCloudDim(String(s.cloud_dim));
      }
      if (s.active_mode === "remote_http") setTab("remote");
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

  const mustBlock = Boolean(status?.setup_required);
  const visible = Boolean(status) && (mustBlock || manualOpen);
  const presence = usePresence(visible, 230);

  useEffect(() => {
    if (!visible || mustBlock) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setManualOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible, mustBlock]);

  if (!presence.mounted || !status) return null;

  const isLockedSwitch = (targetMode: "cloud_api" | "remote_http") =>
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
        dim: Number(cloudDim) || 768,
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

  async function handleConnectRemote() {
    if (!remoteUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api.setupConnectRemote({
        url: remoteUrl.trim(),
        preset: "embeddinggemma2",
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

  return (
    <Portal>
      <div
        data-state={presence.state}
        className="scrim setup-gate-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={t("AI Model Initialization", "AI 模型初始化")}
        onPointerDown={(e) => {
          if (!mustBlock && e.target === e.currentTarget) setManualOpen(false);
        }}
      >
        <div className="dialog setup-gate-card md3-setup-card">
          <header className="setup-gate-head">
            <div className="setup-gate-title-row">
              <span className="eyebrow md3-setup-eyebrow">
                <Cpu size={13} />
                <span>{mustBlock ? t("REQUIRED FIRST STEP", "首次使用必做") : t("AI MODELS", "AI 模型配置")}</span>
              </span>
              {!mustBlock ? (
                <Md3IconBtn label={t("Close", "关闭")} onClick={() => setManualOpen(false)}>
                  <X size={15} />
                </Md3IconBtn>
              ) : null}
            </div>
            <h2 className="md3-setup-title">
              {mustBlock
                ? t("Connect an AI Model Before Starting", "开始前，请先接入 AI 向量模型")
                : t("AI Model Configuration", "AI 模型配置")}
            </h2>
            <p className="hint" style={{ margin: "6px 0 0" }}>
              {mustBlock
                ? t(
                    "Choose a Cloud Multimodal API Key (zero download, instant ready) or connect your self-hosted EmbeddingGemma 2 server on port 8081.",
                    "未完成模型接入前无法导入素材或语义搜片。新手推荐直接填云端 API Key（0 下载 0 本地内存），有显卡机也可连 8081 端口自建服务。",
                  )
                : t(
                    `Current active vector model: ${status.active_model_label}`,
                    `当前已启用向量模型：${status.active_model_label}`,
                  )}
            </p>
          </header>

          {/* Mandatory Model-Lock Warning */}
          <div className="setup-gate-warning md3-setup-warning">
            <Warning size={17} weight="fill" className="setup-gate-warning-icon" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong>
                {t(
                  "Important: Do NOT switch vector models after indexing your library!",
                  "重要提醒：选定向量模型并开始导入媒体后，请勿随意更换模型！",
                )}
              </strong>
              <p>
                {t(
                  "Different models use incompatible vector spaces & dimensions. Switching later makes existing indexes unsearchable until the entire library is rebuilt.",
                  "不同向量模型的维度与特征空间互不兼容。建库后若更换模型，原有索引将全部无法检索，必须清空重建全库索引。",
                )}
              </p>
              <Collapse open={Boolean(status.model_locked)}>
                <label className="check-row" style={{ marginTop: 10, color: "#fde68a" }}>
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
              </Collapse>
            </div>
          </div>

          {/* Model Quality Baseline & Leaderboard Recommendation */}
          <div className="setup-rec-box md3-setup-rec">
            <div className="setup-rec-title">
              <Sparkle size={13} weight="fill" />
              <span>
                {t(
                  "Recommended Multimodal Retrieval Models (Minimum Baseline: EmbeddingGemma 2)",
                  "推荐向量模型梯队（最低建议达到 EmbeddingGemma 2 水准）",
                )}
              </span>
            </div>
            <div className="setup-rec-rows">
              <span>
                <strong>T0 旗舰</strong>：Google <code>gemini-embedding-2</code> · Voyage <code>voyage-multimodal-3.5</code> · 阿里云百炼{" "}
                <code>qwen3-vl-embedding</code>
              </span>
              <span>
                <strong>T1 优选</strong>：OpenRouter <code>cohere/embed-v4</code> · Jina <code>jina-clip-v2</code> · 火山方舟{" "}
                <code>doubao-embedding-vision</code> · 自建 <code>EmbeddingGemma 2</code>
              </span>
            </div>
          </div>

          <Collapse open={Boolean(error)}>
            <div className="setup-gate-error md3-setup-error" style={{ marginTop: 12 }}>
              <Warning size={15} />
              <span>{error}</span>
            </div>
          </Collapse>

          {/* Model 1: Multimodal Vector Model (MD3 clip-path morphing tabs) */}
          <div className="setup-section-label">
            <span className="eyebrow">
              {t("1. Multimodal Vector Model (Required · Scene & Plot Search)", "一、多模态向量模型（必选 · 搜画面 / 搜剧情）")}
            </span>
          </div>

          <div className="md3-setup-tabs-wrap hair">
            <Md3Tabs<SetupTab>
              ariaLabel={t("Vector model mode", "向量模型接入方式")}
              value={tab}
              onChange={(next) => {
                setTab(next);
                setError(null);
              }}
              items={[
                {
                  id: "cloud",
                  label: (
                    <>
                      <Key size={14} />
                      <span>{t("Cloud API Key (Recommended · Instant)", "云端 API Key（推荐 · 0 下载秒用）")}</span>
                    </>
                  ),
                },
                {
                  id: "remote",
                  label: (
                    <>
                      <Plug size={14} />
                      <span>{t("Self-Hosted Server (:8081)", "连接自建编码服务（8081 端口）")}</span>
                    </>
                  ),
                },
              ]}
            />
          </div>

          {/* Tab 1: Cloud API Key */}
          {tab === "cloud" ? (
            <section key="cloud" className="rise setup-option-card md3-setup-surface active" style={{ marginTop: 12 }}>
              <div className="setup-cloud-grid">
                <label className="field">
                  <span className="eyebrow">{t("Platform Preset (Global first, CN below)", "选择平台预设（海外置顶 / 国内在下）")}</span>
                  <select
                    className="input md3-setup-select"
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
                    <span className="eyebrow">
                      API Key {status.cloud_api_key_configured ? t("(saved)", "（已保存）") : ""}
                    </span>
                    <a
                      href={CLOUD_PRESETS[cloudProvider].keyUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 11, color: "var(--color-gold)", textDecoration: "none" }}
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
                  <span className="eyebrow">{t("Model Name", "模型名称")}</span>
                  <input
                    className="input"
                    value={cloudModel}
                    onChange={(e) => setCloudModel(e.target.value)}
                    placeholder={CLOUD_PRESETS[cloudProvider].model || "model-name"}
                    disabled={busy}
                  />
                </label>

                <label className="field">
                  <span className="eyebrow">{t("Endpoint URL (auto-filled for presets)", "接口地址（预设已自动填好，可按需修改）")}</span>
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
                  className="btn primary state"
                  disabled={busy || !cloudApiKey.trim() || (isLockedSwitch("cloud_api") && !confirmSwitch)}
                  onClick={() => void handleConnectCloud()}
                >
                  {busy ? <SpinnerGap size={14} className="spin" /> : <CheckCircle size={14} />}
                  <span>
                    {busy
                      ? t("Verifying API Key...", "正在测试 Key 并检测维度...")
                      : t("Verify API Key & Activate", "测试 Key 并启用")}
                  </span>
                </button>
              </div>
            </section>
          ) : null}

          {/* Tab 2: Self-Hosted Server (:8081) */}
          {tab === "remote" ? (
            <section key="remote" className="rise setup-option-card md3-setup-surface active" style={{ marginTop: 12 }}>
              <div className="setup-option-top">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="setup-option-icon md3-setup-icon">
                    <Plug size={17} />
                  </span>
                  <div>
                    <h3 style={{ margin: 0, fontFamily: "var(--font-serif)", fontSize: 18, fontWeight: 500 }}>
                      {t("Connect Self-Hosted EmbeddingGemma 2 Server", "连接自建 EmbeddingGemma 2 编码服务")}
                    </h3>
                    <p className="hint" style={{ margin: "2px 0 0" }}>
                      {t(
                        "Connect to your local or LAN GPU encoder service (default http://127.0.0.1:8081, 768d, 100+ languages, zero API cost).",
                        "连接本机或局域网显卡机自建的 EmbeddingGemma 2 服务（默认 8081 端口，768 维，100+ 语言，零 API 费用）。",
                      )}
                    </p>
                  </div>
                </div>
                <span className="soft-tag">EmbeddingGemma 2</span>
              </div>

              <div className="setup-remote-fields">
                <label className="field">
                  <span className="eyebrow">{t("Encoder Service URL", "自建编码服务地址")}</span>
                  <input
                    className="input"
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8081"
                    disabled={busy}
                  />
                </label>
              </div>

              <div className="setup-option-foot">
                <button
                  type="button"
                  className="btn primary state"
                  disabled={busy || !remoteUrl.trim() || (isLockedSwitch("remote_http") && !confirmSwitch)}
                  onClick={() => void handleConnectRemote()}
                >
                  {busy ? <SpinnerGap size={14} className="spin" /> : <Plug size={14} />}
                  <span>{t("Test Connection & Activate", "测试连接并启用")}</span>
                </button>
              </div>
            </section>
          ) : null}

          {/* Model 2: Independent Face Recognition Model Toggle (Md3Switch) */}
          <div className="setup-face-card md3-setup-surface">
            <div className="setup-face-info">
              <span className="setup-option-icon md3-setup-icon">
                <UserFocus size={17} />
              </span>
              <div>
                <strong>
                  {t(
                    `2. Face Recognition Model (Optional · InsightFace ${status.face_model_name} · ~15 MB)`,
                    `二、人脸识别模型（可选 · 独立轻模型 InsightFace ${status.face_model_name} · 约 15 MB）`,
                  )}
                </strong>
                <p className="hint" style={{ margin: "2px 0 0" }}>
                  {t(
                    "Used only for 'Search by Face' & auto people clustering. Runs locally offline; disable anytime to save memory.",
                    "专门用于「按脸搜人」与自动人物聚类（与上方向量模型完全独立），不需要可直接关闭省内存。",
                  )}
                </p>
              </div>
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
              <span style={{ fontSize: 12, color: faceEnabled ? "var(--color-gold)" : "var(--color-faint)" }}>
                {faceEnabled ? t("Enabled", "已开启") : t("Disabled", "暂不开启")}
              </span>
              <Md3Switch
                on={faceEnabled}
                onChange={setFaceEnabled}
                disabled={busy}
                label={t("Face recognition model", "人脸识别模型")}
              />
            </div>
          </div>

          {mustBlock ? (
            <footer className="setup-gate-footer">
              <Lock size={13} />
              <span>
                {t(
                  "Initialization is required once on first launch. Once connected, CineVec unlocks automatically and remembers your choice.",
                  "首次启动需完成一次接入；验证通过后自动解锁进入主界面并永久记住配置，下次双击秒开。",
                )}
              </span>
            </footer>
          ) : null}
        </div>
      </div>
    </Portal>
  );
}
