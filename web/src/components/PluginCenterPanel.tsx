import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowSquareOut,
  CloudArrowDown,
  Plus,
  PuzzlePiece,
  SpinnerGap,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { Banner, Empty } from "./ui";
import type { InstalledPlugin, MarketplacePlugin, PluginRegistry } from "../types";

export default function PluginCenterPanel() {
  const { t } = useI18n();
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [market, setMarket] = useState<MarketplacePlugin[]>([]);
  const [registries, setRegistries] = useState<PluginRegistry[]>([]);
  const [regUrl, setRegUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uninstallTarget, setUninstallTarget] = useState<InstalledPlugin | null>(null);
  const [excludeAssets, setExcludeAssets] = useState(false);

  function notifyNav() {
    window.dispatchEvent(new Event("cinevec:plugins-changed"));
  }

  async function refresh() {
    setLoading(true);
    try {
      const [inst, mkt] = await Promise.all([
        api.installedPlugins(),
        api.pluginMarketplace().catch(() => ({ items: [], registries: [], errors: [] })),
      ]);
      setInstalled(inst.items || []);
      setMarket(mkt.items || []);
      setRegistries(mkt.registries || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to load plugins", "读取插件列表失败"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleUploadZip(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const p = await api.installPluginZip(file);
      setNotice(t(`Plugin "${p.name}" installed and activated.`, `插件「${p.name}」已安装并立即生效。`));
      await refresh();
      notifyNav();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Install failed", "插件安装失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddRegistry(e: FormEvent) {
    e.preventDefault();
    const cleaned = regUrl.trim();
    if (!cleaned || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.addPluginRegistry(cleaned);
      setRegUrl("");
      setNotice(t("Plugin registry added.", "已添加插件仓库源。"));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to add registry", "添加仓库源失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleInstallFromMarket(item: MarketplacePlugin) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const p = await api.installPluginUrl(item.download_url, item.sha256);
      setNotice(t(`Plugin "${p.name}" installed and activated.`, `插件「${p.name}」已安装并立即生效。`));
      await refresh();
      notifyNav();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Install failed", "插件安装失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggle(p: InstalledPlugin) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.patchPlugin(p.id, { enabled: !p.enabled });
      await refresh();
      notifyNav();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Toggle failed", "切换状态失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmUninstall() {
    if (!uninstallTarget || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uninstallPlugin(uninstallTarget.id, excludeAssets);
      setNotice(
        t(
          `Uninstalled "${uninstallTarget.name}"${res.excluded_assets ? ` (${res.excluded_assets} assets excluded)` : ""}.`,
          `已卸载「${uninstallTarget.name}」${res.excluded_assets ? `（并排除了 ${res.excluded_assets} 条资产）` : ""}。`,
        ),
      );
      setUninstallTarget(null);
      setExcludeAssets(false);
      await refresh();
      notifyNav();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Uninstall failed", "卸载失败"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title-wrap">
          <span className="panel-icon"><PuzzlePiece size={17} /></span>
          <div>
            <h2 className="panel-title">{t("Plugin Center & Marketplace", "插件中心与动态扩展")}</h2>
            <p className="panel-hint">
              {t(
                "Install plugins from any GitHub registry.json URL or local .zip package. Enabled plugins mount directly into CineVec's navigation bar and disappear immediately when uninstalled.",
                "支持添加任意 GitHub 插件仓库源（registry.json）或上传本地 .zip 插件包。安装后自动签发隔离 Token 并立即生效；带工作台的插件会直接出现在顶栏，卸载即消失。",
              )}
            </p>
          </div>
        </div>
      </div>
      {error ? <Banner kind="danger" title={t("Error", "出错了")}>{error}</Banner> : null}
      {notice ? <Banner kind="info" title={t("Done", "完成")}>{notice}</Banner> : null}

      {/* Top Bar: Add Registry URL + Upload Local ZIP */}
      <div className="plugin-center-toolbar">
        <form className="plugin-registry-form" onSubmit={(e) => void handleAddRegistry(e)}>
          <input
            className="input"
            value={regUrl}
            onChange={(e) => setRegUrl(e.target.value)}
            placeholder={t("Add plugin registry URL (https://.../registry.json)...", "粘贴插件仓库源地址 (https://.../registry.json)...")}
            disabled={busy}
          />
          <button type="submit" className="btn" disabled={busy || !regUrl.trim()}>
            <Plus size={14} />
            <span>{t("Add Source", "添加仓库源")}</span>
          </button>
        </form>

        <label className="btn primary" style={{ cursor: "pointer" }}>
          <UploadSimple size={14} />
          <span>{busy ? t("Installing...", "安装中...") : t("Install Local .zip", "导入本地 .zip 插件")}</span>
          <input type="file" accept=".zip" hidden disabled={busy} onChange={(e) => void handleUploadZip(e)} />
        </label>
      </div>

      {/* Configured Registries */}
      {registries.length > 0 ? (
        <div className="plugin-reg-chips">
          {registries.map((r) => (
            <span key={r.id} className="inspector-tag">
              <span title={r.url}>{r.name}</span>
              <button
                type="button"
                onClick={() => void api.removePluginRegistry(r.id).then(() => refresh())}
                aria-label={t("Remove registry", "移除仓库源")}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {/* Installed Plugins */}
      <div style={{ marginTop: 16 }}>
        <div className="eyebrow" style={{ marginBottom: 10 }}>
          {t(`INSTALLED PLUGINS (${installed.length})`, `已安装插件 (${installed.length})`)}
        </div>
        {loading ? (
          <p className="hint"><SpinnerGap size={14} className="spin" /> {t("Loading...", "读取中...")}</p>
        ) : installed.length === 0 ? (
          <Empty title={t("No plugins installed yet", "暂未安装任何插件")}>
            {t("Upload a local .zip plugin package or add a GitHub registry source above.", "上传本地 .zip 插件包，或在上方添加 GitHub 插件仓库源一键安装。")}
          </Empty>
        ) : (
          <div className="plugin-cards-grid">
            {installed.map((p) => (
              <article key={p.id} className={`plugin-card${p.enabled ? "" : " disabled"}`}>
                <div className="plugin-card-head">
                  <div>
                    <strong>{p.name}</strong>
                    <span className="plugin-ver">v{p.version}</span>
                  </div>
                  <div className="plugin-caps">
                    {p.capabilities.map((cap) => (
                      <span key={cap} className="plugin-cap-pill">{cap}</span>
                    ))}
                  </div>
                </div>
                <p className="hint" style={{ margin: "6px 0 12px" }}>{p.description || p.id}</p>
                <div className="plugin-card-actions">
                  {p.enabled && p.nav_entry ? (
                    <Link className="btn primary" to={`/plugins/${p.id}`}>
                      <ArrowSquareOut size={13} />
                      <span>{t("Open", "打开页面")}</span>
                    </Link>
                  ) : null}
                  <button type="button" className="btn" disabled={busy} onClick={() => void handleToggle(p)}>
                    {p.enabled ? t("Disable", "停用") : t("Enable", "启用")}
                  </button>
                  <button
                    type="button"
                    className="btn danger ghost"
                    disabled={busy}
                    onClick={() => {
                      setUninstallTarget(p);
                      setExcludeAssets(false);
                    }}
                  >
                    <Trash size={13} />
                    <span>{t("Uninstall", "卸载")}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Marketplace Catalog */}
      {market.length > 0 ? (
        <div style={{ marginTop: 20 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>
            {t(`MARKETPLACE (${market.length})`, `仓库可安装插件 (${market.length})`)}
          </div>
          <div className="plugin-cards-grid">
            {market.map((m) => (
              <article key={`${m.registry_id}-${m.id}`} className="plugin-card">
                <div className="plugin-card-head">
                  <div>
                    <strong>{m.name}</strong>
                    <span className="plugin-ver">v{m.version}</span>
                  </div>
                  <span className="plugin-cap-pill">{m.registry_name}</span>
                </div>
                <p className="hint" style={{ margin: "6px 0 12px" }}>{m.description}</p>
                <div className="plugin-card-actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy || !m.download_url}
                    onClick={() => void handleInstallFromMarket(m)}
                  >
                    <CloudArrowDown size={14} />
                    <span>
                      {m.installed
                        ? m.installed_version !== m.version
                          ? t("Update", "更新")
                          : t("Reinstall", "重新安装")
                        : t("Install", "一键安装")}
                    </span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : null}

      {/* Uninstall 2-option confirm */}
      {uninstallTarget ? (
        <div className="plugin-uninstall-confirm">
          <strong>{t(`Uninstall "${uninstallTarget.name}"?`, `确认卸载「${uninstallTarget.name}」？`)}</strong>
          <label className="check-row" style={{ margin: "8px 0" }}>
            <input
              type="checkbox"
              checked={excludeAssets}
              onChange={(e) => setExcludeAssets(e.target.checked)}
            />
            <span>{t("Also exclude all assets imported by this plugin", "同时排除该插件已导入的全部资产（不勾选则保留已入库资料）")}</span>
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn danger" disabled={busy} onClick={() => void handleConfirmUninstall()}>
              {t("Confirm Uninstall", "确认卸载")}
            </button>
            <button type="button" className="btn ghost" onClick={() => setUninstallTarget(null)}>
              {t("Cancel", "取消")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
