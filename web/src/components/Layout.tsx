import { useEffect, useState } from "react";
import { NavLink, useLocation, useOutlet } from "react-router-dom";
import { motion } from "motion/react";
import {
  BookOpen,
  Compass,
  Detective,
  DotsThree,
  Eye,
  EyeSlash,
  FilmSlate,
  GearSix,
  Info,
  Lock,
  LockOpen,
  Plug,
  Pulse,
  Question,
  ShieldCheck,
  SignOut,
  Users,
  X,
} from "@phosphor-icons/react";
import { useAuth } from "../AuthContext";
import { usePrivacy } from "../PrivacyContext";
import { api } from "../api";
import { SUPPORTED_LANGS, useI18n, type Lang } from "../i18n";
import { EASE } from "../motion";
import AboutSystemDrawer from "../cinema/AboutSystemDrawer";
import Preloader from "../cinema/Preloader";
import CinemaSelect from "./CinemaSelect";
import CommandPalette from "./CommandPalette";
import FirstRunSetupGate from "./FirstRunSetupGate";
import OnboardingTour, { ONBOARDING_STORAGE_KEY } from "./OnboardingTour";
import RebuildFab from "./RebuildFab";
import { Portal } from "./ui";
import type { PluginNavPage, SystemStatus } from "../types";

export default function Layout() {
  const outlet = useOutlet();
  const location = useLocation();
  const { auth, username, ready: authReady, logout } = useAuth();
  const { blurEnabled, toggleBlur, incognito, toggleIncognito, enterBossMode, pinConfigured, vaultUnlocked, unlockVault, setVaultPin, lockVault } = usePrivacy();
  const { lang, setLang, t } = useI18n();

  const links = [
    { to: "/", label: t("Explore", "首页"), end: true, tour: "nav-explore", icon: <Compass size={20} /> },
    { to: "/library", label: t("Library", "资料库"), end: false, tour: "nav-library", icon: <FilmSlate size={20} /> },
    { to: "/people", label: t("People", "人物"), end: false, tour: "nav-people", icon: <Users size={20} /> },
    { to: "/activity", label: t("Activity", "任务"), end: false, tour: "nav-activity", icon: <Pulse size={20} /> },
    { to: "/settings", label: t("Settings", "设置"), end: false, tour: "nav-settings", icon: <GearSix size={20} /> },
  ];

  const [aboutOpen, setAboutOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pluginPages, setPluginPages] = useState<PluginNavPage[]>([]);
  const [pinInput, setPinInput] = useState("");
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [assetTotal, setAssetTotal] = useState<number | null>(null);
  const [systemReady, setSystemReady] = useState(false);

  const closeTour = (markDone: boolean) => {
    setTourOpen(false);
    if (markDone) {
      try {
        window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
      } catch {
        // ignore storage errors
      }
    }
  };

  async function submitPin(e: React.FormEvent) {
    e.preventDefault();
    if (!pinInput.trim() || pinBusy) return;
    setPinBusy(true);
    setPinErr(null);
    try {
      if (pinConfigured) {
        await unlockVault(pinInput.trim());
      } else {
        await setVaultPin(pinInput.trim());
      }
      setPinInput("");
      setPinOpen(false);
    } catch (err) {
      setPinErr(err instanceof Error ? err.message : t("Invalid PIN", "PIN 码无效"));
    } finally {
      setPinBusy(false);
    }
  }

  const isCinemaHome = location.pathname === "/";

  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      try {
        const [st, list, pnav] = await Promise.all([
          api.status().catch(() => null),
          api.assets({ limit: 1 }).catch(() => null),
          api.pluginNavPages().catch(() => ({ items: [] })),
        ]);
        if (!active) return;
        if (st) setStatus(st);
        if (list) setAssetTotal(list.total);
        if (pnav) setPluginPages(pnav.items || []);
      } finally {
        if (active) setSystemReady(true);
      }
    };
    void loadMeta();
    const onPluginsChanged = () => {
      void api.pluginNavPages().then((res) => active && setPluginPages(res.items || [])).catch(() => undefined);
    };
    window.addEventListener("cinevec:plugins-changed", onPluginsChanged);
    const timer = window.setInterval(() => {
      void api.status().then((st) => active && setStatus(st)).catch(() => undefined);
    }, 15000);
    return () => {
      active = false;
      window.removeEventListener("cinevec:plugins-changed", onPluginsChanged);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === "Escape" && shortcutsOpen) {
        setShortcutsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcutsOpen]);

  const milvusReady = ["ok", "configured"].includes(status?.milvus.status || "");
  const modelReady =
    ["ok", "ready"].includes(status?.embedding_model.status || "") ||
    Boolean(status?.embedding_model.inference_ready);
  const engineOnline = milvusReady && modelReady;

  return (
    <div
      className={`cinema-shell${isCinemaHome ? " is-home" : " is-console"}${vaultUnlocked ? " vault-unlocked" : ""}`}
    >
      <Preloader ready={authReady && systemReady} />

      {/* 浮动极简影院顶部导航栏 */}
      <header className="cinema-hud-bar">
        <NavLink to="/" className="cinema-brand" end>
          <span className="cinema-brand-icon-wrap">
            <img src="/logo-mark.png" alt="" className="cinema-brand-logo" width={24} height={24} />
            <span className={`cinema-brand-dot${engineOnline ? " online" : ""}`} />
          </span>
          <span className="cinema-brand-name">CINEVEC</span>
          <span className="cinema-brand-sub">CINEMA ARCHIVE</span>
        </NavLink>

        <nav className="cinema-nav" aria-label={t("Main navigation", "主导航")}>
          {links.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              data-tour={item.tour}
              className={({ isActive }) => `cinema-nav-link${isActive ? " active" : ""}`}
            >
              <span className="cinema-nav-icon" aria-hidden="true">{item.icon}</span>
              <span className="cinema-nav-label">{item.label}</span>
            </NavLink>
          ))}
          {pluginPages.map((pg) => (
            <NavLink
              key={pg.id}
              to={`/plugins/${pg.id}`}
              className={({ isActive }) => `cinema-nav-link plugin-nav-link${isActive ? " active" : ""}`}
              title={pg.name}
            >
              <span className="cinema-nav-icon" aria-hidden="true"><Plug size={20} /></span>
              <span className="cinema-nav-label">{pg.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="cinema-hud-right">
          {auth?.enabled && username ? (
            <button
              type="button"
              className="cinema-hud-user hud-desktop-only"
              onClick={logout}
              title={t(`Signed in as: ${username} (click to sign out)`, `当前账户: ${username}（点击退出）`)}
            >
              <span>{username}</span>
              <SignOut size={13} />
            </button>
          ) : null}

          <CinemaSelect
            compact
            className="cinema-lang-cselect"
            value={lang}
            options={SUPPORTED_LANGS.map((item) => ({ value: item.code, label: item.label }))}
            onChange={(val) => setLang(val as Lang)}
            ariaLabel={t("Switch language", "切换语言")}
            title={t("Switch language", "切换语言")}
          />

          <button
            type="button"
            className={`cinema-about-btn hud-desktop-only${blurEnabled ? " active" : ""}`}
            onClick={toggleBlur}
            title={t("Privacy Safe Blur (Alt+B · Hover card to peek)", "防窥模糊 (Alt+B · 悬停单卡临时清晰)")}
            aria-label={t("Privacy Safe Blur", "防窥模糊")}
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            {blurEnabled ? <EyeSlash size={13} /> : <Eye size={13} />}
            <span>{blurEnabled ? t("BLUR", "防窥开") : t("SAFE", "防窥")}</span>
          </button>

          <button
            type="button"
            className={`cinema-about-btn hud-desktop-only${incognito ? " active" : ""}`}
            onClick={toggleIncognito}
            title={t("Incognito mode (don't save search history)", "无痕模式（不记录搜索历史）")}
            aria-label={t("Incognito mode", "无痕模式")}
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            <Detective size={13} />
          </button>

          <button
            type="button"
            className="cinema-about-btn hud-desktop-only"
            onClick={enterBossMode}
            title={t("Boss Key / Instant Decoy Screen (Alt+P)", "老板键（一键伪装）(Alt+P)")}
            aria-label={t("Boss Key", "老板键")}
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            <ShieldCheck size={13} />
          </button>

          <button
            type="button"
            className={`cinema-about-btn hud-desktop-only${vaultUnlocked ? " active" : ""}`}
            onClick={() => {
              if (vaultUnlocked) {
                void lockVault();
              } else {
                setPinErr(null);
                setPinInput("");
                setPinOpen(true);
              }
            }}
            title={
              vaultUnlocked
                ? t("Protected Space Unlocked (click to lock)", "私密空间已解锁（点击立即上锁）")
                : t("Protected Space PIN", "私密空间 PIN 锁")
            }
            aria-label={t("Protected Space", "私密空间")}
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            {vaultUnlocked ? <LockOpen size={13} /> : <Lock size={13} />}
          </button>

          <button
            type="button"
            className={`cinema-about-btn hud-desktop-only${shortcutsOpen ? " active" : ""}`}
            onClick={() => setShortcutsOpen(true)}
            title={t("Keyboard shortcuts (?)", "快捷键速查 (?)")}
          >
            ?
          </button>

          <button
            type="button"
            className={`cinema-about-btn hud-desktop-only${tourOpen ? " active" : ""}`}
            onClick={() => setTourOpen(true)}
            title={t("Open onboarding guide", "打开新手引导")}
          >
            {t("GUIDE", "引导")}
          </button>

          <button
            type="button"
            className={`cinema-about-btn hud-desktop-only${aboutOpen ? " active" : ""}`}
            onClick={() => setAboutOpen(true)}
          >
            {t("ABOUT", "关于")}
          </button>

          <button
            type="button"
            className={`cinema-about-btn mobile-menu-btn${mobileMenuOpen || blurEnabled || incognito || vaultUnlocked ? " active" : ""}`}
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={t("More controls", "更多菜单")}
            aria-expanded={mobileMenuOpen}
          >
            <DotsThree size={18} weight="bold" />
          </button>
        </div>
      </header>

      <nav className="cinema-mobile-nav" aria-label={t("Main navigation", "主导航")}>
        {links.map((item) => (
          <NavLink
            key={`m-${item.to}`}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `cinema-mobile-nav-link${isActive ? " active" : ""}`}
          >
            <span className="cinema-mobile-nav-icon" aria-hidden="true">{item.icon}</span>
            <span className="cinema-mobile-nav-label">{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <main className={isCinemaHome ? "cinema-main-home" : "cinema-main-console"}>
        <motion.div
          key={location.pathname}
          className={isCinemaHome ? "cinema-page-home" : "page cinema-page-console"}
          initial={{ opacity: 0, y: isCinemaHome ? 0 : 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: EASE }}
        >
          {outlet}
        </motion.div>
        <RebuildFab />
      </main>

      <CommandPalette />

      <AboutSystemDrawer
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        status={status}
        assetTotal={assetTotal}
      />

      <OnboardingTour open={tourOpen} status={status} onClose={closeTour} />

      {shortcutsOpen ? (
        <Portal>
          <div className="shortcuts-backdrop" onClick={() => setShortcutsOpen(false)}>
            <div role="dialog" aria-modal="true" aria-label={t("Keyboard Shortcuts", "快捷键速查")} className="shortcuts-card" onClick={(e) => e.stopPropagation()}>
              <div className="shortcuts-head">
                <strong>{t("Keyboard Shortcuts", "快捷键速查")}</strong>
                <button type="button" className="dock-icon-btn" onClick={() => setShortcutsOpen(false)} aria-label="Close">
                  ×
                </button>
              </div>
              <div className="shortcuts-grid">
                <div className="shortcut-row"><span>{t("Privacy Safe Blur", "防窥模糊")}</span><kbd>Alt + B</kbd></div>
                <div className="shortcut-row"><span>{t("Boss Key Decoy", "老板键伪装")}</span><kbd>Alt + P</kbd></div>
                <div className="shortcut-row"><span>{t("Paste Image Search", "粘贴图片搜索")}</span><kbd>Ctrl + V</kbd></div>
                <div className="shortcut-row"><span>{t("Shortcuts Help", "快捷键说明")}</span><kbd>?</kbd></div>
                <div className="shortcut-row"><span>{t("Toggle Details Panel", "展开 / 收起详情")}</span><kbd>D / \</kbd></div>
                <div className="shortcut-row"><span>{t("Theater / Fullscreen", "影院模式 / 全屏")}</span><kbd>T / F</kbd></div>
                <div className="shortcut-row"><span>{t("Prev / Next Item", "上一条 / 下一条")}</span><kbd>[ / ]</kbd></div>
                <div className="shortcut-row"><span>{t("Star / Favorite", "收藏")}</span><kbd>S</kbd></div>
                <div className="shortcut-row"><span>{t("Video Seek / Play", "快退 / 播放 / 快进")}</span><kbd>J / K / L</kbd></div>
                <div className="shortcut-row"><span>{t("A-B Loop / Mark Clip", "AB 循环 / 标记片段")}</span><kbd>I / O / M</kbd></div>
                <div className="shortcut-row"><span>{t("Speed / Frame Step", "倍速 / 逐帧步进")}</span><kbd>&lt; &gt; / , .</kbd></div>
                <div className="shortcut-row"><span>{t("Image Rotate / Reset", "旋转 90° / 还原")}</span><kbd>R / 0</kbd></div>
              </div>
            </div>
          </div>
        </Portal>
      ) : null}

      {pinOpen ? (
        <Portal>
          <div className="modal-backdrop" onClick={() => setPinOpen(false)}>
            <form
              role="dialog"
              aria-modal="true"
              aria-label={pinConfigured ? t("Unlock Protected Space", "解锁私密空间") : t("Set Protected Space PIN", "设置私密空间密码")}
              className="modal-card pin-modal"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void submitPin(e)}
            >
              <header className="modal-head">
                <strong>{pinConfigured ? t("Unlock Protected Space", "解锁私密空间") : t("Set Protected Space PIN", "设置私密空间密码")}</strong>
                <button type="button" className="dock-icon-btn" onClick={() => setPinOpen(false)} aria-label="Close">
                  ×
                </button>
              </header>
              <p className="hint" style={{ marginBottom: 12 }}>
                {pinConfigured
                  ? t("Unlock state stays in memory only and auto-locks on Boss Key or tab switch.", "解锁状态仅保存在内存中，触发老板键或切换页面将自动上锁。")
                  : t("Create a 4–12 digit PIN. Protected items stay hidden until unlocked.", "设置 4～12 位数字密码。私密文件在解锁前不会出现在搜索和资料库中。")}
              </p>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                className="input"
                placeholder={t("4–12 digit PIN...", "输入 4～12 位 PIN 码...")}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
              />
              {pinErr ? <p className="hint" style={{ color: "#f87171", marginTop: 8 }}>{pinErr}</p> : null}
              <div className="panel-actions" style={{ marginTop: 14 }}>
                <button type="button" className="btn ghost" onClick={() => setPinOpen(false)}>
                  {t("Cancel", "取消")}
                </button>
                <button type="submit" className="btn primary" disabled={pinBusy || pinInput.trim().length < 4}>
                  {pinBusy ? "..." : pinConfigured ? t("Unlock", "解锁") : t("Save & Unlock", "保存并解锁")}
                </button>
              </div>
            </form>
          </div>
        </Portal>
      ) : null}

      <FirstRunSetupGate />

      {mobileMenuOpen ? (
        <Portal>
          <div
            className="mobile-sheet-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("More controls", "更多功能")}
              className="mobile-sheet-card"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mobile-sheet-head">
                <strong>{t("Quick Controls", "快捷控制")}</strong>
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={t("Close", "关闭")}
                >
                  <X size={16} />
                </button>
              </div>

              {pluginPages.length > 0 ? (
                <div className="mobile-sheet-section">
                  <span className="mobile-sheet-label">{t("Plugins", "插件工作台")}</span>
                  <div className="mobile-sheet-list">
                    {pluginPages.map((pg) => (
                      <NavLink
                        key={pg.id}
                        to={`/plugins/${pg.id}`}
                        className={({ isActive }) => `mobile-sheet-item${isActive ? " active" : ""}`}
                        onClick={() => setMobileMenuOpen(false)}
                      >
                        <Plug size={17} />
                        <span>{pg.label}</span>
                      </NavLink>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="mobile-sheet-section">
                <span className="mobile-sheet-label">{t("Privacy & Security", "隐私与安全")}</span>
                <div className="mobile-sheet-list">
                  <button
                    type="button"
                    className={`mobile-sheet-item${blurEnabled ? " active" : ""}`}
                    onClick={() => {
                      toggleBlur();
                      setMobileMenuOpen(false);
                    }}
                  >
                    {blurEnabled ? <EyeSlash size={17} /> : <Eye size={17} />}
                    <span>{blurEnabled ? t("Privacy Safe Blur: ON", "防窥模糊：已开启") : t("Privacy Safe Blur", "防窥模糊")}</span>
                  </button>
                  <button
                    type="button"
                    className={`mobile-sheet-item${incognito ? " active" : ""}`}
                    onClick={() => {
                      toggleIncognito();
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Detective size={17} />
                    <span>{incognito ? t("Incognito Mode: ON", "无痕模式：已开启") : t("Incognito Mode", "无痕模式")}</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-sheet-item"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      enterBossMode();
                    }}
                  >
                    <ShieldCheck size={17} />
                    <span>{t("Boss Key Decoy", "老板键一键伪装")}</span>
                  </button>
                  <button
                    type="button"
                    className={`mobile-sheet-item${vaultUnlocked ? " active" : ""}`}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (vaultUnlocked) {
                        void lockVault();
                      } else {
                        setPinErr(null);
                        setPinInput("");
                        setPinOpen(true);
                      }
                    }}
                  >
                    {vaultUnlocked ? <LockOpen size={17} /> : <Lock size={17} />}
                    <span>{vaultUnlocked ? t("Lock Protected Space", "锁定私密空间") : t("Protected Space PIN", "私密空间 PIN 锁")}</span>
                  </button>
                </div>
              </div>

              <div className="mobile-sheet-section">
                <span className="mobile-sheet-label">{t("System", "系统")}</span>
                <div className="mobile-sheet-list">
                  <button
                    type="button"
                    className="mobile-sheet-item"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setAboutOpen(true);
                    }}
                  >
                    <Info size={17} />
                    <span>{t("About CineVec", "关于系统")}</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-sheet-item"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setTourOpen(true);
                    }}
                  >
                    <BookOpen size={17} />
                    <span>{t("Onboarding Guide", "新手引导")}</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-sheet-item"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShortcutsOpen(true);
                    }}
                  >
                    <Question size={17} />
                    <span>{t("Keyboard Shortcuts", "快捷键速查")}</span>
                  </button>
                  {auth?.enabled && username ? (
                    <button
                      type="button"
                      className="mobile-sheet-item danger"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        logout();
                      }}
                    >
                      <SignOut size={17} />
                      <span>{t(`Sign out (${username})`, `退出登录 (${username})`)}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </Portal>
      ) : null}
    </div>
  );
}
