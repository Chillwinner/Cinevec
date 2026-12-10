import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

const BLUR_STORAGE_KEY = "cinevec_privacy_blur";
const DEFAULT_TITLE = "CineVec";
const DECOY_TITLE = "System Telemetry Monitor";

type PrivacyContextValue = {
  blurEnabled: boolean;
  bossMode: boolean;
  toggleBlur: () => void;
  setBlurEnabled: (v: boolean) => void;
  enterBossMode: () => void;
  exitBossMode: () => void;
  toggleBossMode: () => void;
};

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

function pauseAllMedia() {
  try {
    document.querySelectorAll("video, audio").forEach((el) => {
      const media = el as HTMLMediaElement;
      if (!media.paused) media.pause();
      media.muted = true;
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
  const [bossMode, setBossMode] = useState(false);
  const lastEscRef = useRef<number>(0);

  const setBlurEnabled = useCallback((v: boolean) => {
    setBlurState(v);
    try {
      window.localStorage.setItem(BLUR_STORAGE_KEY, v ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleBlur = useCallback(() => {
    setBlurEnabled(!blurEnabled);
  }, [blurEnabled, setBlurEnabled]);

  const enterBossMode = useCallback(() => {
    pauseAllMedia();
    setBossMode(true);
  }, []);

  const exitBossMode = useCallback(() => {
    setBossMode(false);
  }, []);

  const toggleBossMode = useCallback(() => {
    setBossMode((cur) => {
      if (!cur) pauseAllMedia();
      return !cur;
    });
  }, []);

  useEffect(() => {
    document.title = bossMode ? DECOY_TITLE : DEFAULT_TITLE;
  }, [bossMode]);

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
      if (e.key === "Escape") {
        if (bossMode) {
          e.preventDefault();
          exitBossMode();
          return;
        }
        const now = Date.now();
        if (now - lastEscRef.current < 420) {
          lastEscRef.current = 0;
          enterBossMode();
        } else {
          lastEscRef.current = now;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bossMode, enterBossMode, exitBossMode, toggleBlur, toggleBossMode]);

  return (
    <PrivacyContext.Provider
      value={{
        blurEnabled,
        bossMode,
        toggleBlur,
        setBlurEnabled,
        enterBossMode,
        exitBossMode,
        toggleBossMode,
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
