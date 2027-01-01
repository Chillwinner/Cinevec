import { useEffect, useState } from "react";
import {
  CheckCircle,
  CloudArrowDown,
  Cpu,
  HardDrives,
  Lock,
  Plug,
  SpinnerGap,
  Warning,
  X,
} from "@phosphor-icons/react";
import { api, type SetupStatus } from "../api";
import { useI18n } from "../i18n";
import { Portal } from "./ui";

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
  const [mirror, setMirror] = useState<"huggingface" | "hf-mirror">("huggingface");
  const [remoteUrl, setRemoteUrl] = useState("http://127.0.0.1:8001");
  const [remotePreset, setRemotePreset] = useState("embeddinggemma2");
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    try {
      const s = await api.setupStatus();
      setStatus(s);
      if (s.remote_url) setRemoteUrl((prev) => (prev === "http://127.0.0.1:8001" ? s.remote_url : prev));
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

  const isLockedLocalSwitch =
    status.model_locked && status.configured && status.active_mode !== "local_onnx";
  const isLockedRemoteSwitch =
    status.model_locked && status.configured && status.active_mode !== "remote_http";

  async function handleStartLocalOnnx() {
    setBusy(true);
    setError(null);
    try {
      const next = await api.setupDownloadLocalOnnx({
        mirror,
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
        confirm_model_switch: confirmSwitch,
      });
      setStatus(next);
      if (!next.setup_required) {
        setManualOpen(false);
      }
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
        aria-label={t("AI Model Initialization", "AI 编码模型初始化")}
      >
        <div className="setup-gate-card">
          <header className="setup-gate-head">
            <div className="setup-gate-title-row">
              <span className="setup-gate-badge">
                <Cpu size={16} />
                <span>{mustBlock ? t("REQUIRED FIRST STEP", "首次使用必做") : t("AI ENCODER", "AI 编码模型")}</span>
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
                ? t("Initialize AI Search Model Before Starting", "开始前，请先完成 AI 编码模型初始化")
                : t("AI Model Configuration", "AI 编码模型配置")}
            </h2>
            <p className="hint">
              {mustBlock
                ? t(
                    "CineVec needs a multimodal vision-text model to index videos and search scenes. Complete one option below to unlock the app — zero Docker or command line required.",
                    "未完成编码模型初始化前，无法导入素材或执行语义搜片。请在下方二选一完成配置，全程点按钮即可，无需 Docker 或命令行。",
                  )
                : t(
                    `Current active model: ${status.active_model_label}`,
                    `当前已启用模型：${status.active_model_label}`,
                  )}
            </p>
          </header>

          {/* Mandatory Model-Lock Warning */}
          <div className="setup-gate-warning">
            <Warning size={18} weight="fill" className="setup-gate-warning-icon" />
            <div>
              <strong>
                {t(
                  "Important: Do NOT switch models after indexing your library!",
                  "重要提醒：选定模型并开始导入媒体后，请勿随意更换编码模型！",
                )}
              </strong>
              <p>
                {t(
                  "Different models use incompatible vector dimensions and spaces (e.g. Local ONNX 512d vs EmbeddingGemma 2 768d). Switching models later will make existing vectors unsearchable until the entire library is re-indexed.",
                  "不同模型的向量维度与特征空间互不兼容（本地内置模型为 512 维，EmbeddingGemma 2 为 768 维）。建库后若更换模型，原有向量将全部无法检索，必须重建全库索引。",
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

          <div className="setup-gate-grid">
            {/* Option 1: Built-in Local ONNX (One-Click Offline) */}
            <section className={`setup-option-card${status.active_mode === "local_onnx" && status.encoder_ready ? " active" : ""}`}>
              <div className="setup-option-top">
                <span className="setup-option-icon"><HardDrives size={18} /></span>
                <span className="soft-tag">{t("Recommended · Zero Docker", "推荐 · 开箱离线可用")}</span>
              </div>
              <h3>{t("Built-in Local ONNX Model", "一键下载本地内置模型")}</h3>
              <p className="hint">
                {t(
                  "Chinese-CLIP ViT-B/16 (ONNX · 512d · ~720 MB). Runs 100% locally on CPU without Docker or GPU. Saved inside data/models/.",
                  "Chinese-CLIP ViT-B/16（ONNX · 512 维 · 约 720 MB）。纯本地 CPU 即可离线运行，免 Docker、免显卡，直接保存在同级 data/models/ 目录。",
                )}
              </p>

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
                  disabled={busy || isDownloading || (isLockedLocalSwitch && !confirmSwitch)}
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

            {/* Option 2: Connect Remote Encoder */}
            <section className={`setup-option-card${status.active_mode === "remote_http" && status.encoder_ready ? " active" : ""}`}>
              <div className="setup-option-top">
                <span className="setup-option-icon"><Plug size={18} /></span>
                <span className="soft-tag">{t("Advanced · GPU / LAN", "进阶 · 显卡机 / Docker")}</span>
              </div>
              <h3>{t("Connect Remote Model Server", "连接已有远程模型服务")}</h3>
              <p className="hint">
                {t(
                  "Connect to an EmbeddingGemma 2 (768d, 100+ languages) or Chinese-CLIP HTTP encoder running on your GPU PC or NAS.",
                  "如果你在局域网显卡机或 Docker 里已启动 EmbeddingGemma 2（768 维，100+ 语言）编码服务，填入地址即可零本地模型开销直连。",
                )}
              </p>

              <div className="setup-remote-fields">
                <label className="field">
                  <span>{t("Encoder URL", "编码服务地址")}</span>
                  <input
                    className="input"
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8001"
                    disabled={busy || isDownloading}
                  />
                </label>
                <label className="field">
                  <span>{t("Model Preset", "模型预设")}</span>
                  <select
                    className="input"
                    value={remotePreset}
                    onChange={(e) => setRemotePreset(e.target.value)}
                    disabled={busy || isDownloading}
                  >
                    <option value="embeddinggemma2">EmbeddingGemma 2 (768d)</option>
                    <option value="chinese_clip">Chinese-CLIP HTTP (512d)</option>
                  </select>
                </label>
              </div>

              <div className="setup-option-foot">
                <button
                  type="button"
                  className="btn"
                  disabled={busy || isDownloading || !remoteUrl.trim() || (isLockedRemoteSwitch && !confirmSwitch)}
                  onClick={() => void handleConnectRemote()}
                >
                  {busy ? <SpinnerGap size={14} className="spin" /> : <Plug size={14} />}
                  <span>{t("Test & Activate", "测试连接并启用")}</span>
                </button>
              </div>
            </section>
          </div>

          {mustBlock ? (
            <footer className="setup-gate-footer">
              <Lock size={13} />
              <span>
                {t(
                  "Initialization is required once on first launch. Once ready, CineVec unlocks automatically and remembers your choice.",
                  "首次启动需完成一次初始化；完成后自动解锁进入主界面并永久记住配置，下次双击秒开。",
                )}
              </span>
            </footer>
          ) : null}
        </div>
      </div>
    </Portal>
  );
}
