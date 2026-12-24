import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, setPrivacyUnlockToken } from "./api";

const BLUR_STORAGE_KEY = "cinevec_privacy_blur";
const AUTO_BLUR_STORAGE_KEY = "cinevec_auto_blur_hide";
const DEFAULT_TITLE = "CineVec";
const DECOY_TITLE = "System Telemetry Monitor";

type PrivacyContextValue = {
  blurEnabled: boolean;
  autoBlurOnHide: boolean;
  bossMode: boolean;
  incognito: boolean;
  pinConfigured: boolean;
  vaultUnlocked: boolean;
  privateCount: number;
  toggleBlur: () => void;
  setBlurEnabled: (v: boolean) => void;
  setAutoBlurOnHide: (v: boolean) => void;
  toggleIncognito: () => void;
  enterBossMode: () => void;
  exitBossMode: () => void;
  toggleBossMode: () => void;
  refreshPrivacy: () => Promise<void>;
  setVaultPin: (pin: string, currentPin?: string) => Promise<void>;
  unlockVault: (pin: string) => Promise<void>;
  lockVault: () => Promise<void>;
};

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

function pauseAllMedia() {
  try {
    document.querySelectorAll("video, audio").forEach((el) => {
      const media = el as HTMLMediaElement;
      if (!media.paused) media.pause();
    });
  } catch {
    // ignore DOM errors
  }
}

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [blurEnabled, setBlurState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(BLUR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [autoBlurOnHide, setAutoBlurState] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(AUTO_BLUR_STORAGE_KEY);
      return saved === "1";
    } catch {
      return false;
    }
  });
  const [bossMode, setBossMode] = useState(false);
  const [incognito, setIncognito] = useState(false);
  const [pinConfigured, setPinConfigured] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [privateCount, setPrivateCount] = useState(0);

  const setBlurEnabled = useCallback((v: boolean) => {
    setBlurState(v);
    try {
      window.localStorage.setItem(BLUR_STORAGE_KEY, v ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, []);

  const setAutoBlurOnHide = useCallback((v: boolean) => {
    setAutoBlurState(v);
    try {
      window.localStorage.setItem(AUTO_BLUR_STORAGE_KEY, v ? "1" : "0");
    } catch {
      // ignore
    }
  }, []);

  const toggleBlur = useCallback(() => {
    setBlurEnabled(!blurEnabled);
  }, [blurEnabled, setBlurEnabled]);

  const toggleIncognito = useCallback(() => {
    setIncognito((v) => !v);
  }, []);

  const refreshPrivacy = useCallback(async () => {
    try {
      const st = await api.privacyStatus();
      setPinConfigured(st.pin_configured);
      setVaultUnlocked(st.unlocked);
      setPrivateCount(st.private_count);
    } catch {
      // ignore when backend not reachable
    }
  }, []);

  const lockVault = useCallback(async () => {
    setVaultUnlocked(false);
    setPrivateCount(0);
    try {
      await api.lockPrivacy();
    } catch {
      // ignore
    } finally {
      setPrivacyUnlockToken(null);
    }
  }, []);

  const setVaultPin = useCallback(async (pin: string, currentPin?: string) => {
    const res = await api.setPrivacyPin(pin, currentPin);
    if (res.unlock_token) {
      setPrivacyUnlockToken(res.unlock_token);
    }
    setPinConfigured(true);
    setVaultUnlocked(true);
    await refreshPrivacy();
  }, [refreshPrivacy]);

  const unlockVault = useCallback(async (pin: string) => {
    const res = await api.unlockPrivacy(pin);
    if (res.unlock_token) {
      setPrivacyUnlockToken(res.unlock_token);
    }
    setVaultUnlocked(true);
    await refreshPrivacy();
  }, [refreshPrivacy]);

  const enterBossMode = useCallback(() => {
    pauseAllMedia();
    void lockVault();
    setBossMode(true);
  }, [lockVault]);

  const exitBossMode = useCallback(() => {
    setBossMode(false);
  }, []);

  const toggleBossMode = useCallback(() => {
    if (!bossMode) {
      pauseAllMedia();
      void lockVault();
      setBossMode(true);
    } else {
      setBossMode(false);
    }
  }, [bossMode, lockVault]);

  // Mount data-privacy on <html> so ALL <Portal> overlays (ScreeningRoom, dialogs) inherit Safe Blur!
  useEffect(() => {
    const root = document.documentElement;
    if (blurEnabled) {
      root.setAttribute("data-privacy", "blur");
    } else {
      root.removeAttribute("data-privacy");
    }
    return () => {
      root.removeAttribute("data-privacy");
    };
  }, [blurEnabled]);

  useEffect(() => {
    document.title = bossMode ? DECOY_TITLE : DEFAULT_TITLE;
  }, [bossMode]);

  useEffect(() => {
    void refreshPrivacy();
  }, [refreshPrivacy]);

  // Auto-blur & re-lock Protected Space when tab becomes hidden
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (vaultUnlocked) {
          void lockVault();
        }
        if (autoBlurOnHide && !blurEnabled) {
          setBlurEnabled(true);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [autoBlurOnHide, blurEnabled, lockVault, setBlurEnabled, vaultUnlocked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        toggleBlur();
        return;
      }
      if (e.altKey && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        toggleBossMode();
        return;
      }
      if (e.key === "Escape" && bossMode) {
        e.preventDefault();
        exitBossMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bossMode, exitBossMode, toggleBlur, toggleBossMode]);

  return (
    <PrivacyContext.Provider
      value={{
        blurEnabled,
        autoBlurOnHide,
        bossMode,
        incognito,
        pinConfigured,
        vaultUnlocked,
        privateCount,
        toggleBlur,
        setBlurEnabled,
        setAutoBlurOnHide,
        toggleIncognito,
        enterBossMode,
        exitBossMode,
        toggleBossMode,
        refreshPrivacy,
        setVaultPin,
        unlockVault,
        lockVault,
      }}
    >
      {children}
      {bossMode ? (
        <div
          className="boss-decoy-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="System Telemetry Monitor"
          onDoubleClick={exitBossMode}
        >
          <div className="boss-decoy-card">
            <header className="boss-decoy-head">
              <div>
                <strong>NODE TELEMETRY · LOCAL CLUSTER</strong>
                <p>Runtime health &amp; worker pool diagnostics (read-only snapshot)</p>
              </div>
              <button type="button" className="boss-decoy-btn" onClick={exitBossMode}>
                Resume Workspace (Esc)
              </button>
            </header>
            <div className="boss-decoy-grid">
              <div className="boss-decoy-metric">
                <span>API Gateway</span>
                <strong>200 OK · 11ms</strong>
              </div>
              <div className="boss-decoy-metric">
                <span>Vector Index</span>
                <strong>ONLINE · COSINE</strong>
              </div>
              <div className="boss-decoy-metric">
                <span>Worker Queue</span>
                <strong>IDLE · 0 pending</strong>
              </div>
              <div className="boss-decoy-metric">
                <span>Object Store</span>
                <strong>CONNECTED · 32 pool</strong>
              </div>
            </div>
            <pre className="boss-decoy-log">
{`[INFO] healthcheck: sqlite=ok milvus=ok filestore=ok
[INFO] worker-pool: preprocess=idle embed=idle face=idle
[INFO] telemetry: memory_rss=412MB cpu_avg=2.4% uptime=healthy`}
            </pre>
          </div>
        </div>
      ) : null}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy(): PrivacyContextValue {
  const ctx = useContext(PrivacyContext);
  if (!ctx) {
    throw new Error("usePrivacy must be used inside PrivacyProvider");
  }
  return ctx;
}
