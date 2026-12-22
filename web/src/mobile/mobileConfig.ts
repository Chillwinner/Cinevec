export type MobilePrefs = {
  fallbackServerUrl: string;
  autoLockOnBackground: boolean;
  defaultMuted: boolean;
  safeBlurDefault: boolean;
  dataSaverThumbs: boolean;
};

const PREFS_KEY = "cinevec_mobile_prefs_v1";

const DEFAULT_PREFS: MobilePrefs = {
  fallbackServerUrl: "",
  autoLockOnBackground: true,
  defaultMuted: true,
  safeBlurDefault: false,
  dataSaverThumbs: true,
};

export function loadMobilePrefs(): MobilePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<MobilePrefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveMobilePrefs(next: MobilePrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function isCapacitorNative(): boolean {
  const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  return Boolean(w.Capacitor?.isNativePlatform?.());
}

/**
 * Converts a Telegram web URL (https://t.me/channel/123 or https://t.me/c/123456/789)
 * into a native Telegram Deep Link (tg://resolve?... or tg://privatepost?...) so Android
 * opens the installed Telegram app directly at that exact message.
 */
export function buildTelegramDeepLink(sourceUrl?: string | null): string | null {
  if (!sourceUrl) return null;
  const trimmed = sourceUrl.trim();
  if (/^tg:\/\//i.test(trimmed)) return trimmed;

  // Private supergroup / channel message: https://t.me/c/1234567890/42
  const privMatch = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/c\/(\d+)\/(\d+)/i);
  if (privMatch) {
    return `tg://privatepost?channel=${privMatch[1]}&post=${privMatch[2]}`;
  }

  // Public channel / group message: https://t.me/username/42
  const pubPostMatch = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,})\/(\d+)/i);
  if (pubPostMatch && pubPostMatch[1].toLowerCase() !== "c" && pubPostMatch[1].toLowerCase() !== "s") {
    return `tg://resolve?domain=${pubPostMatch[1]}&post=${pubPostMatch[2]}`;
  }

  // Public channel /s/username/42 preview link
  const sPostMatch = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/s\/([A-Za-z0-9_]{3,})\/(\d+)/i);
  if (sPostMatch) {
    return `tg://resolve?domain=${sPostMatch[1]}&post=${sPostMatch[2]}`;
  }

  // Public channel root: https://t.me/username
  const pubRootMatch = trimmed.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,})\/?$/i);
  if (pubRootMatch) {
    return `tg://resolve?domain=${pubRootMatch[1]}`;
  }

  return null;
}

export function isTelegramUrl(sourceUrl?: string | null): boolean {
  if (!sourceUrl) return false;
  return /^(?:tg:\/\/|https?:\/\/(?:t\.me|telegram\.me)\/)/i.test(sourceUrl.trim());
}

/**
 * Attempts to open the native Telegram app via tg:// deep link.
 * Falls back cleanly to opening the https://t.me/... URL if Telegram is not installed
 * or when previewing in a desktop browser.
 */
export function openExternalOrTelegram(sourceUrl: string): void {
  const trimmed = sourceUrl.trim();
  if (!trimmed) return;
  const deepLink = buildTelegramDeepLink(trimmed);
  if (!deepLink) {
    window.open(trimmed, "_blank", "noopener,noreferrer");
    return;
  }

  let appOpened = false;
  const onVisibility = () => {
    if (document.hidden) appOpened = true;
  };
  document.addEventListener("visibilitychange", onVisibility, { once: true });

  // Trigger native Android intent / tg:// scheme
  window.location.href = deepLink;

  // Fallback to web link if the browser stayed in foreground
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onVisibility);
    if (!appOpened && /^https?:\/\//i.test(trimmed)) {
      window.open(trimmed, "_blank", "noopener,noreferrer");
    }
  }, 750);
}
