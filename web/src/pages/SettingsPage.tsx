import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CheckCircle,
  Clock,
  CloudArrowUp,
  Copy,
  FolderOpen,
  Key,
  Lock,
  MagnifyingGlass,
  Rows,
  SlidersHorizontal,
  Timer,
  Users,
} from "@phosphor-icons/react";
import { api, type SetupStatus } from "../api";
import { useAuth } from "../AuthContext";
import { useI18n } from "../i18n";
import AddFlow from "../components/AddFlow";
import ConnectDrive, { probeLabel } from "../components/ConnectDrive";
import { ArchiveHealthSummaryPanel, WatchedFoldersPanel } from "../components/LibraryPanels";
import PluginCenterPanel from "../components/PluginCenterPanel";
import { Banner, Empty, Md3Tabs, PageHead, Pill } from "../components/ui";
import { EASE, softSpring } from "../motion";
import type { AppSettings, SampleSettings, Source, SystemStatus } from "../types";
import {
  emptyFace,
  emptySearch,
  modeDefs,
  Panel,
  samplingPresets,
  searchStrictnessPresets,
  SETTINGS_TABS,
  type SettingsTab,
} from "./settings/settingsPresets";

export default function SettingsPage() {
  const { lang, t } = useI18n();
  const { auth, refresh: refreshAuth, rememberToken, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab") as SettingsTab | null;
  const activeTab: SettingsTab = rawTab && SETTINGS_TABS.includes(rawTab) ? rawTab : "general";
  const setActiveTab = (tab: SettingsTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === "general") next.delete("tab");
    else next.set("tab", tab);
    setSearchParams(next, { replace: true });
  };
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [setupInfo, setSetupInfo] = useState<SetupStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<SampleSettings | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [s3BrowseSourceId, setS3BrowseSourceId] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState("");
  const [authPass, setAuthPass] = useState("");
  const [authPass2, setAuthPass2] = useState("");
  const [keyMode, setKeyMode] = useState<"preset" | "custom">("custom");
  const [customKey, setCustomKey] = useState("");
  const [confirmChoice, setConfirmChoice] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [apiTokens, setApiTokens] = useState<{ id: string; name: string; token_prefix: string; created_at: string; last_used_at?: string | null }[]>([]);
  const [tokenName, setTokenName] = useState("plugin");
  const [freshToken, setFreshToken] = useState<string | null>(null);

  async function load() {
    try {
      const [st, se, so, tokens, setup] = await Promise.all([
        api.status(),
        api.getSettings(),
        api.sources(),
        api.apiTokens(),
        api.setupStatus().catch(() => null),
      ]);
      setStatus(st);
      setSetupInfo(setup);
      setSettings(se);
      setDraft(se.sample);
      setSources(so.items);
      setApiTokens(tokens.items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to load settings", "加载设置失败"));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveSample() {
    if (!draft || !settings) return;
    setBusy(true);
    setNotice(null);
    try {
      const next = await api.putSettings({
        sample: draft,
        subtitle_merge: settings.subtitle_merge,
        refresh: settings.refresh,
        lifecycle: settings.lifecycle,
        upload: settings.upload,
      });
      setSettings(next);
      setDraft(next.sample);
      setNotice(t("Sampling settings saved. Already processed videos are not re-sampled automatically.", "视频分析设置已保存。已处理过的视频不会自动重新分析。"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Save failed", "保存失败"));
    } finally {
      setBusy(false);
    }
  }

  async function enableAuth() {
    setAuthError(null);
    setBusy(true);
    try {
      const result = await api.enableAuth({
        username: authUser,
        password: authPass,
        password_confirm: authPass2,
        signing_key_mode: "auto",
        confirm_customization: true,
      });
      if (result.token) rememberToken({ token: result.token, username: result.username, expires_in: result.expires_in });
      setAuthPass("");
      setAuthPass2("");
      setCustomKey("");
      setConfirmChoice(false);
      setAuthNotice(t("Authentication enabled.", "登录已开启。"));
      await refreshAuth();
      await load();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t("Failed to enable authentication", "无法开启登录"));
    } finally {
      setBusy(false);
    }
  }

  async function disableAuth() {
    setAuthError(null);
    setBusy(true);
    try {
      await api.disableAuth();
      setAuthNotice(t("Authentication disabled.", "登录已关闭。"));
      await refreshAuth();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t("Failed to disable authentication", "无法关闭登录"));
    } finally {
      setBusy(false);
    }
  }

  async function rotateKey() {
    setAuthError(null);
    setBusy(true);
    try {
      await api.updateSigningKey({
        signing_key_mode: keyMode,
        custom_signing_key: keyMode === "custom" ? customKey : undefined,
        confirm_customization: confirmChoice,
      });
      setCustomKey("");
      setConfirmChoice(false);
      setAuthNotice(t("Signing key rotated. Please sign in again.", "密钥已更新，请重新登录。"));
      logout();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t("Failed to rotate key", "无法更新密钥"));
    } finally {
      setBusy(false);
    }
  }

  function field<K extends keyof SampleSettings>(key: K, value: SampleSettings[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  const cards = status
    ? (
        [
          [t("Local SQLite", "本地数据库"), status.sqlite],
          [t("FFmpeg Sampler", "视频抽帧"), status.ffmpeg ?? settings?.ffmpeg],
          [t("Preview Store", "缩略图存储"), status.file_store ?? settings?.file_store],
          [t("Object Storage", "存储后端"), status.minio_s3],
          [t("Vector DB", "向量库"), status.milvus],
          [t("Vision Model", "多模态模型"), status.embedding_model],
          [t("Face Recognition", "人脸识别"), status.face_recognition],
          [t("Authentication", "登录"), status.auth],
        ] as const
      ).filter((item) => item[1])
    : [];

  function copyPluginSnippet(token: string) {
    const snippet = `CINEVEC_URL=${window.location.origin}\nCINEVEC_TOKEN=${token}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(snippet).then(() => {
        setNotice(t("Plugin connection snippet copied to clipboard.", "已复制插件连接配置（URL + Token）。"));
      });
    }
  }

  return (
    <div className="settings-layout">
      <PageHead
        eyebrow="PREFERENCES"
        title={t("Settings", "设置")}
        desc={t("Cleanly grouped into everyday presets, local watched folders, plugins, storage, security, and maintenance.", "常用预设、本地目录监控、插件、网盘、登录与高级体检已分组收纳，按需切换。")}
      />

      <div className="md3-settings-grid">
        <nav className="md3-settings-nav no-bar" aria-label={t("Settings categories", "设置分类")}>
          <Md3Tabs
            vertical
            ariaLabel={t("Settings categories", "设置分类")}
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { id: "general", label: t("General & Model", "常规与模型") },
              { id: "watch", label: t("Watched Folders", "本地目录监控") },
              { id: "plugins", label: t("Plugin Center", "插件中心") },
              { id: "storage", label: t("Storage & Import", "存储与导入") },
              { id: "security", label: t("Privacy & Security", "隐私与安全") },
              { id: "maintenance", label: t("Health & Maintenance", "健康与维护") },
            ]}
          />
        </nav>

        <div key={activeTab} className="md3-settings-content rise">

      <AnimatePresence>
        {error ? (
          <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Banner kind="danger" title={t("Action failed", "操作失败")}>{error}</Banner>
          </motion.div>
        ) : null}
        {notice ? (
          <motion.div key="notice" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Banner kind="info" title={t("Saved", "已保存")}>{notice}</Banner>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {activeTab === "plugins" ? <PluginCenterPanel /> : null}

      {activeTab === "watch" ? (
        <Panel
          icon={<FolderOpen size={17} />}
          title={t("Local Watched Folders", "本地文件夹自动同步")}
          hint={t("Add local folders to auto-sync new, modified, or deleted files with zero-copy playback.", "添加本地目录后自动同步文件增删，支持零拷贝直连播放。")}
        >
          <WatchedFoldersPanel />
        </Panel>
      ) : null}

      {activeTab === "general" && draft && settings ? (
        <>
        <Panel
          icon={<Lock size={17} />}
          title={t("AI Search Model (Do Not Swap Casually)", "AI 编码模型（建库后请勿随意更换）")}
          hint={t(
            "Once media is indexed, changing the embedding model will invalidate existing vectors and require a full library rebuild.",
            "一旦选定编码模型并开始导入媒体，请勿随意更换模型；不同模型向量维度与空间不兼容，更换后旧索引将无法检索，必须全库重建。",
          )}
          delay={0.02}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div>
              <strong>{setupInfo?.active_model_label || t("Checking model status...", "读取模型状态中...")}</strong>
              {setupInfo?.model_locked ? (
                <span className="soft-tag" style={{ marginLeft: 8 }}>
                  {t(`Locked (${setupInfo.indexed_count} indexed)`, `已锁定（${setupInfo.indexed_count} 条索引）`)}
                </span>
              ) : null}
              <p className="hint" style={{ marginTop: 4 }}>
                {setupInfo?.encoder_message || t("Open the model initialization wizard to download the built-in ONNX model or connect a remote server.", "可打开模型初始化向导一键下载本地内置 ONNX 模型或连接远程编码服务。")}
              </p>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => window.dispatchEvent(new Event("cinevec:open-model-setup"))}
            >
              {t("Configure / View Model", "查看 / 配置编码模型")}
            </button>
          </div>
        </Panel>

        <Panel
          icon={<Timer size={17} />}
          title={t("Video Sampling Density", "视频分析精度")}
          hint={t("Pick a preset for newly imported videos. Existing videos are not re-sampled automatically.", "新导入视频的抽帧密度预设；已经处理完的视频不会自动重抽。")}
          delay={0.04}
        >
          <div className="mode-grid">
            {samplingPresets.map((preset) => {
              const active = draft.mode === "interval_seconds" && Number(draft.interval_seconds) === preset.interval;
              return (
                <button
                  key={preset.key}
                  type="button"
                  className={`mode-card${active ? " active" : ""}`}
                  onClick={() => {
                    const nextSample: SampleSettings = {
                      ...draft,
                      mode: "interval_seconds",
                      interval_seconds: preset.interval,
                    };
                    setDraft(nextSample);
                    setBusy(true);
                    setNotice(null);
                    setError(null);
                    void api
                      .putSettings({
                        sample: nextSample,
                        subtitle_merge: settings.subtitle_merge,
                        refresh: settings.refresh,
                        lifecycle: settings.lifecycle,
                        upload: settings.upload,
                      })
                      .then((next) => {
                        setSettings(next);
                        setDraft(next.sample);
                        setNotice(t("Sampling density saved.", "抽帧密度预设已保存。"));
                      })
                      .catch((err) => setError(err instanceof Error ? err.message : t("Save failed", "保存失败")))
                      .finally(() => setBusy(false));
                  }}
                >
                  <span className="mode-icon"><Clock size={17} /></span>
                  <strong>{t(preset.labelEn, preset.labelZh)}</strong>
                  <span className="mode-hint">{t(preset.hintEn, preset.hintZh)}</span>
                  <AnimatePresence>
                    {active ? (
                      <motion.span
                        className="mode-check"
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0, opacity: 0 }}
                        transition={softSpring}
                      >
                        <CheckCircle size={18} weight="fill" />
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </button>
              );
            })}
          </div>
          {draft.mode !== "interval_seconds" || !samplingPresets.some((p) => p.interval === Number(draft.interval_seconds)) ? (
            <p className="hint" style={{ marginTop: 10 }}>
              {t("Custom sampling active (editable under Advanced Settings).", "当前正在使用自定义抽帧参数（可在下方「高级设置」中修改）。")}
            </p>
          ) : null}
        </Panel>
        </>
      ) : null}

      {activeTab === "general" && settings ? (
        <Panel
          icon={<MagnifyingGlass size={17} />}
          title={t("Search Strictness", "默认匹配精度")}
          hint={t("Controls how aggressively low-confidence matches are filtered out during visual semantic search.", "控制画面语义搜索时对低相关结果的过滤强度，无需手动猜小数阈值。")}
          delay={0.07}
        >
          <div className="mode-grid">
            {searchStrictnessPresets.map((preset) => {
              const cur = settings.search?.score_threshold ?? null;
              const active = preset.threshold === null ? cur === null : cur !== null && Math.abs(cur - preset.threshold) < 0.005;
              return (
                <button
                  key={preset.key}
                  type="button"
                  className={`mode-card${active ? " active" : ""}`}
                  disabled={busy}
                  onClick={() => {
                    const nextSearch = { ...(settings.search ?? emptySearch), score_threshold: preset.threshold };
                    setBusy(true);
                    setNotice(null);
                    setError(null);
                    void api
                      .putSettings({ search: nextSearch })
                      .then((next) => {
                        setSettings(next);
                        setNotice(t("Search strictness saved.", "搜索严格度已保存。"));
                      })
                      .catch((err) => setError(err instanceof Error ? err.message : t("Save failed", "保存失败")))
                      .finally(() => setBusy(false));
                  }}
                >
                  <span className="mode-icon"><MagnifyingGlass size={17} /></span>
                  <strong>{t(preset.labelEn, preset.labelZh)}</strong>
                  <span className="mode-hint">{t(preset.hintEn, preset.hintZh)}</span>
                  <AnimatePresence>
                    {active ? (
                      <motion.span
                        className="mode-check"
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0, opacity: 0 }}
                        transition={softSpring}
                      >
                        <CheckCircle size={18} weight="fill" />
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </button>
              );
            })}
          </div>
        </Panel>
      ) : null}

      {activeTab === "storage" ? (() => {
        const localSources = sources.filter((s) => (s.endpoint || "").startsWith("local://"));
        const s3Sources = sources.filter((s) => !(s.endpoint || "").startsWith("local://"));
        return (
          <>
            <Panel
              icon={<FolderOpen size={17} />}
              title={t("Local Disk Storage", "默认本地存储")}
              hint={t(
                "Uploaded media and local copies are stored directly on disk by default (no MinIO required). In Docker, configure via CINEVEC_STORAGE_LOCAL_DIR and /app/data volume mount.",
                "默认采用纯本地磁盘存储（免 MinIO，低内存占用）。Docker 部署可通过 CINEVEC_STORAGE_LOCAL_DIR 与挂载 /app/data 卷指定宿主机目录。",
              )}
              delay={0.08}
            >
              {localSources.length === 0 ? (
                <p className="hint">{t("Using configured storage backend.", "当前使用自定义外部存储作为默认存放。")}</p>
              ) : (
                <div className="source-list">
                  {localSources.map((source) => (
                    <article className="source-row" key={source.id}>
                      <span className={`source-status${source.last_probe_status === "ok" ? " on" : ""}`} aria-hidden="true" />
                      <div className="grow">
                        <div className="source-title">
                          <strong>{source.name}</strong>
                          <Pill status={source.last_probe_status === "ok" ? "ok" : "unconfigured"}>{probeLabel(source, lang)}</Pill>
                          {source.is_platform_storage ? <span className="soft-tag">{t("Default Storage", "默认存放")}</span> : null}
                        </div>
                        <p className="hint source-meta">
                          {(source.endpoint || "").replace(/^local:\/\//, "")}
                        </p>
                        <p className="hint">
                          {source.last_probe_message || t("Local disk directory ready", "本地目录就绪")}
                        </p>
                      </div>
                      <div className="source-actions">
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => void api.probeSource(source.id).then(load).catch((err: Error) => setError(err.message))}
                        >
                          {t("Verify Writable", "检测可写")}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </Panel>

            <Panel
              icon={<CloudArrowUp size={17} />}
              title={t("S3 Protocol Data Import", "S3 协议数据源导入")}
              hint={t(
                "Connect external S3-compatible buckets (MinIO, R2, OSS, B2, AWS S3) to browse and import media. Strictly read-only: never modifies bucket files, and never auto-deletes assets if the bucket goes offline.",
                "接入外部 S3 协议对象存储（MinIO / Cloudflare R2 / 阿里云 OSS / B2 / AWS S3）直接浏览并导入。严格只读，绝不改动源桶文件；远端断网或对象消失时不会误删已存本地副本。",
              )}
              delay={0.12}
            >
              {s3Sources.length === 0 ? (
                <Empty
                  title={t("No S3 sources connected", "还没有接入 S3 数据源")}
                  action={
                    <button type="button" className="btn primary" onClick={() => setConnectOpen(true)}>
                      {t("Add S3 Source", "添加 S3 存储源")}
                    </button>
                  }
                >
                  {t(
                    "Add an S3 bucket to browse folders, pick videos/photos to index, or run incremental scans.",
                    "添加 S3 存储桶后，可直接浏览目录挑选音视频导入，或执行只读增量变更扫描。",
                  )}
                </Empty>
              ) : (
                <div className="source-list">
                  {s3Sources.map((source, index) => (
                    <motion.article
                      className="source-row"
                      key={source.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45, ease: EASE, delay: index * 0.05 }}
                    >
                      <span className={`source-status${source.last_probe_status === "ok" ? " on" : ""}`} aria-hidden="true" />
                      <div className="grow">
                        <div className="source-title">
                          <strong>{source.name}</strong>
                          <Pill status={source.last_probe_status === "ok" ? "ok" : "unconfigured"}>{probeLabel(source, lang)}</Pill>
                          {source.is_platform_storage ? <span className="soft-tag">{t("Default Storage", "默认存放")}</span> : null}
                          {source.role === "input" ? <span className="soft-tag">{t("Read-only Import", "只读导入")}</span> : null}
                        </div>
                        <p className="hint source-meta">
                          {source.endpoint || t("No endpoint", "没填地址")} · {source.bucket || t("No bucket", "没填桶")}
                        </p>
                        <p className="hint">
                          {source.last_probe_message || (source.secret_configured ? t("Secret saved (not echoed)", "密钥已保存，界面不回显") : t("Secret not set", "还没填密钥"))}
                        </p>
                      </div>
                      <div className="source-actions">
                        <button
                          type="button"
                          className="btn primary"
                          disabled={busy}
                          onClick={() => setS3BrowseSourceId(source.id)}
                        >
                          {t("Browse & Import", "浏览并导入")}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => {
                            void api.refresh(source.id, "")
                              .then(() => setNotice(t("Incremental S3 scan queued (read-only, requires complete listing before flagging missing).", "已提交 S3 只读增量扫描任务（完整列举通过后才标记缺失）。")))
                              .catch((err: Error) => setError(err.message));
                          }}
                        >
                          {t("Scan Changes", "扫描变更")}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={busy}
                          onClick={() => void api.probeSource(source.id).then(load).catch((err: Error) => setError(err.message))}
                        >
                          {t("Test", "测试连接")}
                        </button>
                        {!source.is_platform_storage && source.role !== "input" ? (
                          <button
                            type="button"
                            className="btn ghost"
                            disabled={busy}
                            onClick={() => void api.updateSource(source.id, { is_platform_storage: true }).then(() => load())}
                          >
                            {t("Set Default", "设为默认存放")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn danger ghost"
                          onClick={() => {
                            if (!window.confirm(t("Removes this connection only; files in your S3 bucket are untouched.", "只移除连接配置，绝不删改 S3 桶里的任何原文件。"))) return;
                            void api.deleteSource(source.id).then(() => load());
                          }}
                        >
                          {t("Remove", "移除")}
                        </button>
                      </div>
                    </motion.article>
                  ))}
                </div>
              )}
              {s3Sources.length > 0 ? (
                <div className="panel-actions">
                  <button type="button" className="btn" onClick={() => setConnectOpen(true)}>
                    {t("Add Another S3 Source", "再添加一个 S3 存储源")}
                  </button>
                </div>
              ) : null}
            </Panel>
          </>
        );
      })() : null}

      {activeTab === "security" ? (
      <Panel
        icon={<Lock size={17} />}
        title={t("Authentication (Optional)", "登录（可选）")}
        hint={t("Optional on trusted home LANs. When enabled, both the Web UI and API require sign-in.", "家里局域网可以不开。打开后网页和接口都要同一账号。")}
        delay={0.16}
      >
        {authError ? <Banner kind="danger" title={t("Auth setup failed", "登录设置失败")}>{authError}</Banner> : null}
        {authNotice ? <Banner kind="info" title={t("Updated", "已更新")}>{authNotice}</Banner> : null}

        <div className="auth-status">
          <span className={`source-status${auth?.enabled ? " on" : ""}`} aria-hidden="true" />
          <div className="grow">
            <strong>{auth?.enabled ? t("Authentication Enabled", "登录已开启") : t("Authentication Disabled", "登录已关闭")}</strong>
            <p className="hint">{t("Account:", "账号：")} {auth?.user_configured ? (auth.username || t("Configured", "已设置")) : t("Not set", "尚未设置")}</p>
          </div>
          <Pill status={auth?.enabled ? "ok" : "unconfigured"}>{auth?.enabled ? t("Sign-in required", "需要登录") : t("Open access", "无需登录")}</Pill>
        </div>

        {auth?.enabled ? (
          <div className="form">
            <div className="mode-grid compact">
              <button type="button" className={`mode-card${keyMode === "preset" ? " active" : ""}`} onClick={() => setKeyMode("preset")} disabled={!auth.preset_available}>
                <strong>{t("Use local preset", "沿用本机预设")}</strong>
                <span className="mode-hint">{auth.preset_available ? t("Kept hidden in UI.", "不会在此显示。") : t("No preset available.", "当前没有预设。")}</span>
              </button>
              <button type="button" className={`mode-card${keyMode === "custom" ? " active" : ""}`} onClick={() => setKeyMode("custom")}>
                <strong>{t("Custom key", "自定义密钥")}</strong>
                <span className="mode-hint">{t("At least 16 chars, never committed.", "至少 16 位，不写进仓库。")}</span>
              </button>
            </div>
            {keyMode === "custom" ? (
              <label className="field"><span>{t("New signing key", "新密钥")}</span><input className="input" type="password" autoComplete="off" value={customKey} onChange={(event) => setCustomKey(event.target.value)} /></label>
            ) : null}
            <label className="check-row">
              <input type="checkbox" checked={confirmChoice} onChange={(event) => setConfirmChoice(event.target.checked)} />
              {t("Confirm signing key selection", "我确认这次密钥选择")}
            </label>
            <div className="panel-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => void rotateKey()}>{t("Rotate Key", "更新密钥")}</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => void disableAuth()}>{t("Disable Auth", "关闭登录")}</button>
            </div>
          </div>
        ) : (
          <div className="form">
            <div className="form-grid three">
              <label className="field"><span>{t("Username", "账号")}</span><input className="input" autoComplete="off" value={authUser} onChange={(event) => setAuthUser(event.target.value)} /></label>
              <label className="field"><span>{t("Password (min 8 chars)", "密码（至少 8 位）")}</span><input className="input" type="password" autoComplete="new-password" value={authPass} onChange={(event) => setAuthPass(event.target.value)} /></label>
              <label className="field"><span>{t("Confirm password", "再输一次")}</span><input className="input" type="password" autoComplete="new-password" value={authPass2} onChange={(event) => setAuthPass2(event.target.value)} /></label>
            </div>
            <p className="hint">{t("A high-entropy JWT signing key is generated automatically on the backend.", "后端将自动生成高强度随机签名密钥，无需手动输入。")}</p>
            <div className="panel-actions">
              <button type="button" className="btn primary" disabled={busy || !authUser.trim() || authPass.length < 8 || authPass !== authPass2} onClick={() => void enableAuth()}>{t("Enable Auth", "开启登录")}</button>
            </div>
          </div>
        )}
      </Panel>
      ) : null}

      {activeTab === "plugins" ? (
      <Panel
        icon={<Key size={17} />}
        title={t("Plugin API Tokens", "插件 API Token")}
        hint={t("For external plugins and automation. Full token is shown once upon creation; use as Bearer token for /api/v1.", "用于外部插件与脚本接入。完整 Token 仅在生成时显示一次，请妥善保存。")}
        delay={0.2}
      >
        {freshToken ? (
          <Banner kind="info" title={t("Copy now (shown once)", "请立刻复制（仅显示一次）")}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <code className="token-once">{freshToken}</code>
              <button type="button" className="btn" onClick={() => copyPluginSnippet(freshToken)}>
                <Copy size={14} />
                <span>{t("Copy URL + Token", "一键复制连接配置")}</span>
              </button>
            </div>
          </Banner>
        ) : null}
        {apiTokens.length === 0 ? (
          <p className="hint">{t("No tokens yet.", "还没有 Token。")}</p>
        ) : (
          <div className="source-list">
            {apiTokens.map((item) => (
              <article className="source-row" key={item.id}>
                <div className="grow">
                  <strong>{item.name}</strong>
                  <p className="hint">
                    {item.token_prefix}… · {item.created_at}
                    {item.last_used_at ? ` · ${t("Last used", "最近使用")}: ${item.last_used_at}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn danger ghost"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(t("Revoking immediately invalidates this token for all plugins.", "作废后对应插件将立即失效。"))) return;
                    void api.revokeApiToken(item.id).then(() => load());
                  }}
                >
                  {t("Revoke", "作废")}
                </button>
              </article>
            ))}
          </div>
        )}
        <div className="form" style={{ marginTop: 12 }}>
          <label className="field">
            <span>{t("Name", "名称")}</span>
            <input
              className="input"
              style={{ maxWidth: 360 }}
              value={tokenName}
              onChange={(event) => setTokenName(event.target.value)}
            />
          </label>
          <div className="panel-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setFreshToken(null);
                void api
                  .createApiToken(tokenName)
                  .then((created) => {
                    setFreshToken(created.token);
                    return load();
                  })
                  .catch((err: Error) => setError(err.message))
                  .finally(() => setBusy(false));
              }}
            >
              {t("Generate Token", "生成 Token")}
            </button>
          </div>
        </div>
      </Panel>
      ) : null}

      {activeTab === "general" && settings ? (
        <Panel
          icon={<Users size={17} />}
          title={t("Face Recognition & People Clustering", "人脸识别与人物聚类")}
          hint={t(
            "Enabled by default. Automatically detects faces and clusters people in background jobs; person names sync to asset tags.",
            "默认开启。导入后自动在后台低优先级队列检测人脸并聚类，人物起名后自动同步至资产标签。",
          )}
          delay={0.22}
        >
          <div className="meta-list" style={{ marginBottom: 12 }}>
            <span>
              <Pill status={status?.face_recognition?.enabled ? (status.face_recognition.available ? "ok" : "warn") : "unconfigured"}>
                {status?.face_recognition?.enabled
                  ? status.face_recognition.available
                    ? t("Enabled", "已开启")
                    : t("Unavailable", "模型未就绪")
                  : t("Disabled", "默认关闭")}
              </Pill>
            </span>
            {status?.face_recognition ? (
              <>
                <span>{t("People", "人物")}: {status.face_recognition.people_count}</span>
                <span>{t("Faces", "人脸")}: {status.face_recognition.faces_count}</span>
                <span>{status.face_recognition.message}</span>
              </>
            ) : null}
          </div>

          <div className="settings-grid" style={{ marginBottom: 12 }}>
            <label className="check-row">
              <input
                type="checkbox"
                checked={Boolean(settings.face?.enabled)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    face: { ...(settings.face ?? emptyFace), enabled: e.target.checked },
                  })
                }
              />
              <span>{t("Enable Face Recognition (on by default)", "开启人脸识别（默认开启）")}</span>
            </label>

            <label className="check-row">
              <input
                type="checkbox"
                checked={settings.face?.sync_person_tags ?? true}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    face: { ...(settings.face ?? emptyFace), sync_person_tags: e.target.checked },
                  })
                }
              />
              <span>{t("Sync person names to asset tags", "人物命名自动同步至资产标签")}</span>
            </label>
          </div>

          <div className="panel-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError(null);
                void api
                  .putSettings({ face: settings.face ?? emptyFace })
                  .then((next) => {
                    setSettings(next);
                    setNotice(t("Face recognition settings saved.", "人脸识别设置已保存。"));
                    return load();
                  })
                  .catch((err: Error) => setError(err.message))
                  .finally(() => setBusy(false));
              }}
            >
              {t("Save Face Settings", "保存人脸设置")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !(settings.face?.enabled)}
              onClick={() => {
                setBusy(true);
                setError(null);
                void api
                  .backfillFaces(false)
                  .then((res) => {
                    setNotice(
                      t(
                        `Backfill finished: ${String(res.processed_assets ?? 0)} assets, ${String(res.total_faces ?? 0)} faces.`,
                        `回填完成：扫描 ${String(res.processed_assets ?? 0)} 个媒体，索引 ${String(res.total_faces ?? 0)} 张人脸。`,
                      ),
                    );
                    return load();
                  })
                  .catch((err: Error) => setError(err.message))
                  .finally(() => setBusy(false));
              }}
            >
              {t("Backfill Existing Media", "扫描已有媒体人脸")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError(null);
                void api
                  .reclusterFaces(settings.face?.cluster_threshold)
                  .then((res) => {
                    setNotice(
                      t(
                        `Recluster finished: ${String(res.reassigned_faces ?? 0)} reassigned across ${String(res.people_count ?? 0)} people.`,
                        `重聚类完成：重新分配 ${String(res.reassigned_faces ?? 0)} 张人脸，共 ${String(res.people_count ?? 0)} 个人物。`,
                      ),
                    );
                    return load();
                  })
                  .catch((err: Error) => setError(err.message))
                  .finally(() => setBusy(false));
              }}
            >
              {t("Recluster Unnamed Faces", "重新聚类未命名人脸")}
            </button>
          </div>
        </Panel>
      ) : null}

      {activeTab === "maintenance" ? (
          <div className="advanced" style={{ display: "grid", gap: 18 }}>
            <Panel
              icon={<SlidersHorizontal size={17} />}
              title={t("Archive Health & Backup", "数据维护与备份")}
              hint={t("Check missing covers, untagged items, failed jobs, and export a full metadata snapshot.", "检查缺失封面、未打标签、失败任务并导出元数据备份。")}
            >
              <ArchiveHealthSummaryPanel />
            </Panel>

            <div className="status-grid">
              {cards.map(([name, item], index) => (
                <motion.article
                  className="status-card"
                  key={name}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: EASE, delay: index * 0.03 }}
                >
                  <div className="status-card-head">
                    <h3>{name}</h3>
                    <Pill status={item?.status}>{item?.status === "ok" ? t("OK", "正常") : item?.status}</Pill>
                  </div>
                  <p className="hint">{item?.message}</p>
                </motion.article>
              ))}
            </div>

            {settings?.model ? (
              <div className="panel flat">
                <h3 className="panel-flat-title">
                  <Rows size={15} weight="duotone" aria-hidden="true" />
                  <span>{t("Model & Vector DB", "模型和向量库")}</span>
                </h3>
                <p className="hint">{settings.model.note} {t("Saving sampling settings does not mark the model healthy or switch indexes.", "保存取样不会当成模型已经健康，也不会自动换索引。")}</p>
                <div className="meta-list">
                  <span>{t("Active:", "当前：")} {settings.model.active_family || t("Unset", "未指定")}</span>
                  <span>{t("Endpoint:", "地址：")} {settings.model.http_base_url_configured ? settings.model.http_base_url : t("Not configured", "未配置")}</span>
                </div>
              </div>
            ) : null}

      {draft && settings ? (
              <div className="panel flat">
                <h3 className="panel-flat-title">
                  <SlidersHorizontal size={15} weight="duotone" aria-hidden="true" />
                  <span>{t("Custom Video Sampling & Frame Filter Thresholds", "自定义抽帧模式与帧过滤阈值")}</span>
                </h3>
                <p className="hint">{t("Fine-tune sampling modes, black/blur/duplicate frame filtering, and preview quality.", "精细调整抽帧方式、黑帧/模糊/重复帧过滤阈值与预览图尺寸质量。")}</p>
                <div className="mode-grid" style={{ marginBottom: 12 }}>
                  {modeDefs.map((mode) => {
                    const active = draft.mode === mode.value;
                    return (
                      <button
                        key={mode.value}
                        type="button"
                        className={`mode-card${active ? " active" : ""}`}
                        onClick={() => field("mode", mode.value)}
                      >
                        <span className="mode-icon">{mode.icon}</span>
                        <strong>{t(mode.labelEn, mode.labelZh)}</strong>
                        <span className="mode-hint">{t(mode.hintEn, mode.hintZh)}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="settings-grid settings-grid-4">
                  {draft.mode === "interval_seconds" ? (
                    <label className="field field-span-2"><span>{t("Interval (seconds)", "间隔（秒）")}</span><input className="input" type="number" min={0.1} step={0.1} value={draft.interval_seconds} onChange={(event) => field("interval_seconds", Number(event.target.value))} /></label>
                  ) : null}
                  {draft.mode === "uniform_total" ? (
                    <label className="field field-span-2"><span>{t("Total frames", "总共抽几帧")}</span><input className="input" type="number" min={1} step={1} value={draft.uniform_total} onChange={(event) => field("uniform_total", Number(event.target.value))} /></label>
                  ) : null}
                  {draft.mode === "frames_per_minute" ? (
                    <label className="field field-span-2"><span>{t("Frames per minute", "每分钟帧数")}</span><input className="input" type="number" min={0.1} step={0.1} value={draft.frames_per_minute} onChange={(event) => field("frames_per_minute", Number(event.target.value))} /></label>
                  ) : null}
                  <label className="field"><span>{t("Black frame max mean", "全黑判定")}</span><input className="input" type="number" value={draft.black_max_mean} onChange={(event) => field("black_max_mean", Number(event.target.value))} /></label>
                  <label className="field"><span>{t("White frame min mean", "全白判定")}</span><input className="input" type="number" value={draft.white_min_mean} onChange={(event) => field("white_min_mean", Number(event.target.value))} /></label>
                  <label className="field"><span>{t("Blur max Laplacian var", "严重模糊")}</span><input className="input" type="number" value={draft.blur_max_laplacian_var} onChange={(event) => field("blur_max_laplacian_var", Number(event.target.value))} /></label>
                  <label className="field"><span>{t("Duplicate max MAD", "连续相似")}</span><input className="input" type="number" value={draft.similar_max_mad} onChange={(event) => field("similar_max_mad", Number(event.target.value))} /></label>
                  <label className="field"><span>{t("Preview max edge", "预览最长边")}</span><input className="input" type="number" value={draft.preview_max_edge} onChange={(event) => field("preview_max_edge", Number(event.target.value))} /></label>
                  <label className="field"><span>{t("Preview quality", "预览质量")}</span><input className="input" type="number" value={draft.preview_quality} onChange={(event) => field("preview_quality", Number(event.target.value))} /></label>
                </div>
                <div className="panel-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => void saveSample()}>{t("Save Sampling & Filters", "保存抽帧与过滤阈值")}</button>
                </div>
              </div>
            ) : null}

            {settings ? (
              <div className="panel flat">
                <h3 className="panel-flat-title">
                  <MagnifyingGlass size={15} weight="duotone" aria-hidden="true" />
                  <span>{t("Fine Search, Upload & Face Thresholds", "精细检索、上传上限与人脸聚类阈值")}</span>
                </h3>
                <p className="hint">{t("Visual semantic search returns unified image/video results. Leave score threshold empty to disable cutoff.", "画面语义搜索按相似度统一排序图片与视频；相关阈值留空即为关闭。")}</p>
                <div className="settings-grid settings-grid-4 settings-grid-4-align">
                  <label className="field"><span>{t("Top N", "返回条数")}</span>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      value={settings.search?.top_n ?? 20}
                      onChange={(event) => setSettings({ ...settings, search: { ...(settings.search ?? emptySearch), top_n: Number(event.target.value) } })}
                    />
                  </label>
                  <label className="field"><span>{t("Score threshold (empty = off)", "相关阈值（空为关闭）")}</span>
                    <input
                      className="input"
                      type="number"
                      step={0.01}
                      value={settings.search?.score_threshold ?? ""}
                      onChange={(event) => setSettings({ ...settings, search: { ...(settings.search ?? emptySearch), score_threshold: event.target.value === "" ? null : Number(event.target.value) } })}
                    />
                  </label>
                  <label className="field"><span>{t("Max files per upload (1–500)", "单次最多上传文件数 (1–500)")}</span>
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={500}
                      step={1}
                      value={settings.upload?.max_upload_files ?? 20}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          upload: { max_upload_files: Math.max(1, Math.min(500, Number(event.target.value) || 20)) },
                        })
                      }
                    />
                  </label>
                  <label className="field"><span>{t("Face cluster threshold (0.20–0.85)", "人脸聚类阈值 (0.20–0.85)")}</span>
                    <input
                      className="input"
                      type="number"
                      step={0.01}
                      min={0.2}
                      max={0.85}
                      value={settings.face?.cluster_threshold ?? 0.40}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          face: {
                            ...(settings.face ?? emptyFace),
                            cluster_threshold: Number(e.target.value) || 0.40,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                <div className="panel-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError(null);
                      void api
                        .putSettings({
                          search: settings.search,
                          upload: { max_upload_files: settings.upload?.max_upload_files ?? 20 },
                          face: settings.face ?? emptyFace,
                        })
                        .then((next) => {
                          setSettings(next);
                          setNotice(t("Advanced thresholds saved.", "高级参数已保存。"));
                        })
                        .catch((err) => setError(err instanceof Error ? err.message : t("Save failed", "保存失败")))
                        .finally(() => setBusy(false));
                    }}
                  >
                    {t("Save Advanced Thresholds", "保存高级参数")}
                  </button>
                </div>
              </div>
            ) : null}

            {settings ? (
              <div className="panel flat">
                <h3 className="panel-flat-title">
                  <Timer size={15} weight="duotone" aria-hidden="true" />
                  <span>{t("Source Refresh", "网盘定时同步")}</span>
                </h3>
                <label className="check-row" style={{ marginBottom: 12 }}>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.refresh?.enabled)}
                    onChange={(event) => setSettings({ ...settings, refresh: { ...(settings.refresh ?? { enabled: false, interval_minutes: 60, last_enqueued_at: null, last_completed_at: null, last_result: null, next_due_at: null }), enabled: event.target.checked } })}
                  />
                  {t("Periodically verify bucket objects (off by default)", "定时核对网盘（默认关）")}
                </label>
                <div className="panel-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => void api.putSettings({ refresh: { enabled: Boolean(settings.refresh?.enabled), interval_minutes: settings.refresh?.interval_minutes ?? 60 } }).then(setSettings)}>{t("Save", "保存")}</button>
                </div>
              </div>
            ) : null}
          </div>
      ) : null}
        </div>
      </div>

      <AnimatePresence>
        {connectOpen ? (
          <ConnectDrive
            key="connect"
            onClose={() => setConnectOpen(false)}
            onSaved={() => { void load(); setNotice(t("Saved. Click Test to verify connection, then Browse & Import.", "已保存。请先点「测试连接」，通过后即可「浏览并导入」。")); }}
          />
        ) : null}
      </AnimatePresence>

      <AddFlow
        open={Boolean(s3BrowseSourceId)}
        initialStep="drive"
        initialSourceId={s3BrowseSourceId || undefined}
        onClose={() => {
          setS3BrowseSourceId(null);
          void load();
        }}
      />
    </div>
  );
}
