import { FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowsClockwise,
  CalendarBlank,
  CaretRight,
  Check,
  Cloud,
  CloudArrowDown,
  FilmStrip,
  FolderOpen,
  Folders,
  FolderSimple,
  GearSix,
  ImageSquare,
  Info,
  LinkSimple,
  Lock,
  MagnifyingGlass,
  Play,
  QrCode,
  Robot,
  SignOut,
  SpinnerGap,
  Star,
  Stop,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { usePrivacy } from "../PrivacyContext";
import CinemaSelect from "../components/CinemaSelect";
import PluginImportPipeline from "../components/PluginImportPipeline";
import { Banner, Empty, PageHead, Portal } from "../components/ui";
import { formatDuration } from "../utils/formatDuration";
import type { InstalledPlugin, PluginCandidate, PluginConfigField, PluginRun } from "../types";

type ChatEntry = {
  id: string;
  title: string;
  username?: string;
  kind?: string;
  unread?: number;
  platform?: string;
  media_count?: number;
  photo_count?: number;
  video_count?: number;
};

type AuthState = {
  authenticated: boolean;
  account?: string;
  qr_data_url?: string;
  need_code?: boolean;
  need_2fa?: boolean;
  phone_code_hash?: string;
  message?: string;
};

type CloudFolder = {
  name: string;
  path: string;
};

type CloudMediaItem = {
  ref_id: string;
  name: string;
  path: string;
  kind: "video" | "image";
  size_bytes?: number | null;
  duration_seconds?: number | null;
  thumb_url?: string | null;
  thumb_is_proxy?: boolean;
  modified?: string | null;
  already_imported?: boolean;
};

const CLOUD_PAGE_SIZE = 24;

type CloudMediaTileProps = {
  item: CloudMediaItem;
  idx: number;
  picked: boolean;
  resolvedThumb: string | null;
  broken: boolean;
  importedLabel: string;
  onToggle: (refId: string, idx: number, shiftKey: boolean) => void;
  onThumbError: (refId: string) => void;
};

const CloudMediaTile = memo(function CloudMediaTile({
  item,
  idx,
  picked,
  resolvedThumb,
  broken,
  importedLabel,
  onToggle,
  onThumbError,
}: CloudMediaTileProps) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dur = item.kind === "video" ? formatDuration(item.duration_seconds) : null;
  const showImg = Boolean(resolvedThumb) && !broken;
  const isWaitingProxy = Boolean(item.thumb_is_proxy && item.thumb_url && !resolvedThumb && !broken);
  const sizeText = fmtBytes(item.size_bytes);

  useEffect(() => {
    const el = imgRef.current;
    if (resolvedThumb && el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else if (!resolvedThumb) {
      setLoaded(false);
    }
  }, [resolvedThumb]);

  return (
    <article
      role="checkbox"
      aria-checked={picked}
      aria-label={item.name}
      tabIndex={0}
      className={`lib-tile cloud-media-tile${picked ? " is-checked checked" : ""}${item.already_imported ? " is-imported" : ""}`}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onToggle(item.ref_id, idx, e.shiftKey);
        }
      }}
      onClick={(e) => onToggle(item.ref_id, idx, e.shiftKey)}
    >
      <div className="lib-thumb-wrap">
        {showImg ? (
          <>
            {!loaded ? <div className="lib-thumb cloud-thumb-skeleton" aria-hidden="true" /> : null}
            <img
              ref={imgRef}
              className={`lib-thumb cloud-thumb-img${loaded ? " is-loaded" : ""}`}
              src={resolvedThumb!}
              alt={item.name}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              onLoad={() => setLoaded(true)}
              onError={() => onThumbError(item.ref_id)}
            />
          </>
        ) : isWaitingProxy ? (
          <div className="lib-thumb cloud-thumb-skeleton" aria-hidden="true" />
        ) : (
          <div className="lib-thumb lib-thumb-empty">
            {item.kind === "video" ? <FilmStrip size={26} /> : <ImageSquare size={26} />}
          </div>
        )}
        <span className={`lib-check${picked ? " on" : ""}`} aria-hidden="true">
          {picked ? <Check size={12} weight="bold" /> : null}
        </span>
        {dur ? <span className="duration-badge">{dur}</span> : null}
        {item.already_imported ? (
          <span className="plugin-imported-tag">{importedLabel}</span>
        ) : null}
        <div className="lib-cap cloud-media-cap">
          <span className="cloud-media-name" title={item.name}>
            {item.name}
          </span>
          {sizeText ? <span className="cloud-media-size">{sizeText}</span> : null}
        </div>
      </div>
    </article>
  );
});

type CloudFavorite = {
  path: string;
  label: string;
};

function fmtBytes(n?: number | null) {
  if (!n || n <= 0) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function normalizeCloudPath(raw?: string | null): string {
  const s = String(raw || "/").trim().replace(/\\/g, "/");
  if (!s || s === "/") return "/";
  const withLead = s.startsWith("/") ? s : `/${s}`;
  return withLead.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
}

function parentCloudPath(raw: string): string {
  const norm = normalizeCloudPath(raw);
  if (norm === "/") return "/";
  const idx = norm.lastIndexOf("/");
  if (idx <= 0) return "/";
  return norm.slice(0, idx) || "/";
}

function extractCloudMonthKey(raw?: string | number | null): string {
  if (raw == null || raw === "") return "";
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    }
    return "";
  }
  const s = String(raw).trim();
  if (!s) return "";
  const match = s.match(/^(\d{4})[-/](\d{1,2})/);
  if (match) {
    const yr = Number(match[1]);
    const mo = Number(match[2]);
    if (yr >= 1970 && yr <= 2100 && mo >= 1 && mo <= 12) {
      return `${yr}-${String(mo).padStart(2, "0")}`;
    }
  }
  const num = Number(s);
  if (Number.isFinite(num) && num > 1e8) {
    return extractCloudMonthKey(num);
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return "";
}

function formatCloudFolderLabel(folderPath: string, rootLabel: string): string {
  const norm = normalizeCloudPath(folderPath);
  if (norm === "/") return rootLabel;
  return norm.replace(/^\/+/, "").split("/").filter(Boolean).join(" / ");
}

function cloudBaseName(path: string): string {
  const norm = normalizeCloudPath(path);
  if (norm === "/") return "/";
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] || norm;
}

function splitCloudBreadcrumbs(raw: string): { label: string; path: string }[] {
  const norm = normalizeCloudPath(raw);
  const crumbs: { label: string; path: string }[] = [{ label: "", path: "/" }];
  if (norm === "/") return crumbs;
  const parts = norm.split("/").filter(Boolean);
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

function normalizeCloudFavorites(raw: unknown): CloudFavorite[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CloudFavorite[] = [];
  for (const entry of raw) {
    let path = "";
    let label = "";
    if (typeof entry === "string") {
      path = normalizeCloudPath(entry);
      label = cloudBaseName(path);
    } else if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      path = normalizeCloudPath(String(obj.path || obj.dir || ""));
      label = String(obj.label || obj.name || obj.title || cloudBaseName(path));
    }
    if (!path || path === "/" || seen.has(path)) continue;
    seen.add(path);
    out.push({ path, label: label || cloudBaseName(path) });
  }
  return out;
}

const CLOUD_SCHEMA_I18N: Record<
  string,
  {
    label: [string, string];
    help?: [string, string];
    placeholder?: [string, string];
  }
> = {
  prefer_proxy: {
    label: ["Prefer Alist proxy (/p/)", "优先使用代理链接（/p/）"],
    help: [
      "Route playback and downloads through OpenList/Alist proxy to avoid cloud hotlink 403 errors.",
      "优先走 OpenList / Alist 的 /p/ 代理地址，避免网盘防盗链导致 403 无法播放。",
    ],
  },
  concurrency: {
    label: ["Concurrency (1–3)", "并发数（1–3）"],
  },
  fast_thumb_only: {
    label: ["Fast thumbnail mode", "仅拉取快速缩略图"],
    help: [
      "Prefer provider thumbnails for faster indexing on slow cloud drives.",
      "导入时优先使用网盘自带缩略图，加快慢速网盘的索引速度。",
    ],
  },
  default_tags: {
    label: ["Default tags", "默认标签"],
    help: [
      "Comma-separated tags automatically applied to imported items.",
      "用逗号分隔，导入时自动为素材打上这些标签。",
    ],
    placeholder: ["e.g. cloud, movie", "例如：网盘, 电影"],
  },
  default_private: {
    label: ["Import as private", "默认设为私密"],
    help: [
      "Newly imported items will be placed in the protected vault.",
      "导入后默认放入私密空间，解锁后才可见。",
    ],
  },
};

function formatCloudError(err: unknown, fallback: string, lang?: string): string {
  const isEn = lang === "en";
  let msg = "";
  if (err instanceof Error) {
    msg = err.message || "";
  } else if (typeof err === "string") {
    msg = err;
  } else if (err && typeof err === "object") {
    const obj = err as Record<string, unknown>;
    msg = String(obj.message || obj.error || obj.detail || "");
  }
  msg = msg.trim();
  if (!msg) return fallback;
  if (msg.startsWith("{") || msg.startsWith("[")) {
    try {
      const parsed = JSON.parse(msg) as Record<string, unknown>;
      const inner = String(parsed.detail || parsed.message || parsed.error || "").trim();
      if (inner && !inner.startsWith("{")) msg = inner;
      else return fallback;
    } catch {
      return fallback;
    }
  }
  if (/failed to fetch|networkerror/i.test(msg)) {
    return isEn
      ? "Network error. Make sure the URL is reachable and the CineVec backend is running."
      : "网络连接失败，请确认地址可访问且 CineVec 后端正在运行。";
  }
  if (isEn) {
    if (/连不上|无法连接|连接失败/.test(msg)) {
      return "Could not reach the OpenList / Alist server. Check the URL and network.";
    }
    if (/账号或密码|密码错误|认证失败|令牌/.test(msg)) {
      return "Invalid username, password, or access token.";
    }
    if (/没有查看|无权限|权限不足/.test(msg)) {
      return "You do not have permission to view this directory.";
    }
  }
  if (/401|unauthorized|token|password|登录/i.test(msg) && msg.length > 120) {
    return isEn
      ? "Authentication required. Please check your username, password, or access token."
      : "该目录需要账号密码或访问令牌验证，请检查后重试。";
  }
  return msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
}

function normalizeCloudDirResponse(data: Record<string, unknown>, fallbackPath: string): {
  path: string;
  folders: CloudFolder[];
  media: CloudMediaItem[];
  favorites?: CloudFavorite[];
} {
  const path = normalizeCloudPath(String(data.path || data.current_path || fallbackPath || "/"));
  const folders: CloudFolder[] = [];
  const media: CloudMediaItem[] = [];
  const seenFolders = new Set<string>();
  const seenMedia = new Set<string>();

  const pushFolder = (raw: Record<string, unknown>) => {
    const name = String(raw.name || raw.title || "").trim();
    const fPath = normalizeCloudPath(String(raw.path || (path === "/" ? `/${name}` : `${path}/${name}`)));
    if (!fPath || fPath === "/" || seenFolders.has(fPath)) return;
    seenFolders.add(fPath);
    folders.push({ name: name || cloudBaseName(fPath), path: fPath });
  };

  const pushMedia = (raw: Record<string, unknown>) => {
    const name = String(raw.name || raw.title || "").trim() || "未命名文件";
    const mPath = normalizeCloudPath(String(raw.path || (path === "/" ? `/${name}` : `${path}/${name}`)));
    const refId = String(raw.ref_id || raw.id || mPath);
    if (seenMedia.has(refId)) return;
    seenMedia.add(refId);
    const rawKind = String(raw.kind || raw.media_type || raw.type || "").toLowerCase();
    const isVideo =
      rawKind === "video" ||
      rawKind === "2" ||
      /\.(mp4|mkv|mov|webm|avi|m4v|flv|wmv|ts|m2ts)$/i.test(name);
    const sizeRaw = Number(raw.size_bytes ?? raw.size ?? 0);
    const durRaw = Number(raw.duration_seconds ?? raw.duration ?? 0);
    const thumbRaw = raw.thumb_data_url ?? raw.thumb_url ?? raw.thumb ?? raw.cover_url ?? null;
    const modRaw = raw.modified ?? raw.modified_at ?? raw.mtime ?? raw.updated_at ?? raw.date ?? null;
    const modifiedStr =
      typeof modRaw === "string" || typeof modRaw === "number" ? String(modRaw).trim() || null : null;
    media.push({
      ref_id: refId,
      name,
      path: mPath,
      kind: isVideo ? "video" : "image",
      size_bytes: Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : null,
      duration_seconds: Number.isFinite(durRaw) && durRaw > 0 ? durRaw : null,
      thumb_url: typeof thumbRaw === "string" && thumbRaw.trim() ? thumbRaw.trim() : null,
      thumb_is_proxy: Boolean(raw.thumb_is_proxy),
      modified: modifiedStr,
      already_imported: Boolean(raw.already_imported ?? raw.imported),
    });
  };

  const rawFolders = data.folders ?? data.dirs ?? data.directories;
  if (Array.isArray(rawFolders)) {
    for (const f of rawFolders) {
      if (f && typeof f === "object") pushFolder(f as Record<string, unknown>);
    }
  }

  const rawFiles = data.files ?? data.candidates ?? data.media;
  if (Array.isArray(rawFiles)) {
    for (const item of rawFiles) {
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        if (obj.is_dir === true || obj.type === "folder" || obj.type === "dir") pushFolder(obj);
        else pushMedia(obj);
      }
    }
  }

  const rawMixed = data.items ?? data.entries;
  if (Array.isArray(rawMixed)) {
    for (const item of rawMixed) {
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        if (obj.is_dir === true || obj.type === "folder" || obj.type === "dir") pushFolder(obj);
        else pushMedia(obj);
      }
    }
  }

  const favorites = Array.isArray(data.favorites) ? normalizeCloudFavorites(data.favorites) : undefined;
  return { path, folders, media, favorites };
}

export default function PluginWorkspacePage() {
  const { pluginId = "" } = useParams();
  const { t, lang } = useI18n();
  const { vaultUnlocked } = usePrivacy();

  const [plugin, setPlugin] = useState<InstalledPlugin | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Collector workspace state
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [qrRunId, setQrRunId] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"qr" | "phone">("qr");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password2fa, setPassword2fa] = useState("");
  const [proxyOpen, setProxyOpen] = useState(false);
  const [proxyDraft, setProxyDraft] = useState("");

  const [chats, setChats] = useState<ChatEntry[]>([]);
  const [chatsRefreshing, setChatsRefreshing] = useState(false);
  const [chatFilter, setChatFilter] = useState("");
  const [selectedChat, setSelectedChat] = useState<ChatEntry | null>(null);
  const [mediaFilter, setMediaFilter] = useState<"all" | "video" | "image">("all");
  const [syncDays, setSyncDays] = useState<number>(7);
  const [linksInput, setLinksInput] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportDir, setExportDir] = useState("");

  // Archive workspace state (offline WeChat & QQ plugins)
  const [archivePlatform, setArchivePlatform] = useState<"wechat" | "qq">("wechat");
  const [archiveDirs, setArchiveDirs] = useState<{ wechat: string; qq: string }>({ wechat: "", qq: "" });
  const [archiveSessionCache, setArchiveSessionCache] = useState<Record<"wechat" | "qq", ChatEntry[]>>({
    wechat: [],
    qq: [],
  });
  const [archiveLoadedPlatforms, setArchiveLoadedPlatforms] = useState<Record<"wechat" | "qq", boolean>>({
    wechat: false,
    qq: false,
  });
  const [archiveSwitching, setArchiveSwitching] = useState(false);
  const [archivePicking, setArchivePicking] = useState(false);
  const [archiveScanning, setArchiveScanning] = useState(false);
  const [archiveDays, setArchiveDays] = useState<number>(0);
  const currentArchiveDir = archiveDirs[archivePlatform] || "";

  // CloudDrive (CineAlist / OpenList) workspace state
  const [cloudConnected, setCloudConnected] = useState(false);
  const [cloudServerUrl, setCloudServerUrl] = useState("");
  const [cloudUrlInput, setCloudUrlInput] = useState("");
  const [cloudNeedAuth, setCloudNeedAuth] = useState(false);
  const [cloudUseToken, setCloudUseToken] = useState(false);
  const [cloudUsername, setCloudUsername] = useState("");
  const [cloudPassword, setCloudPassword] = useState("");
  const [cloudToken, setCloudToken] = useState("");
  const [cloudConnectBusy, setCloudConnectBusy] = useState(false);
  const [cloudConnectError, setCloudConnectError] = useState<string | null>(null);
  const [cloudPath, setCloudPath] = useState("/");
  const [cloudFolders, setCloudFolders] = useState<CloudFolder[]>([]);
  const [cloudMounts, setCloudMounts] = useState<CloudFolder[]>([]);
  const [cloudMedia, setCloudMedia] = useState<CloudMediaItem[]>([]);
  const [cloudFavorites, setCloudFavorites] = useState<CloudFavorite[]>([]);
  const [cloudDirLoading, setCloudDirLoading] = useState(false);
  const [cloudRecursiveActive, setCloudRecursiveActive] = useState(false);
  const [cloudGroupBy, setCloudGroupBy] = useState<"folder" | "month">("folder");
  const [cloudPickedRefs, setCloudPickedRefs] = useState<string[]>([]);
  const [cloudBrokenThumbs, setCloudBrokenThumbs] = useState<Record<string, boolean>>({});
  const [cloudThumbCache, setCloudThumbCache] = useState<Record<string, string>>({});
  const [cloudRenderLimit, setCloudRenderLimit] = useState(CLOUD_PAGE_SIZE);
  const cloudThumbGenRef = useRef(0);
  const cloudThumbInflightRef = useRef<Set<string>>(new Set());
  const cloudThumbBusyRef = useRef(false);
  const cloudLastPickedIdxRef = useRef<number | null>(null);
  const visibleCloudMediaRef = useRef<CloudMediaItem[]>([]);
  const [cloudStorageMode, setCloudStorageMode] = useState<"index_only" | "store_original">("index_only");
  const [cloudImportDirOpen, setCloudImportDirOpen] = useState(false);
  const [cloudIncludeSubdirs, setCloudIncludeSubdirs] = useState(true);

  // Pure in-memory per-chat preview cache (lives ONLY in React state; vanishes completely on page refresh!)
  const [chatCache, setChatCache] = useState<Record<string, { candidates: PluginCandidate[]; nextOffsetId: number }>>({});
  const [browseRun, setBrowseRun] = useState<{ id: string; chatId: string; append: boolean } | null>(null);
  const [pickedRefs, setPickedRefs] = useState<string[]>([]);

  const currentChatKey = selectedChat ? `${selectedChat.id}::${mediaFilter}` : "";
  const candidates = (currentChatKey && chatCache[currentChatKey]?.candidates) || [];
  const nextOffsetId = (currentChatKey && chatCache[currentChatKey]?.nextOffsetId) || 0;
  const candidatesLoading = Boolean(browseRun && browseRun.chatId === currentChatKey);

  const [activeRun, setActiveRun] = useState<PluginRun | null>(null);
  const [runs, setRuns] = useState<PluginRun[]>([]);
  const [daemonBusy, setDaemonBusy] = useState(false);

  // Advanced Settings drawer
  const [advOpen, setAdvOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<Record<string, unknown>>({});
  const [cfgBusy, setCfgBusy] = useState(false);

  const loadCloudMounts = useCallback(async () => {
    if (!pluginId) return;
    try {
      const res = await api.runPluginAction(
        pluginId,
        "list_dir",
        { path: "/", recursive: false, media_type: "all" },
        false,
      );
      const data = (res.data || {}) as Record<string, unknown>;
      const parsed = normalizeCloudDirResponse(data, "/");
      setCloudMounts(parsed.folders);
    } catch {
      // Mount listing is best-effort; keep existing sidebar usable
    }
  }, [pluginId]);

  const loadCloudDir = useCallback(
    async (targetPath: string, forceRefresh = false, recursive = false) => {
      if (!pluginId) return;
      const norm = normalizeCloudPath(targetPath);
      setCloudDirLoading(true);
      setError(null);
      try {
        const res = await api.runPluginAction(
          pluginId,
          "list_dir",
          {
            path: norm,
            media_type: "all",
            force_refresh: forceRefresh,
            ...(recursive ? { recursive: true } : { recursive: false }),
          },
          false,
        );
        const data = (res.data || {}) as Record<string, unknown>;
        if (data.need_auth) {
          setCloudConnected(false);
          setCloudNeedAuth(true);
          setCloudConnectError(
            formatCloudError(data.message || data.error, t("Session expired. Please sign in again.", "登录已过期，请重新输入账号密码或令牌。"), lang),
          );
          return;
        }
        const parsed = normalizeCloudDirResponse(data, norm);
        setCloudPath(parsed.path);
        setCloudFolders(recursive ? [] : parsed.folders);
        if (!recursive && parsed.path === "/") {
          setCloudMounts(parsed.folders);
        }
        setCloudMedia(parsed.media);
        setCloudRecursiveActive(recursive);
        if (parsed.favorites) setCloudFavorites(parsed.favorites);
        setCloudPickedRefs([]);
        cloudLastPickedIdxRef.current = null;
        setCloudBrokenThumbs({});
        setCloudRenderLimit(CLOUD_PAGE_SIZE);
        cloudThumbGenRef.current += 1;
        cloudThumbInflightRef.current.clear();
        cloudThumbBusyRef.current = false;
      } catch (err) {
        setError(formatCloudError(err, t("Failed to read directory.", "读取目录失败，请稍后重试。"), lang));
      } finally {
        setCloudDirLoading(false);
      }
    },
    [pluginId, t, lang],
  );

  const loadPlugin = useCallback(async () => {
    if (!pluginId) return;
    setLoading(true);
    setError(null);
    try {
      const p = await api.getInstalledPlugin(pluginId);
      setPlugin(p);
      setCfgDraft(p.config || {});
      setProxyDraft(String(p.config?.proxy_url || ""));
      const runList = await api.pluginRuns(pluginId, 10).catch(() => ({ items: [] }));
      setRuns(runList.items || []);
      const running = (runList.items || []).find((r) => r.status === "running");
      if (running) setActiveRun(running);

      if (p.workspace === "clouddrive" && p.enabled) {
        const cfgFavs = normalizeCloudFavorites(p.config?.favorites);
        if (cfgFavs.length > 0) setCloudFavorites(cfgFavs);
        const cfgUrl = String(p.config?.server_url || p.config?.base_url || p.config?.url || "").trim();
        if (cfgUrl) setCloudUrlInput((cur) => cur || cfgUrl);
        try {
          const st = await api.runPluginAction(pluginId, "status", {}, false);
          const data = (st.data || {}) as Record<string, unknown>;
          const isOk = Boolean(data.connected ?? data.authenticated);
          if (isOk) {
            setCloudConnected(true);
            setCloudNeedAuth(false);
            setCloudConnectError(null);
            setCloudServerUrl(String(data.server_url || data.base_url || cfgUrl || ""));
            const remoteFavs = normalizeCloudFavorites(data.favorites);
            if (remoteFavs.length > 0) setCloudFavorites(remoteFavs);
            const initPath = normalizeCloudPath(String(data.path || data.initial_path || "/"));
            await loadCloudDir(initPath, false, false);
            if (initPath !== "/") void loadCloudMounts();
          } else {
            setCloudConnected(false);
            if (data.need_auth) setCloudNeedAuth(true);
          }
        } catch {
          // Not connected yet or action optional; stay on clean 1-box connect card
          setCloudConnected(false);
        }
      }

      if (p.workspace === "archive" && p.enabled) {
        try {
          const sc = await api.runPluginAction(pluginId, "scan_source", { platform: "wechat" }, false);
          const data = (sc.data || {}) as {
            root_dir?: string;
            saved_dirs?: { wechat?: string; qq?: string };
            sessions?: ChatEntry[];
          };
          const saved = {
            wechat: data.saved_dirs?.wechat || (data.root_dir || ""),
            qq: data.saved_dirs?.qq || "",
          };
          setArchiveDirs(saved);
          const list = data.sessions || [];
          setArchiveSessionCache((prev) => ({ ...prev, wechat: list }));
          setArchiveLoadedPlatforms((prev) => ({ ...prev, wechat: true }));
          setChats(list);
          if (list.length > 0) setSelectedChat((cur) => cur || list[0]);
        } catch {
          // First time opening before any directory is selected
        }
      }

      if (p.workspace === "collector" && p.enabled) {
        try {
          const st = await api.runPluginAction(pluginId, "auth_status", {}, false);
          const data = (st.data || {}) as AuthState;
          setAuth(data);
          if (data.authenticated) {
            try {
              const ch = await api.runPluginAction(pluginId, "list_chats", { force_refresh: false }, false);
              const list = ((ch.data as { chats?: ChatEntry[] })?.chats || []) as ChatEntry[];
              setChats(list);
              if (list.length > 0) setSelectedChat((cur) => cur || list[0]);
            } catch (chatErr) {
              const msg = chatErr instanceof Error ? chatErr.message : "";
              if (msg.includes("AUTH_KEY_UNREGISTERED")) {
                setAuth({ authenticated: false, message: t("Session expired, please scan QR again.", "登录态已失效，请重新扫码。") });
              } else {
                setError(msg || t("Failed to load chats, click Refresh to retry.", "拉取群列表失败，请点刷新重试。"));
              }
            }
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : t("Failed to check login status", "检查登录状态失败"));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Plugin not found", "插件不存在或已卸载"));
      setPlugin(null);
    } finally {
      setLoading(false);
    }
  }, [pluginId, t, loadCloudDir, loadCloudMounts]);

  useEffect(() => {
    void loadPlugin();
  }, [loadPlugin]);

  // Poll active background run
  useEffect(() => {
    if (!activeRun || activeRun.status !== "running") return;
    const timer = window.setInterval(() => {
      void api
        .pluginRun(activeRun.id)
        .then((r) => {
          setActiveRun(r);
          if (r.status !== "running") {
            void api.pluginRuns(pluginId, 10).then((res) => setRuns(res.items || [])).catch(() => undefined);
            if (plugin?.workspace === "clouddrive") {
              if (r.status === "completed") {
                setNotice(r.step || t("Import completed.", "导入任务已完成。"));
                void loadCloudDir(cloudPath, false);
              } else if (r.status === "failed") {
                setError(formatCloudError(r.step, t("Import task failed.", "导入任务失败，请查看日志重试。"), lang));
              }
            }
          }
        })
        .catch(() => undefined);
    }, 750);
    return () => window.clearInterval(timer);
  }, [activeRun, pluginId, plugin?.workspace, cloudPath, loadCloudDir, t, lang]);

  const filteredChats = useMemo(() => {
    const q = chatFilter.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) => c.title.toLowerCase().includes(q) || (c.username || "").toLowerCase().includes(q),
    );
  }, [chats, chatFilter]);

  async function saveProxyIfChanged() {
    if (!plugin) return;
    const trimmed = proxyDraft.trim();
    if (trimmed !== String(plugin.config?.proxy_url || "")) {
      const updated = await api.patchPlugin(plugin.id, { config: { proxy_url: trimmed } });
      setPlugin(updated);
      setCfgDraft(updated.config || {});
    }
  }

  // Poll live QR login background run (keeps MTProto connection alive + handles DC migration automatically)
  useEffect(() => {
    if (!qrRunId) return;
    const timer = window.setInterval(() => {
      void api
        .pluginRun(qrRunId)
        .then((r) => {
          if (r.result) {
            const data = r.result as unknown as AuthState;
            setAuth(data);
            if (data.authenticated) {
              setQrRunId(null);
              setAuthBusy(false);
              setNotice(t("Account connected!", "账号已连接！"));
              void loadPlugin();
              return;
            }
            if (data.need_2fa) {
              setQrRunId(null);
              setAuthBusy(false);
              return;
            }
          }
          if (r.status === "failed") {
            setQrRunId(null);
            setAuthBusy(false);
            setError(r.step || t("QR login failed", "扫码登录失败"));
          } else if (r.status === "completed") {
            setQrRunId(null);
            setAuthBusy(false);
          }
        })
        .catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [qrRunId, loadPlugin, t]);

  async function handleStartQrLogin() {
    if (!plugin || authBusy) return;
    setAuthBusy(true);
    setError(null);
    setAuth({ authenticated: false, message: t("Connecting to Telegram...", "正在连接 Telegram 生成二维码...") });
    try {
      await saveProxyIfChanged();
      const run = (await api.runPluginAction(plugin.id, "auth_qr_login", {}, true)) as unknown as PluginRun;
      setQrRunId(run.id);
    } catch (err) {
      setAuthBusy(false);
      setError(err instanceof Error ? err.message : t("Failed to start QR login", "生成二维码失败"));
    }
  }

  async function handleSubmitQr2FA(e: FormEvent) {
    e.preventDefault();
    if (!plugin || !password2fa || authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      const res = await api.runPluginAction(plugin.id, "auth_2fa_verify", { password: password2fa }, false);
      const data = (res.data || {}) as AuthState;
      setAuth(data);
      setPassword2fa("");
      if (data.authenticated) {
        setNotice(t("Account connected!", "账号已连接！"));
        void loadPlugin();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("2FA verification failed", "两步验证失败"));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handlePhoneLogin(e: FormEvent) {
    e.preventDefault();
    if (!plugin || authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      await saveProxyIfChanged();
      if (!auth?.need_code && !auth?.need_2fa) {
        const res = await api.runPluginAction(plugin.id, "auth_phone_send", { phone: phone.trim() }, false);
        setAuth((res.data || { authenticated: false, need_code: true }) as AuthState);
      } else {
        const res = await api.runPluginAction(
          plugin.id,
          "auth_phone_verify",
          {
            phone: phone.trim(),
            code: code.trim(),
            password: password2fa,
            phone_code_hash: auth?.phone_code_hash || "",
          },
          false,
        );
        const data = (res.data || {}) as AuthState;
        setAuth(data);
        if (data.authenticated) {
          setNotice(t("Account connected!", "账号已连接！"));
          void loadPlugin();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Login failed", "登录失败"));
    } finally {
      setAuthBusy(false);
    }
  }

  // Poll streaming candidate list run every 350ms, writing strictly into browseRun.chatId cache so switching chats NEVER leaks!
  useEffect(() => {
    if (!browseRun) return;
    const { id: runId, chatId: targetKey, append } = browseRun;
    const timer = window.setInterval(() => {
      void api
        .pluginRun(runId)
        .then((r) => {
          if (r.result) {
            const data = r.result as unknown as {
              candidates?: PluginCandidate[];
              next_offset_id?: number;
              next_offset?: number;
            };
            const list = data.candidates || [];
            const nextOff = Number(data.next_offset_id ?? data.next_offset ?? 0);
            setChatCache((prev) => {
              const existing = prev[targetKey]?.candidates || [];
              let merged = list;
              if (append) {
                const byRef = new Map(existing.map((c) => [c.ref_id, c]));
                for (const item of list) byRef.set(item.ref_id, item);
                merged = Array.from(byRef.values());
              }
              return { ...prev, [targetKey]: { candidates: merged, nextOffsetId: nextOff } };
            });
          }
          if (r.status === "completed" || r.status === "failed") {
            setBrowseRun((cur) => (cur && cur.id === runId ? null : cur));
            if (r.status === "failed") {
              const msg = r.step || t("Failed to list media", "拉取媒体列表失败");
              if (msg.includes("AUTH_KEY_UNREGISTERED")) {
                setAuth({ authenticated: false, message: t("Session expired, please scan QR again.", "登录态已失效，请重新扫码。") });
              } else {
                setError(msg);
              }
            } else if (!append && (!r.result || !((r.result as { candidates?: unknown[] }).candidates?.length))) {
              setNotice(t("No photos or videos found in recent 500 messages of this chat.", "该群最近 500 条消息中未发现图片或视频。"));
            }
          }
        })
        .catch(() => undefined);
    }, 350);
    return () => window.clearInterval(timer);
  }, [browseRun, t]);

  async function handleRefreshChats() {
    if (!plugin || chatsRefreshing) return;
    setChatsRefreshing(true);
    setError(null);
    try {
      const ch = await api.runPluginAction(plugin.id, "list_chats", { force_refresh: true }, false);
      const list = ((ch.data as { chats?: ChatEntry[] })?.chats || []) as ChatEntry[];
      setChats(list);
      if (list.length > 0 && !selectedChat) setSelectedChat(list[0]);
      setNotice(t(`Refreshed ${list.length} chats.`, `已刷新 ${list.length} 个群组/频道。`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to refresh chats", "刷新群组失败"));
    } finally {
      setChatsRefreshing(false);
    }
  }

  async function scanArchiveDir(platform: "wechat" | "qq", dirPath: string) {
    if (!plugin || !dirPath.trim() || archiveScanning) return;
    setArchiveScanning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runPluginAction(
        plugin.id,
        "scan_source",
        { root_dir: dirPath.trim(), platform, source_mode: platform },
        false,
      );
      const data = (res.data || {}) as {
        root_dir?: string;
        saved_dirs?: { wechat?: string; qq?: string };
        sessions?: ChatEntry[];
      };
      if (data.saved_dirs) {
        setArchiveDirs({
          wechat: data.saved_dirs.wechat || "",
          qq: data.saved_dirs.qq || "",
        });
      } else if (data.root_dir) {
        setArchiveDirs((prev) => ({ ...prev, [platform]: data.root_dir || prev[platform] }));
      }
      const list = data.sessions || [];
      setArchiveSessionCache((prev) => ({ ...prev, [platform]: list }));
      setArchiveLoadedPlatforms((prev) => ({ ...prev, [platform]: true }));
      setChats(list);
      setChatCache({});
      setPickedRefs([]);
      setSelectedChat(list[0] || null);
      setNotice(
        list.length > 0
          ? t(`Found ${list.length} chat session(s) with media.`, `扫描完成，发现 ${list.length} 个包含媒体的会话/目录。`)
          : t("No photos or videos found in this directory.", "该目录下未发现可导入的图片或视频。"),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to scan directory", "扫描目录失败"));
    } finally {
      setArchiveScanning(false);
    }
  }

  async function handleSwitchArchivePlatform(nextPlatform: "wechat" | "qq") {
    if (!plugin || nextPlatform === archivePlatform) return;
    const prevPlatform = archivePlatform;
    setArchiveSessionCache((prev) => ({ ...prev, [prevPlatform]: chats }));
    setArchivePlatform(nextPlatform);
    setError(null);
    setNotice(null);
    setPickedRefs([]);

    const hasCached = archiveLoadedPlatforms[nextPlatform];
    if (hasCached) {
      const cached = archiveSessionCache[nextPlatform] || [];
      setChats(cached);
      setSelectedChat(cached[0] || null);
    } else {
      setArchiveSwitching(true);
    }

    try {
      const sc = await api.runPluginAction(plugin.id, "scan_source", { platform: nextPlatform }, false);
      const data = (sc.data || {}) as {
        root_dir?: string;
        saved_dirs?: { wechat?: string; qq?: string };
        sessions?: ChatEntry[];
      };
      if (data.saved_dirs) {
        setArchiveDirs({
          wechat: data.saved_dirs.wechat || "",
          qq: data.saved_dirs.qq || "",
        });
      }
      const list = data.sessions || [];
      setArchiveSessionCache((prev) => ({ ...prev, [nextPlatform]: list }));
      setArchiveLoadedPlatforms((prev) => ({ ...prev, [nextPlatform]: true }));
      setChats(list);
      setSelectedChat((cur) => {
        if (cur && list.some((c) => c.id === cur.id)) return cur;
        return list[0] || null;
      });
    } catch {
      if (!hasCached) {
        setArchiveSessionCache((prev) => ({ ...prev, [nextPlatform]: [] }));
        setArchiveLoadedPlatforms((prev) => ({ ...prev, [nextPlatform]: true }));
        setChats([]);
        setSelectedChat(null);
      }
    } finally {
      setArchiveSwitching(false);
    }
  }

  async function handlePickArchiveDirectory() {
    if (!plugin || archivePicking || archiveScanning) return;
    setArchivePicking(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runPluginAction(
        plugin.id,
        "pick_directory",
        { platform: archivePlatform, initial_dir: currentArchiveDir },
        false,
      );
      const data = (res.data || {}) as {
        picked?: boolean;
        path?: string;
        saved_dirs?: { wechat?: string; qq?: string };
      };
      if (data.saved_dirs) {
        setArchiveDirs({
          wechat: data.saved_dirs.wechat || "",
          qq: data.saved_dirs.qq || "",
        });
      }
      if (data.picked && data.path) {
        setArchiveDirs((prev) => ({ ...prev, [archivePlatform]: data.path! }));
        setArchivePicking(false);
        await scanArchiveDir(archivePlatform, data.path);
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to open folder picker", "打开系统文件夹选择器失败"));
    } finally {
      setArchivePicking(false);
    }
  }

  async function handleBrowseArchiveCandidates(append = false) {
    if (!plugin || !selectedChat || candidatesLoading) return;
    const targetKey = `${selectedChat.id}::${mediaFilter}`;
    setError(null);
    if (!append) {
      setPickedRefs([]);
      setChatCache((prev) => ({ ...prev, [targetKey]: { candidates: [], nextOffsetId: 0 } }));
    }
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "list_media",
        {
          platform: archivePlatform,
          session_id: selectedChat.id,
          media_type: mediaFilter,
          limit: 36,
          offset: append ? nextOffsetId : 0,
        },
        true,
      )) as unknown as PluginRun;
      setBrowseRun({ id: run.id, chatId: targetKey, append });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to list media", "拉取媒体列表失败"));
    }
  }

  async function handleImportArchive(pickedOnly: boolean) {
    if (!plugin || !selectedChat) return;
    if (pickedOnly && pickedRefs.length === 0) return;
    setError(null);
    try {
      const payload = pickedOnly
        ? { platform: archivePlatform, session_id: selectedChat.id, ref_ids: pickedRefs, media_type: mediaFilter }
        : { platform: archivePlatform, session_id: selectedChat.id, recent_days: archiveDays, media_type: mediaFilter };
      const run = (await api.runPluginAction(plugin.id, "import_media", payload, true)) as unknown as PluginRun;
      setActiveRun(run);
      if (pickedOnly) setPickedRefs([]);
      setNotice(
        pickedOnly
          ? t(`Importing ${pickedRefs.length} selected item(s)...`, `正在导入已勾选的 ${pickedRefs.length} 条媒体...`)
          : t(`Importing media from ${selectedChat.title}...`, `正在导入「${selectedChat.title}」中的媒体...`),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start import", "启动导入失败"));
    }
  }

  async function handleBrowseCandidates(append = false) {
    if (!plugin || !selectedChat || candidatesLoading) return;
    const targetKey = `${selectedChat.id}::${mediaFilter}`;
    setError(null);
    if (!append) {
      setPickedRefs([]);
      setChatCache((prev) => ({ ...prev, [targetKey]: { candidates: [], nextOffsetId: 0 } }));
    }
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "list_media",
        {
          chat_id: selectedChat.id,
          media_type: mediaFilter,
          limit: 24,
          offset_id: append ? nextOffsetId : 0,
        },
        true,
      )) as unknown as PluginRun;
      setBrowseRun({ id: run.id, chatId: targetKey, append });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to list media", "拉取媒体列表失败"));
    }
  }

  async function handleImportExport(e: FormEvent) {
    e.preventDefault();
    if (!plugin || !exportDir.trim()) return;
    setError(null);
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "import_export",
        { export_dir: exportDir.trim(), media_type: mediaFilter },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setExportOpen(false);
      setNotice(t("Importing Telegram Desktop export folder...", "已开始导入手动导出的 Telegram 聊天记录..."));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Export import failed", "导出目录导入失败"));
    }
  }

  async function handleImportPicked() {
    if (!plugin || !selectedChat || pickedRefs.length === 0) return;
    setError(null);
    try {
      const selectedItems = candidates.filter((c) => pickedRefs.includes(c.ref_id));
      const run = (await api.runPluginAction(
        plugin.id,
        "download_import",
        {
          chat_id: selectedChat.id,
          items: selectedItems.map((c) => ({ ref_id: c.ref_id, message_id: c.message_id })),
          media_type: mediaFilter,
        },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setPickedRefs([]);
      setNotice(t("Multi-threaded download & import started.", "已启动多线程高速下载并流式导入本体。"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start import", "启动导入失败"));
    }
  }

  async function handleSyncRecent(days = syncDays) {
    if (!plugin || !selectedChat) return;
    setError(null);
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "download_import",
        { chat_id: selectedChat.id, recent_days: days, media_type: mediaFilter },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setNotice(
        days > 0
          ? t(`Syncing last ${days} days from ${selectedChat.title}...`, `正在高速拉取「${selectedChat.title}」最近 ${days} 天媒体...`)
          : t(`Syncing ALL history from ${selectedChat.title}...`, `正在高速拉取「${selectedChat.title}」全部历史媒体...`),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to start sync", "启动同步失败"));
    }
  }

  async function handleDirectLinks(e: FormEvent) {
    e.preventDefault();
    if (!plugin) return;
    const links = linksInput
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (links.length === 0) return;
    setError(null);
    try {
      const run = (await api.runPluginAction(plugin.id, "download_links", { links }, true)) as unknown as PluginRun;
      setActiveRun(run);
      setLinksInput("");
      setNotice(t(`Downloading ${links.length} link(s)...`, `正在高速抓取 ${links.length} 条链接...`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Link download failed", "链接抓取失败"));
    }
  }

  async function handleLogout() {
    if (!plugin || authBusy) return;
    setAuthBusy(true);
    setError(null);
    try {
      await api.runPluginAction(plugin.id, "auth_logout", {}, false);
      setAuth({ authenticated: false });
      setChats([]);
      setSelectedChat(null);
      setChatCache({});
      setPickedRefs([]);
      setBrowseRun(null);
      setNotice(t("Signed out of Telegram account.", "已退出 Telegram 账号。"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Logout failed", "退出账号失败"));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleToggleDaemon() {
    if (!plugin || daemonBusy) return;
    setDaemonBusy(true);
    setError(null);
    try {
      const st = plugin.daemon.running
        ? await api.stopPluginDaemon(plugin.id)
        : await api.startPluginDaemon(plugin.id);
      setPlugin((cur) => (cur ? { ...cur, daemon: st } : cur));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Bot toggle failed", "切换后台 Bot 状态失败"));
    } finally {
      setDaemonBusy(false);
    }
  }

  async function handleToggleStoreOriginal(next: boolean) {
    if (!plugin || cfgBusy) return;
    setCfgBusy(true);
    setError(null);
    try {
      const updated = await api.patchPlugin(plugin.id, { config: { store_original: next } });
      setPlugin(updated);
      setCfgDraft(updated.config || {});
      setNotice(
        next
          ? t(
              "Store Originals enabled: full photos & videos will be saved to CineVec library.",
              "已开启「保留原文件到库」：导入时将完整保存原图与原视频到本体库中。",
            )
          : t(
              "Zero-retention mode: only covers, keyframe embeddings & source links are saved.",
              "已切换为「仅存切片与链接」：仅保存封面、关键帧向量与原链接以节省空间。",
            ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to update storage mode", "切换保存模式失败"));
    } finally {
      setCfgBusy(false);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!plugin || cfgBusy) return;
    setCfgBusy(true);
    setError(null);
    try {
      const updated = await api.patchPlugin(plugin.id, { config: cfgDraft });
      setPlugin(updated);
      setCfgDraft(updated.config || {});
      setNotice(t("Plugin settings saved.", "插件设置已保存。"));
      setAdvOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to save settings", "保存设置失败"));
    } finally {
      setCfgBusy(false);
    }
  }

  async function handleCloudConnect(e: FormEvent) {
    e.preventDefault();
    if (!plugin || cloudConnectBusy) return;
    const rawUrl = cloudUrlInput.trim();
    if (!rawUrl) {
      setCloudConnectError(t("Please paste your OpenList / Alist URL first.", "请先粘贴 OpenList / Alist 网页地址或目录链接。"));
      return;
    }
    setCloudConnectBusy(true);
    setCloudConnectError(null);
    setError(null);
    try {
      const payload: Record<string, unknown> = { url: rawUrl };
      if (cloudNeedAuth) {
        if (cloudUseToken) {
          payload.token = cloudToken.trim();
        } else {
          payload.username = cloudUsername.trim();
          payload.password = cloudPassword;
        }
      }
      const res = await api.runPluginAction(plugin.id, "connect", payload, false);
      const data = (res.data || {}) as Record<string, unknown>;
      if (data.need_auth === true) {
        setCloudNeedAuth(true);
        setCloudConnectError(
          formatCloudError(
            data.message || data.error,
            t("Sign-in required to browse this directory.", "该地址需要登录后访问，请输入账号密码或访问令牌。"),
            lang,
          ),
        );
        return;
      }
      if (data.ok === false || (data.error && !data.connected && !data.authenticated)) {
        setCloudConnectError(
          formatCloudError(
            data.message || data.error,
            t("Unable to connect. Please check the URL.", "连接失败，请检查地址是否正确且服务可访问。"),
            lang,
          ),
        );
        return;
      }
      setCloudConnected(true);
      setCloudNeedAuth(false);
      setCloudConnectError(null);
      setCloudPassword("");
      setCloudServerUrl(String(data.server_url || data.base_url || rawUrl));
      const remoteFavs = normalizeCloudFavorites(data.favorites);
      if (remoteFavs.length > 0) setCloudFavorites(remoteFavs);
      const targetPath = normalizeCloudPath(String(data.path || data.initial_path || "/"));
      setNotice(null);
      await loadCloudDir(targetPath, false, false);
      if (targetPath !== "/") void loadCloudMounts();
    } catch (err) {
      setCloudConnectError(
        formatCloudError(
          err,
          t("Connection failed. Please verify the address and network.", "连接失败，请检查网页地址及网络连通性。"),
          lang,
        ),
      );
    } finally {
      setCloudConnectBusy(false);
    }
  }

  async function handleCloudDisconnect() {
    if (!plugin) return;
    try {
      await api.runPluginAction(plugin.id, "disconnect", {}, false);
    } catch {
      await api.runPluginAction(plugin.id, "auth_logout", {}, false).catch(() => undefined);
    }
    setCloudConnected(false);
    setCloudNeedAuth(false);
    setCloudConnectError(null);
    setCloudFolders([]);
    setCloudMounts([]);
    setCloudMedia([]);
    setCloudRecursiveActive(false);
    setCloudGroupBy("folder");
    setCloudPickedRefs([]);
    cloudLastPickedIdxRef.current = null;
    setCloudBrokenThumbs({});
    setCloudThumbCache({});
    setCloudRenderLimit(CLOUD_PAGE_SIZE);
    cloudThumbGenRef.current += 1;
    cloudThumbInflightRef.current.clear();
    cloudThumbBusyRef.current = false;
    setCloudPath("/");
    setCloudServerUrl("");
    setNotice(t("Disconnected from OpenList / Alist.", "已断开 OpenList / Alist 连接。"));
  }

  async function handleCloudToggleFavorite(targetPath: string) {
    if (!plugin) return;
    const norm = normalizeCloudPath(targetPath);
    if (norm === "/") return;
    const exists = cloudFavorites.some((f) => f.path === norm);
    const label = cloudBaseName(norm);
    const next = exists
      ? cloudFavorites.filter((f) => f.path !== norm)
      : [...cloudFavorites, { path: norm, label }];
    setCloudFavorites(next);
    try {
      const res = await api.runPluginAction(
        plugin.id,
        "pin_favorite",
        { path: norm, name: label, action: exists ? "remove" : "add" },
        false,
      );
      const remoteFavs = normalizeCloudFavorites((res.data as { favorites?: unknown } | undefined)?.favorites);
      if (remoteFavs.length > 0 || exists) {
        setCloudFavorites(remoteFavs);
      }
    } catch {
      // keep optimistic UI state
    }
  }

  async function handleCloudImportSelected() {
    if (!plugin || cloudPickedRefs.length === 0) return;
    setError(null);
    const selectedItems = cloudMedia.filter((m) => cloudPickedRefs.includes(m.ref_id));
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "import_media",
        {
          path: cloudPath,
          ref_ids: cloudPickedRefs,
          items: selectedItems.map((it) => ({
            ref_id: it.ref_id,
            path: it.path,
            name: it.name,
            title: it.name,
            kind: it.kind,
            size: it.size_bytes,
            size_bytes: it.size_bytes,
            thumb: it.thumb_url,
            thumb_url: it.thumb_url,
          })),
          storage_mode: cloudStorageMode,
          store_original: cloudStorageMode === "store_original",
          media_type: mediaFilter,
        },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setCloudPickedRefs([]);
      cloudLastPickedIdxRef.current = null;
      setNotice(
        t(
          `Importing ${selectedItems.length} selected item(s)...`,
          `已启动导入所选的 ${selectedItems.length} 项媒体...`,
        ),
      );
    } catch (err) {
      setError(formatCloudError(err, t("Failed to start import.", "启动导入任务失败。"), lang));
    }
  }

  async function handleCloudImportDirectory() {
    if (!plugin) return;
    setError(null);
    setCloudImportDirOpen(false);
    try {
      const run = (await api.runPluginAction(
        plugin.id,
        "import_media",
        {
          path: cloudPath,
          import_dir: true,
          recursive: cloudIncludeSubdirs,
          storage_mode: cloudStorageMode,
          store_original: cloudStorageMode === "store_original",
          media_type: mediaFilter,
        },
        true,
      )) as unknown as PluginRun;
      setActiveRun(run);
      setNotice(
        t(
          `Importing directory ${cloudPath}...`,
          `已启动导入目录「${cloudPath}」...`,
        ),
      );
    } catch (err) {
      setError(formatCloudError(err, t("Failed to start directory import.", "启动目录导入失败。"), lang));
    }
  }

  function renderSchemaField(f: PluginConfigField) {
    if (f.key === "default_private" && !vaultUnlocked) return null;
    const isCloudPlugin = plugin?.workspace === "clouddrive";
    const i18nDef = isCloudPlugin ? CLOUD_SCHEMA_I18N[f.key] : undefined;
    const fieldLabel = i18nDef ? t(i18nDef.label[0], i18nDef.label[1]) : f.label;
    const fieldHelp = i18nDef
      ? i18nDef.help
        ? t(i18nDef.help[0], i18nDef.help[1])
        : ""
      : f.help || "";
    const fieldPlaceholder = i18nDef?.placeholder
      ? t(i18nDef.placeholder[0], i18nDef.placeholder[1])
      : f.placeholder;
    const val = cfgDraft[f.key] ?? f.default ?? "";
    if (f.type === "boolean") {
      return (
        <label className="check-row" key={f.key} style={{ marginBottom: 10 }}>
          <input
            type="checkbox"
            checked={Boolean(val)}
            onChange={(e) => setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.checked }))}
          />
          <span>
            <strong>{fieldLabel}</strong>
            {fieldHelp ? <small style={{ display: "block", opacity: 0.65 }}>{fieldHelp}</small> : null}
          </span>
        </label>
      );
    }
    return (
      <div className="field" key={f.key} style={{ marginBottom: 12 }}>
        <label>{fieldLabel}</label>
        {f.type === "select" && f.options ? (
          <CinemaSelect
            variant="field"
            ariaLabel={fieldLabel}
            value={String(val)}
            options={f.options.map((opt) => ({ value: opt.value, label: opt.label }))}
            onChange={(nextVal) => setCfgDraft((prev) => ({ ...prev, [f.key]: nextVal }))}
          />
        ) : f.type === "textarea" ? (
          <textarea
            className="input"
            rows={3}
            value={String(val)}
            placeholder={fieldPlaceholder}
            onChange={(e) => setCfgDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
          />
        ) : (
          <input
            className="input"
            type={f.type === "password" ? "password" : f.type === "number" ? "number" : "text"}
            value={String(val)}
            placeholder={fieldPlaceholder}
            onChange={(e) =>
              setCfgDraft((prev) => ({
                ...prev,
                [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value,
              }))
            }
          />
        )}
        {fieldHelp ? <p className="hint">{fieldHelp}</p> : null}
      </div>
    );
  }

  const visibleCloudMedia = useMemo(
    () => (mediaFilter === "all" ? cloudMedia : cloudMedia.filter((m) => m.kind === mediaFilter)),
    [mediaFilter, cloudMedia],
  );
  visibleCloudMediaRef.current = visibleCloudMedia;
  const displayedCloudMedia = useMemo(
    () => visibleCloudMedia.slice(0, cloudRenderLimit),
    [visibleCloudMedia, cloudRenderLimit],
  );
  const cloudPickedSet = useMemo(() => new Set(cloudPickedRefs), [cloudPickedRefs]);
  const cloudMediaIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    displayedCloudMedia.forEach((m, i) => map.set(m.ref_id, i));
    return map;
  }, [displayedCloudMedia]);
  const cloudGroupedSections = useMemo(() => {
    if (cloudGroupBy === "month") {
      const buckets = new Map<string, CloudMediaItem[]>();
      for (const item of displayedCloudMedia) {
        const key = extractCloudMonthKey(item.modified);
        const arr = buckets.get(key) || [];
        arr.push(item);
        buckets.set(key, arr);
      }
      const keys = Array.from(buckets.keys()).sort((a, b) => {
        if (!a && !b) return 0;
        if (!a) return 1;
        if (!b) return -1;
        return b.localeCompare(a);
      });
      return keys.map((key) => ({
        key: key || "__undated__",
        label: key || t("Undated", "未标注日期"),
        items: buckets.get(key) || [],
        kind: "month" as const,
      }));
    }
    if (cloudRecursiveActive) {
      const rootLabel = t("Root", "根目录");
      const buckets = new Map<string, CloudMediaItem[]>();
      for (const item of displayedCloudMedia) {
        const parent = parentCloudPath(item.path);
        const arr = buckets.get(parent) || [];
        arr.push(item);
        buckets.set(parent, arr);
      }
      const keys = Array.from(buckets.keys()).sort((a, b) => a.localeCompare(b));
      return keys.map((key) => ({
        key,
        label: formatCloudFolderLabel(key, rootLabel),
        items: buckets.get(key) || [],
        kind: "folder" as const,
      }));
    }
    return null;
  }, [cloudGroupBy, cloudRecursiveActive, displayedCloudMedia, t]);

  // Incrementally fetch resized JPEG thumbnails for proxy cloud images (4 per batch, 1 batch in flight)
  // so huge camera JPGs (6000x3376) never freeze the browser main thread or blow up RAM.
  useEffect(() => {
    if (!plugin || plugin.workspace !== "clouddrive" || !cloudConnected) return;
    if (cloudThumbBusyRef.current) return;
    const pending = displayedCloudMedia.filter(
      (m) =>
        m.thumb_is_proxy &&
        m.thumb_url &&
        !cloudThumbCache[m.ref_id] &&
        !cloudBrokenThumbs[m.ref_id] &&
        !cloudThumbInflightRef.current.has(m.ref_id),
    );
    if (pending.length === 0) return;

    const batch = pending.slice(0, 4);
    const gen = cloudThumbGenRef.current;
    cloudThumbBusyRef.current = true;
    for (const item of batch) cloudThumbInflightRef.current.add(item.ref_id);

    void api
      .runPluginAction(
        plugin.id,
        "fetch_thumbs",
        {
          items: batch.map((it) => ({
            ref_id: it.ref_id,
            path: it.path,
            url: it.thumb_url,
          })),
        },
        false,
      )
      .then((res) => {
        if (cloudThumbGenRef.current !== gen) return;
        cloudThumbBusyRef.current = false;
        const thumbs = ((res.data as { thumbs?: Record<string, string> } | undefined)?.thumbs) || {};
        const nextLoaded: Record<string, string> = {};
        const nextBroken: Record<string, boolean> = {};
        for (const item of batch) {
          cloudThumbInflightRef.current.delete(item.ref_id);
          const url = thumbs[item.ref_id];
          if (url) nextLoaded[item.ref_id] = url;
          else nextBroken[item.ref_id] = true;
        }
        if (Object.keys(nextLoaded).length > 0) {
          setCloudThumbCache((prev) => ({ ...prev, ...nextLoaded }));
        }
        if (Object.keys(nextBroken).length > 0) {
          setCloudBrokenThumbs((prev) => ({ ...prev, ...nextBroken }));
        }
      })
      .catch(() => {
        if (cloudThumbGenRef.current !== gen) return;
        cloudThumbBusyRef.current = false;
        const nextBroken: Record<string, boolean> = {};
        for (const item of batch) {
          cloudThumbInflightRef.current.delete(item.ref_id);
          nextBroken[item.ref_id] = true;
        }
        setCloudBrokenThumbs((prev) => ({ ...prev, ...nextBroken }));
      });
  }, [plugin, cloudConnected, displayedCloudMedia, cloudThumbCache, cloudBrokenThumbs]);

  const handleCloudTileToggle = useCallback((refId: string, idx: number, shiftKey: boolean) => {
    const lastIdx = cloudLastPickedIdxRef.current;
    const list = visibleCloudMediaRef.current;
    if (shiftKey && lastIdx != null && lastIdx < list.length) {
      const start = Math.min(lastIdx, idx);
      const end = Math.max(lastIdx, idx);
      const rangeIds = list.slice(start, end + 1).map((m) => m.ref_id);
      setCloudPickedRefs((prev) => Array.from(new Set([...prev, ...rangeIds])));
    } else {
      setCloudPickedRefs((prev) =>
        prev.includes(refId) ? prev.filter((x) => x !== refId) : [...prev, refId],
      );
      cloudLastPickedIdxRef.current = idx;
    }
  }, []);

  const handleCloudThumbError = useCallback((refId: string) => {
    setCloudBrokenThumbs((prev) => (prev[refId] ? prev : { ...prev, [refId]: true }));
  }, []);

  if (loading && !plugin) {
    return (
      <div className="lib-loading">
        <SpinnerGap size={26} className="spin" />
        <span>{t("Loading plugin workspace...", "正在载入插件工作台...")}</span>
      </div>
    );
  }

  if (!plugin || !plugin.enabled) {
    return (
      <Empty
        title={t("Plugin unavailable", "该插件未安装或已停用")}
        action={
          <Link className="btn primary" to="/settings">
            {t("Open Plugin Center", "前往插件中心")}
          </Link>
        }
      >
        {error || t("Enable or reinstall this plugin in Settings → Plugin Center.", "请前往「设置 → 插件中心」启用或重新安装该插件。")}
      </Empty>
    );
  }

  const isCollector = plugin.workspace === "collector";
  const isArchive = plugin.workspace === "archive";
  const isCloud = plugin.workspace === "clouddrive";
  const hasDaemon = plugin.capabilities.includes("daemon");
  const schemaFields = plugin.manifest.config_schema || [];
  const hasStoreOriginalOption = schemaFields.some((f) => f.key === "store_original");
  const storeOriginalEnabled = Boolean(cfgDraft.store_original ?? plugin.config?.store_original ?? false);
  const isCurrentCloudFav = cloudPath !== "/" && cloudFavorites.some((f) => f.path === cloudPath);
  const cloudBreadcrumbs = splitCloudBreadcrumbs(cloudPath);
  const unimportedCloudRefs = visibleCloudMedia.filter((m) => !m.already_imported).map((m) => m.ref_id);
  const allUnimportedCloudPicked =
    unimportedCloudRefs.length > 0 && unimportedCloudRefs.every((id) => cloudPickedRefs.includes(id));

  const importedLabel = t("Imported", "已入库");

  function renderCloudMediaTile(item: CloudMediaItem) {
    const idx = cloudMediaIndexMap.get(item.ref_id) ?? 0;
    const picked = cloudPickedSet.has(item.ref_id);
    const resolvedThumb = item.thumb_is_proxy
      ? cloudThumbCache[item.ref_id] || null
      : item.thumb_url || null;
    return (
      <CloudMediaTile
        key={item.ref_id}
        item={item}
        idx={idx}
        picked={picked}
        resolvedThumb={resolvedThumb}
        broken={Boolean(cloudBrokenThumbs[item.ref_id])}
        importedLabel={importedLabel}
        onToggle={handleCloudTileToggle}
        onThumbError={handleCloudThumbError}
      />
    );
  }

  return (
    <div className="plugin-workspace-page">
      <PageHead
        eyebrow={`PLUGIN · v${plugin.version}`}
        title={plugin.name}
        desc={
          isCloud
            ? t(
                "OpenList & Alist V3 cloud-drive media browser, dual-mode importer & live playback resolver.",
                "兼容 OpenList 与 Alist V3 的轻量网盘浏览、双模式导入与站内直播解析插件。",
              )
            : plugin.description || t("Integrated CineVec plugin workspace", "已集成至 CineVec 本体的动态插件工作台")
        }
        actions={
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {isCloud && cloudConnected ? (
              <>
                <span className="plugin-status-pill online" title={cloudServerUrl || undefined}>
                  ● {t("OpenList / Alist Connected", "OpenList / Alist 已连接")}
                </span>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void handleCloudDisconnect()}
                >
                  <SignOut size={14} />
                  <span>{t("Disconnect", "断开连接")}</span>
                </button>
              </>
            ) : null}
            {isCollector && auth?.authenticated ? (
              <>
                <span className="plugin-status-pill online">
                  ● {auth.account || t("Connected", "已连接")}
                </span>
                <button
                  type="button"
                  className="btn danger"
                  disabled={authBusy}
                  onClick={() => void handleLogout()}
                  title={t("Sign out and clear local Telegram session", "退出当前 Telegram 账号并清除本地登录态")}
                >
                  <SignOut size={14} />
                  <span>{t("Sign Out", "退出账号")}</span>
                </button>
              </>
            ) : null}
            {hasDaemon ? (
              <button
                type="button"
                className={`btn${plugin.daemon.running ? " primary" : ""}`}
                disabled={daemonBusy}
                onClick={() => void handleToggleDaemon()}
                title={t("Start / stop lightweight Bot search daemon (/s /f /m)", "启停轻量 TG Bot 搜库服务（/s /f /m）")}
              >
                {plugin.daemon.running ? <Stop size={14} /> : <Robot size={14} />}
                <span>
                  {plugin.daemon.running ? t("Bot Running", "Bot 搜库运行中") : t("Start Bot Search", "开启 Bot 搜库")}
                </span>
              </button>
            ) : null}
            {isCollector ? (
              <button type="button" className="btn" onClick={() => setExportOpen(true)}>
                <CloudArrowDown size={14} />
                <span>{t("Import Export Folder", "手动导入导出记录")}</span>
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => setAdvOpen(true)}>
              <GearSix size={14} />
              <span>{t("Advanced", "高级设置")}</span>
            </button>
          </div>
        }
      />

      {error ? <Banner kind="danger" title={t("Notice", "提示")}>{error}</Banner> : null}
      {notice ? <Banner kind="info" title={t("Status", "状态")}>{notice}</Banner> : null}

      {/* CloudDrive (CineAlist / OpenList) Workspace */}
      {isCloud && !cloudConnected ? (
        <motion.div
          className="plugin-login-card cloud-connect-card"
          initial={{ opacity: 0, y: 14, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="cloud-connect-head">
            <span className="cloud-connect-icon">
              <Cloud size={22} weight="duotone" />
            </span>
            <div>
              <h3 className="cloud-connect-title">
                {t("Connect OpenList / Alist", "连接 OpenList / Alist")}
              </h3>
              <p className="cloud-connect-sub">
                {t(
                  "Browse cloud-drive videos and photos directly inside CineVec.",
                  "将网盘里的影片与图片直接接入 CineVec 画面索引与放映室。",
                )}
              </p>
            </div>
          </div>

          <form className="cloud-connect-form" onSubmit={(e) => void handleCloudConnect(e)}>
            <div>
              <label className="cloud-field-label" htmlFor="cloud-url-input">
                {t(
                  "Paste the OpenList / Alist page or folder URL from your browser",
                  "粘贴你在浏览器里打开的 OpenList / Alist 网页地址或文件夹链接",
                )}
              </label>
              <div className="cloud-url-row">
                <div className="cloud-url-input-wrap">
                  <LinkSimple size={16} />
                  <input
                    id="cloud-url-input"
                    type="text"
                    value={cloudUrlInput}
                    onChange={(e) => setCloudUrlInput(e.target.value)}
                    placeholder="http://192.168.1.10:5244/115/电影"
                    autoFocus
                  />
                </div>
                <button
                  type="submit"
                  className="btn primary cloud-connect-btn"
                  disabled={cloudConnectBusy || !cloudUrlInput.trim()}
                >
                  {cloudConnectBusy ? <SpinnerGap size={15} className="spin" /> : null}
                  <span>{cloudConnectBusy ? t("Connecting...", "连接中...") : t("Connect", "连接并进入")}</span>
                </button>
              </div>
            </div>

            <p className="cloud-connect-hint">
              {t(
                "Server URL and folder path are split automatically. Guest access is tried first; credentials appear only if required.",
                "会自动拆分地址和目录，先尝试免密访客访问；如需登录再弹出账号密码。",
              )}
            </p>

            <AnimatePresence initial={false}>
              {cloudNeedAuth ? (
                <motion.div
                  key="cloud-auth-panel"
                  className="cloud-auth-panel"
                  initial={{ opacity: 0, height: 0, y: -6 }}
                  animate={{ opacity: 1, height: "auto", y: 0 }}
                  exit={{ opacity: 0, height: 0, y: -6 }}
                  transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div className="cloud-auth-head">
                    <Lock size={14} weight="fill" />
                    <span>{t("Authentication Required", "该目录需要身份验证")}</span>
                  </div>

                  {cloudUseToken ? (
                    <input
                      className="input"
                      type="password"
                      value={cloudToken}
                      onChange={(e) => setCloudToken(e.target.value)}
                      placeholder={t("Paste OpenList / Alist access token...", "粘贴访问令牌 (Token)...")}
                      autoComplete="off"
                    />
                  ) : (
                    <div className="cloud-auth-grid">
                      <input
                        className="input"
                        type="text"
                        value={cloudUsername}
                        onChange={(e) => setCloudUsername(e.target.value)}
                        placeholder={t("Username", "账号")}
                        autoComplete="username"
                      />
                      <input
                        className="input"
                        type="password"
                        value={cloudPassword}
                        onChange={(e) => setCloudPassword(e.target.value)}
                        placeholder={t("Password", "密码")}
                        autoComplete="current-password"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    className="cloud-token-toggle"
                    onClick={() => setCloudUseToken((v) => !v)}
                  >
                    {cloudUseToken
                      ? t("Or sign in with username & password", "改用账号 + 密码登录")
                      : t("Or use an access token", "或使用访问令牌 (Token)")}
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {cloudConnectError ? (
                <motion.div
                  key="cloud-connect-err"
                  className="cloud-error-banner"
                  role="alert"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                  <WarningCircle size={16} weight="fill" />
                  <span>{cloudConnectError}</span>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </form>

          <div className="cloud-connect-caveat" role="note">
            <Info size={13} weight="fill" />
            <span>
              {t(
                "Note: Strict cloud drives (115, Quark, Aliyun, Baidu) may block direct playback — enable /p/ proxy or use \"Open Source\" / a local player. Browser limits apply to MKV/AC3/HEVC.",
                "提示：115、夸克、阿里、百度等网盘防盗链较严，如站内无法播放可开启代理（/p/）或点「打开源位置」/ 本地播放器；MKV、AC3、部分 H.265 受浏览器限制。",
              )}
            </span>
          </div>
        </motion.div>
      ) : isCloud ? (
        <div className="plugin-collector-split cloud-split">
          <aside className="plugin-chat-sidebar cloud-sidebar">
            <div className="plugin-chat-list">
              <button
                type="button"
                className={`cloud-fav-btn${cloudPath === "/" ? " active" : ""}`}
                onClick={() => void loadCloudDir("/", false, false)}
              >
                <FolderSimple size={15} weight={cloudPath === "/" ? "fill" : "regular"} />
                <span className="cloud-fav-text">{t("Root (/)", "根目录 (/)")}</span>
              </button>

              {cloudFavorites.length > 0 ? (
                <>
                  <div className="cloud-sidebar-head" style={{ marginTop: 8 }}>
                    <span>{t("Shortcuts", "快捷收藏")}</span>
                  </div>
                  {cloudFavorites.map((fav) => (
                    <div className="cloud-fav-row" key={fav.path}>
                      <button
                        type="button"
                        className={`cloud-fav-btn${cloudPath === fav.path ? " active" : ""}`}
                        onClick={() => void loadCloudDir(fav.path, false, false)}
                        title={fav.path}
                      >
                        <Star size={14} weight="fill" />
                        <span className="cloud-fav-text">{fav.label}</span>
                      </button>
                      <button
                        type="button"
                        className="cloud-fav-remove"
                        aria-label={t("Remove shortcut", "移除收藏")}
                        title={t("Remove shortcut", "移除收藏")}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleCloudToggleFavorite(fav.path);
                        }}
                      >
                        <X size={12} weight="bold" />
                      </button>
                    </div>
                  ))}
                </>
              ) : null}

              <div className="cloud-sidebar-head" style={{ marginTop: 8 }}>
                <span>{t("Mounts", "网盘挂载")}</span>
              </div>
              {cloudMounts.length > 0 ? (
                cloudMounts.map((mount) => {
                  const isActiveMount =
                    cloudPath === mount.path || cloudPath.startsWith(`${mount.path}/`);
                  return (
                    <button
                      type="button"
                      key={mount.path}
                      className={`plugin-chat-item cloud-mount-item${isActiveMount ? " active" : ""}`}
                      onClick={() => void loadCloudDir(mount.path, false, false)}
                      title={mount.path}
                    >
                      <span className="cloud-mount-row">
                        <FolderSimple size={15} weight={isActiveMount ? "fill" : "regular"} />
                        <span className="cloud-mount-name">{mount.name}</span>
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="cloud-sidebar-empty">
                  {t(
                    "No top-level mounts found yet.",
                    "暂无顶层挂载目录。",
                  )}
                </div>
              )}
            </div>
          </aside>

          <section className="plugin-stage-main cloud-stage-main">
            {/* Breadcrumb bar */}
            <div className="cloud-breadcrumb-bar">
              <nav className="cloud-breadcrumbs" aria-label={t("Directory path", "目录路径")}>
                {cloudBreadcrumbs.map((crumb, idx) => {
                  const isLast = idx === cloudBreadcrumbs.length - 1;
                  const label = idx === 0 ? t("Root", "根目录") : crumb.label;
                  return (
                    <span key={crumb.path} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      {idx > 0 ? <span className="cloud-crumb-sep">/</span> : null}
                      <button
                        type="button"
                        className={`cloud-crumb-btn${isLast ? " active" : ""}`}
                        onClick={() => void loadCloudDir(crumb.path, false, false)}
                        title={crumb.path}
                      >
                        {label}
                      </button>
                    </span>
                  );
                })}
                {cloudRecursiveActive ? (
                  <span className="cloud-recursive-badge">
                    {t(`Expanded · ${visibleCloudMedia.length}`, `已展开 · ${visibleCloudMedia.length} 项`)}
                  </span>
                ) : null}
              </nav>
              <div className="cloud-crumb-actions">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={cloudPath === "/" || cloudDirLoading}
                  onClick={() => void loadCloudDir(parentCloudPath(cloudPath), false, false)}
                >
                  <ArrowLeft size={13} />
                  <span>{t("Up", "返回上级")}</span>
                </button>
                <button
                  type="button"
                  className={`btn ghost${isCurrentCloudFav ? " is-fav" : ""}`}
                  disabled={cloudPath === "/"}
                  onClick={() => void handleCloudToggleFavorite(cloudPath)}
                >
                  <Star size={13} weight={isCurrentCloudFav ? "fill" : "regular"} />
                  <span>{isCurrentCloudFav ? t("Starred", "已收藏") : t("Star", "收藏")}</span>
                </button>
                <button
                  type="button"
                  className={`btn ghost${cloudRecursiveActive ? " is-fav" : ""}`}
                  disabled={cloudDirLoading}
                  onClick={() => void loadCloudDir(cloudPath, false, true)}
                  title={t("Recursively list all media files inside subfolders", "递归展开当前目录下所有子文件夹内的媒体")}
                >
                  <Folders size={14} />
                  <span>{t("Scan All", "扫描子目录")}</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={cloudDirLoading}
                  onClick={() => setCloudImportDirOpen(true)}
                >
                  <CloudArrowDown size={14} />
                  <span>{t("Import Folder", "导入当前目录")}</span>
                </button>
                <button
                  type="button"
                  className="btn ghost cloud-icon-btn"
                  disabled={cloudDirLoading}
                  aria-label={t("Refresh", "刷新")}
                  title={t("Refresh directory", "刷新目录")}
                  onClick={() => void loadCloudDir(cloudPath, true, false)}
                >
                  <ArrowsClockwise size={14} className={cloudDirLoading ? "spin" : undefined} />
                </button>
              </div>
            </div>

            {/* Unified 34px Toolbar */}
            <div className="plugin-stage-toolbar cloud-toolbar">
              <div className="cloud-toolbar-left">
                {(["all", "video", "image"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`cinema-about-btn${mediaFilter === k ? " active" : ""}`}
                    onClick={() => {
                      setMediaFilter(k);
                      setCloudPickedRefs([]);
                      cloudLastPickedIdxRef.current = null;
                      setCloudRenderLimit(CLOUD_PAGE_SIZE);
                    }}
                  >
                    {k === "all" ? t("All", "全部") : k === "video" ? t("Videos", "视频") : t("Images", "图片")}
                  </button>
                ))}
                <div className="cloud-group-toggle" role="radiogroup" aria-label={t("Group by", "分组方式")}>
                  {(
                    [
                      { id: "folder", label: t("By Folder", "按文件夹") },
                      { id: "month", label: t("By Month", "按月份") },
                    ] as const
                  ).map((opt) => {
                    const active = cloudGroupBy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`cloud-group-btn${active ? " active" : ""}`}
                        onClick={() => setCloudGroupBy(opt.id)}
                      >
                        {active ? (
                          <motion.span
                            layoutId="cloud-group-pill"
                            className="cloud-group-pill"
                            transition={{ type: "spring", stiffness: 440, damping: 34 }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="cloud-storage-label">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={unimportedCloudRefs.length === 0}
                  onClick={() => {
                    setCloudPickedRefs(allUnimportedCloudPicked ? [] : unimportedCloudRefs);
                    cloudLastPickedIdxRef.current = null;
                  }}
                >
                  {allUnimportedCloudPicked
                    ? t("Clear Selection", "取消全选")
                    : t("Select Unimported", "全选未入库")}
                </button>
              </div>

              <div className="cloud-toolbar-right">
                <div className="cloud-storage-toggle" role="radiogroup" aria-label={t("Storage mode", "保存模式")}>
                  {(
                    [
                      {
                        id: "index_only",
                        label: t("Index Only", "仅建索引（省空间）"),
                        title: t(
                          "Save only covers & AI embeddings; stream or open source link when playing.",
                          "不下载原文件，只存封面与 AI 画面索引，播放时直连或跳转 Alist",
                        ),
                      },
                      {
                        id: "store_original",
                        label: t("Save Originals", "保存原片到本地"),
                        title: t(
                          "Backup full videos and photos to CineVec storage for offline playback.",
                          "将原视频/原图备份到 CineVec 存储，断网也能播",
                        ),
                      },
                    ] as const
                  ).map((opt) => {
                    const active = cloudStorageMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`cloud-storage-btn${active ? " active" : ""}`}
                        title={opt.title}
                        onClick={() => setCloudStorageMode(opt.id)}
                      >
                        {active ? (
                          <motion.span
                            layoutId="cloud-storage-pill"
                            className="cloud-storage-pill"
                            transition={{ type: "spring", stiffness: 440, damping: 34 }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="cloud-storage-label">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="btn primary"
                  disabled={cloudPickedRefs.length === 0}
                  onClick={() => void handleCloudImportSelected()}
                >
                  <CloudArrowDown size={14} />
                  <span>
                    {t(`Import Selected (${cloudPickedRefs.length})`, `导入所选 (${cloudPickedRefs.length})`)}
                  </span>
                </button>
              </div>
            </div>

            {/* Required subtle caveat notice line */}
            <div className="plugin-caveat-note" role="note">
              <Info size={13} weight="fill" />
              <span>
                {t(
                  "Note: Cloud drives with strict hotlink checks (e.g. 115, Quark, Aliyun, Baidu) may return 403 on direct playback. Enable proxy (/p/) in OpenList/Alist, or use \"Open Source\" / a local player. Browser codec limits apply to MKV/AC3/HEVC.",
                  "提示：115、夸克、阿里、百度等网盘防盗链较严，如站内无法直接播放，建议在 OpenList/Alist 开启代理（/p/），或点「打开源位置」/ 使用本地播放器观看；MKV、AC3、部分 H.265 编码受浏览器限制。",
                )}
              </span>
            </div>

            {/* Import Progress Console */}
            {activeRun ? (
              <PluginImportPipeline
                run={activeRun}
                pluginKind="cinealist"
                onDismiss={() => setActiveRun(null)}
              />
            ) : null}

            {/* Folder Cards (shown in normal folder-browse mode) */}
            {!cloudRecursiveActive && cloudGroupBy === "folder" && cloudFolders.length > 0 ? (
              <div className="cloud-folder-grid">
                {cloudFolders.map((folder) => (
                  <button
                    key={folder.path}
                    type="button"
                    className="cloud-folder-card"
                    onClick={() => void loadCloudDir(folder.path, false, false)}
                    title={folder.name}
                  >
                    <span className="cloud-folder-icon">
                      <FolderSimple size={18} weight="fill" />
                    </span>
                    <span className="cloud-folder-name">{folder.name}</span>
                    <CaretRight size={14} className="cloud-folder-arrow" />
                  </button>
                ))}
              </div>
            ) : null}

            {/* 4-col Media Grid (Flat or Grouped by Folder/Month) / Loading / Empty State */}
            {cloudDirLoading && cloudFolders.length === 0 && visibleCloudMedia.length === 0 ? (
              <div className="cloud-empty-state">
                <SpinnerGap size={26} className="spin" />
                <strong>{t("Loading directory...", "正在读取目录...")}</strong>
              </div>
            ) : visibleCloudMedia.length > 0 ? (
              cloudGroupedSections ? (
                <div className="cloud-groups-wrap">
                  {cloudGroupedSections.map((group) => {
                    const groupUnimported = group.items
                      .filter((m) => !m.already_imported)
                      .map((m) => m.ref_id);
                    const groupAllPicked =
                      groupUnimported.length > 0 &&
                      groupUnimported.every((id) => cloudPickedRefs.includes(id));
                    return (
                      <section className="cloud-group-section" key={group.key}>
                        <div className="cloud-group-head">
                          <div className="cloud-group-title-wrap">
                            {group.kind === "month" ? (
                              <CalendarBlank size={14} weight="fill" />
                            ) : (
                              <FolderSimple size={14} weight="fill" />
                            )}
                            <span className="cloud-group-title" title={group.label}>
                              {group.label}
                            </span>
                            <span className="cloud-group-count">
                              {t(`${group.items.length} items`, `${group.items.length} 项`)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn ghost cloud-group-pick-btn"
                            disabled={groupUnimported.length === 0}
                            onClick={() => {
                              setCloudPickedRefs((prev) => {
                                if (groupAllPicked) {
                                  const drop = new Set(groupUnimported);
                                  return prev.filter((id) => !drop.has(id));
                                }
                                return Array.from(new Set([...prev, ...groupUnimported]));
                              });
                            }}
                          >
                            {groupAllPicked
                              ? t("Clear Group", "取消本组")
                              : group.kind === "month"
                                ? t("Select Month", "全选本月")
                                : t("Select Group", "全选本组")}
                          </button>
                        </div>
                        <div className="hit-grid cloud-media-grid">
                          {group.items.map(renderCloudMediaTile)}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div className="hit-grid cloud-media-grid">
                  {displayedCloudMedia.map(renderCloudMediaTile)}
                </div>
              )
            ) : cloudFolders.length === 0 || cloudRecursiveActive ? (
              <div className="cloud-empty-state">
                <FolderOpen size={30} weight="duotone" />
                <strong>
                  {cloudRecursiveActive
                    ? t("No media found in subfolders", "子目录中未发现媒体文件")
                    : t("This folder is empty", "当前目录暂无文件")}
                </strong>
                <p>
                  {t(
                    "Choose another directory from the sidebar or breadcrumb bar above.",
                    "可以从左侧快捷目录或上方路径栏切换到其他文件夹。",
                  )}
                </p>
              </div>
            ) : cloudMedia.length > 0 ? (
              <div className="cloud-empty-state">
                <MagnifyingGlass size={26} />
                <strong>{t("No matching media under current filter", "当前筛选条件下暂无媒体")}</strong>
                <p>
                  {t("Switch back to \"All\" to view all files in this directory.", "切换回「全部」即可查看当前目录下的所有媒体文件。")}
                </p>
              </div>
            ) : null}
            {visibleCloudMedia.length > cloudRenderLimit ? (
              <div className="cloud-load-more">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setCloudRenderLimit((n) => n + CLOUD_PAGE_SIZE)}
                >
                  {t(
                    `Load more (${visibleCloudMedia.length - cloudRenderLimit} remaining)`,
                    `显示更多（还有 ${visibleCloudMedia.length - cloudRenderLimit} 项）`,
                  )}
                </button>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {/* Collector Workspace: Step 1 Login Wizard OR Daily 3-Block Main UI */}
      {isCollector && !auth?.authenticated ? (
        <div className="plugin-login-card">
          <div className="plugin-login-head">
            <QrCode size={22} />
            <div>
              <strong>{t("One-Time Account Sign-In", "一步登录账号（全链路复用，仅需登录一次）")}</strong>
              <p className="hint">
                {t("Sign in once to browse chats, preview thumbnails, and run built-in multi-threaded downloads.", "只需登录这一次，即可同时拉取群列表、浏览缩略图并跑满内置多线程下载。")}
              </p>
            </div>
          </div>

          <div className="plugin-login-tabs">
            <button
              type="button"
              className={`btn${authMode === "qr" ? " primary" : " ghost"}`}
              onClick={() => setAuthMode("qr")}
            >
              {t("QR Code (Recommended)", "扫码登录（推荐）")}
            </button>
            <button
              type="button"
              className={`btn${authMode === "phone" ? " primary" : " ghost"}`}
              onClick={() => setAuthMode("phone")}
            >
              {t("Phone + Code", "手机号 + 验证码")}
            </button>
          </div>

          {authMode === "qr" ? (
            <div className="plugin-qr-box">
              {auth?.need_2fa ? (
                <form className="plugin-phone-form" style={{ width: "100%" }} onSubmit={(e) => void handleSubmitQr2FA(e)}>
                  <p className="hint">{auth.message || t("Enter your Telegram 2FA password:", "请输入 Telegram 两步验证密码：")}</p>
                  <input
                    className="input"
                    type="password"
                    value={password2fa}
                    onChange={(e) => setPassword2fa(e.target.value)}
                    placeholder={t("Two-Step Verification password...", "输入两步验证密码...")}
                    required
                  />
                  <button type="submit" className="btn primary" disabled={authBusy}>
                    {authBusy ? <SpinnerGap size={14} className="spin" /> : <Check size={14} />}
                    {t("Confirm 2FA & Connect", "验证 2FA 并登录")}
                  </button>
                </form>
              ) : auth?.qr_data_url ? (
                <>
                  <div className="plugin-qr-frame">
                    <img src={auth.qr_data_url} alt="Login QR" />
                  </div>
                  <p className="hint">
                    <SpinnerGap size={13} className="spin" style={{ marginRight: 6, verticalAlign: "-2px" }} />
                    {t("Scan with Telegram → Settings → Devices → Link Desktop Device (auto-connects once scanned)", "手机打开 Telegram → 设置 → 设备 → 关联桌面设备扫码（扫完自动登录，二维码会自动刷新防过期）")}
                  </p>
                </>
              ) : (
                <button type="button" className="btn primary" disabled={authBusy} onClick={() => void handleStartQrLogin()}>
                  {authBusy ? <SpinnerGap size={14} className="spin" /> : <QrCode size={15} />}
                  {authBusy ? t("Generating QR...", "正在生成二维码...") : t("Generate Login QR Code", "生成登录二维码")}
                </button>
              )}
            </div>
          ) : (
            <form className="plugin-phone-form" onSubmit={(e) => void handlePhoneLogin(e)}>
              <input
                className="input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t("Phone number with country code, e.g. +86...", "带区号手机号，如 +86138...")}
                required
              />
              {auth?.need_code ? (
                <input
                  className="input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={t("Login verification code...", "输入 Telegram 收到的验证码...")}
                  required
                />
              ) : null}
              {auth?.need_2fa ? (
                <input
                  className="input"
                  type="password"
                  value={password2fa}
                  onChange={(e) => setPassword2fa(e.target.value)}
                  placeholder={t("Two-Step Verification password...", "输入两步验证密码...")}
                  required
                />
              ) : null}
              <button type="submit" className="btn primary" disabled={authBusy}>
                {authBusy ? <SpinnerGap size={14} className="spin" /> : null}
                {auth?.need_code || auth?.need_2fa ? t("Verify & Connect", "验证并连接") : t("Send Code", "发送验证码")}
              </button>
            </form>
          )}

          <div style={{ marginTop: 14, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
            <button
              type="button"
              className="btn ghost"
              style={{ fontSize: 12 }}
              onClick={() => setProxyOpen((v) => !v)}
            >
              {proxyOpen ? t("Hide Proxy", "收起代理设置") : t("Need a proxy? (SOCKS5 / HTTP)", "需要网络代理？(如 socks5://127.0.0.1:7890)")}
            </button>
            {proxyOpen ? (
              <div style={{ marginTop: 8 }}>
                <input
                  className="input"
                  value={proxyDraft}
                  onChange={(e) => setProxyDraft(e.target.value)}
                  placeholder="socks5://127.0.0.1:7890"
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : isCollector ? (
        <div className="plugin-collector-layout">
          {/* Top direct link grabber */}
          <form className="plugin-link-bar" onSubmit={(e) => void handleDirectLinks(e)}>
            <LinkSimple size={16} />
            <input
              value={linksInput}
              onChange={(e) => setLinksInput(e.target.value)}
              placeholder={t("Paste t.me/... message links to download & import directly...", "粘贴一条或多条 t.me/... 消息链接，立即多线程下载并导入本体...")}
            />
            <button type="submit" className="btn primary" disabled={!linksInput.trim()}>
              <CloudArrowDown size={14} />
              <span>{t("Grab", "直抓")}</span>
            </button>
          </form>

          {/* Split workspace: Left Chat List + Right Media Stage */}
          <div className="plugin-collector-split">
            <aside className="plugin-chat-sidebar">
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                <div className="lib-search-box" style={{ flex: 1, minWidth: 0 }}>
                  <MagnifyingGlass size={14} />
                  <input
                    value={chatFilter}
                    onChange={(e) => setChatFilter(e.target.value)}
                    placeholder={t("Search joined chats...", "搜索已加入的群组 / 频道...")}
                  />
                </div>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ padding: "0 10px", fontSize: 12 }}
                  disabled={chatsRefreshing}
                  onClick={() => void handleRefreshChats()}
                  title={t("Refresh chat list from Telegram", "从 Telegram 刷新群组列表")}
                >
                  {chatsRefreshing ? <SpinnerGap size={13} className="spin" /> : t("Sync", "刷新")}
                </button>
              </div>
              <div className="plugin-chat-list">
                {filteredChats.length === 0 ? (
                  <p className="hint" style={{ padding: 12 }}>{t("No chats loaded yet.", "暂无群组列表。")}</p>
                ) : (
                  filteredChats.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className={`plugin-chat-item${selectedChat?.id === c.id ? " active" : ""}`}
                      onClick={() => {
                        setSelectedChat(c);
                        setPickedRefs([]);
                      }}
                    >
                      <strong>{c.title}</strong>
                      {c.username ? <span>@{c.username}</span> : null}
                    </button>
                  ))
                )}
              </div>
            </aside>

            <section className="plugin-stage-main">
              {selectedChat ? (
                <>
                  <div className="plugin-stage-toolbar">
                    <div>
                      <strong style={{ fontSize: 16 }}>{selectedChat.title}</strong>
                      {selectedChat.username ? <span className="hint" style={{ marginLeft: 8 }}>@{selectedChat.username}</span> : null}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {(["all", "video", "image"] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`cinema-about-btn${mediaFilter === k ? " active" : ""}`}
                          onClick={() => setMediaFilter(k)}
                        >
                          {k === "all" ? t("All", "全部") : k === "video" ? t("Videos", "仅视频") : t("Images", "仅图片")}
                        </button>
                      ))}
                      <button type="button" className="btn" disabled={candidatesLoading} onClick={() => void handleBrowseCandidates(false)}>
                        {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : <MagnifyingGlass size={14} />}
                        <span>{t("Browse & Pick", "浏览缩略图勾选")}</span>
                      </button>
                      <CinemaSelect
                        value={String(syncDays)}
                        options={[
                          { value: "7", label: t("Last 7 Days", "最近 7 天") },
                          { value: "30", label: t("Last 30 Days", "最近 30 天") },
                          { value: "90", label: t("Last 90 Days", "最近 90 天") },
                          { value: "0", label: t("All History", "全部历史") },
                        ]}
                        onChange={(val) => setSyncDays(Number(val))}
                        ariaLabel={t("History range", "拉取时间范围")}
                      />
                      <button type="button" className="btn primary" onClick={() => void handleSyncRecent(syncDays)}>
                        <CloudArrowDown size={14} />
                        <span>{syncDays > 0 ? t(`Sync ${syncDays}d`, `拉取最近 ${syncDays} 天`) : t("Sync All", "拉取全部历史")}</span>
                      </button>
                      {hasStoreOriginalOption ? (
                        <label
                          className={`check-row plugin-save-orig-pill${storeOriginalEnabled ? " active" : ""}`}
                          style={{ cursor: cfgBusy ? "wait" : "pointer" }}
                          title={t(
                            "When checked, full original photos and videos are stored in CineVec storage; when unchecked, only covers, keyframes and source links are saved.",
                            "勾选后将把完整原图/原视频保存到本体库中；不勾选则仅保存封面、关键帧切片与来源链接以节省空间。",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={storeOriginalEnabled}
                            disabled={cfgBusy}
                            onChange={(e) => void handleToggleStoreOriginal(e.target.checked)}
                          />
                          <span>{t("Save Originals", "保留原文件到库")}</span>
                        </label>
                      ) : null}
                    </div>
                  </div>

                  {/* Active run progress console */}
                  {activeRun ? (
                    <PluginImportPipeline
                      run={activeRun}
                      pluginKind="cinegram"
                      onDismiss={() => setActiveRun(null)}
                    />
                  ) : null}

                  {/* Candidate Picker 4-col grid */}
                  {candidates.length > 0 ? (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                        <span className="hint">
                          {t(`${candidates.length} media items · ${pickedRefs.length} selected`, `共 ${candidates.length} 条媒体 · 已选 ${pickedRefs.length} 条`)}
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => {
                              const fresh = candidates.filter((c) => !c.already_imported).map((c) => c.ref_id);
                              setPickedRefs(pickedRefs.length === fresh.length ? [] : fresh);
                            }}
                          >
                            {t("Select Unimported", "全选未入库")}
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={pickedRefs.length === 0}
                            onClick={() => void handleImportPicked()}
                          >
                            <CloudArrowDown size={14} />
                            <span>{t(`Import Selected (${pickedRefs.length})`, `高速导入所选 (${pickedRefs.length})`)}</span>
                          </button>
                        </div>
                      </div>
                      <div className="hit-grid">
                        {candidates.map((c) => {
                          const picked = pickedRefs.includes(c.ref_id);
                          const dur = c.kind === "video" ? formatDuration(c.duration_seconds) : null;
                          return (
                            <article
                              key={c.ref_id}
                              className={`lib-tile${picked ? " is-checked checked" : ""}${c.already_imported ? " is-imported" : ""}`}
                              onClick={() =>
                                setPickedRefs((prev) =>
                                  prev.includes(c.ref_id) ? prev.filter((x) => x !== c.ref_id) : [...prev, c.ref_id],
                                )
                              }
                            >
                              <div className="lib-thumb-wrap">
                                {c.thumb_data_url ? (
                                  <img className="lib-thumb" src={c.thumb_data_url} alt={c.title} loading="lazy" />
                                ) : (
                                  <div className="lib-thumb lib-thumb-empty">
                                    {c.kind === "video" ? <FilmStrip size={26} /> : <ImageSquare size={26} />}
                                  </div>
                                )}
                                <span className={`lib-check${picked ? " on" : ""}`}>
                                  {picked ? <Check size={12} weight="bold" /> : null}
                                </span>
                                {dur ? <span className="duration-badge">{dur}</span> : null}
                                {c.already_imported ? (
                                  <span className="plugin-imported-tag">{t("Imported", "已入库")}</span>
                                ) : null}
                                <div className="lib-cap">
                                  <span className="lib-cap-name" title={c.title}>
                                    {c.title} {fmtBytes(c.size_bytes) ? `· ${fmtBytes(c.size_bytes)}` : ""}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                      {nextOffsetId > 0 ? (
                        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
                          <button
                            type="button"
                            className="btn"
                            disabled={candidatesLoading}
                            onClick={() => void handleBrowseCandidates(true)}
                          >
                            {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : null}
                            <span>{t("Load Earlier Messages", "加载更早的聊天记录")}</span>
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <Empty title={t("Ready to collect", "选好群组，随时开抓")}>
                      {t("Click 'Browse & Pick' to preview thumbnails, or 'Sync Last 7 Days' for instant multi-threaded import.", "点「浏览缩略图勾选」精挑细选，或直接点「拉取最近 7 天」全速多线程导入。")}
                    </Empty>
                  )}
                </>
              ) : (
                <Empty title={t("Select a chat", "请先从左侧选择一个群组")}>
                  {t("Pick any joined group or channel on the left to browse or sync media.", "在左侧点击任意已加入的群组或频道，即可浏览缩略图或一键高速拉取。")}
                </Empty>
              )}
            </section>
          </div>
        </div>
      ) : isArchive ? (
        <div className="plugin-collector-layout">
          {/* Top Local Export / Cache Folder Scanner */}
          {/* Top platform tabs (WeChat / QQ) + native folder picker bar */}
          <div
            className="plugin-link-bar"
            style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px" }}
          >
            <div className="archive-platform-switch" role="tablist" aria-label={t("Chat platform", "聊天平台")}>
              {(
                [
                  { id: "wechat", label: t("WeChat", "微信") },
                  { id: "qq", label: "QQ" },
                ] as const
              ).map((tab) => {
                const isActive = archivePlatform === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`archive-platform-btn${isActive ? " active" : ""}`}
                    onClick={() => void handleSwitchArchivePlatform(tab.id)}
                    disabled={archivePicking || archiveScanning}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="archive-platform-pill"
                        className="archive-platform-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="archive-platform-label">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                flex: 1,
                minWidth: 220,
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "7px 12px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.08)",
                overflow: "hidden",
              }}
              title={currentArchiveDir || ""}
            >
              <FolderOpen size={15} style={{ flexShrink: 0, opacity: 0.7 }} />
              <span
                style={{
                  fontSize: 13,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  opacity: currentArchiveDir ? 0.92 : 0.5,
                }}
              >
                {currentArchiveDir ||
                  (archivePlatform === "wechat"
                    ? t("No WeChat folder selected yet — click Choose Folder", "尚未选择微信目录，请点击右侧「选择目录」")
                    : t("No QQ folder selected yet — click Choose Folder", "尚未选择 QQ 目录，请点击右侧「选择目录」"))}
              </span>
            </div>

            <button
              type="button"
              className="btn primary"
              disabled={archivePicking || archiveScanning}
              onClick={() => void handlePickArchiveDirectory()}
            >
              {archivePicking ? <SpinnerGap size={14} className="spin" /> : <FolderOpen size={14} />}
              <span>
                {archivePicking
                  ? t("Choosing...", "选择中...")
                  : currentArchiveDir
                    ? t("Change Folder", "更改目录")
                    : t("Choose Folder", "选择目录")}
              </span>
            </button>

            {currentArchiveDir ? (
              <button
                type="button"
                className="btn"
                disabled={archivePicking || archiveScanning}
                onClick={() => void scanArchiveDir(archivePlatform, currentArchiveDir)}
              >
                {archiveScanning ? <SpinnerGap size={14} className="spin" /> : <MagnifyingGlass size={14} />}
                <span>{archiveScanning ? t("Scanning...", "扫描中...") : t("Rescan", "重新扫描")}</span>
              </button>
            ) : null}
          </div>

          {/* Split workspace: Left Session List + Right Media Stage */}
          <div className={`plugin-collector-split archive-split${archiveSwitching ? " is-switching" : ""}`}>
            <aside className="plugin-chat-sidebar">
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                <div className="lib-search-box" style={{ flex: 1, minWidth: 0 }}>
                  <MagnifyingGlass size={14} />
                  <input
                    value={chatFilter}
                    onChange={(e) => setChatFilter(e.target.value)}
                    placeholder={t("Search sessions...", "搜索群聊 / 好友会话...")}
                  />
                </div>
              </div>
              <div className="plugin-chat-list">
                {filteredChats.length === 0 ? (
                  <p className="hint" style={{ padding: 12 }}>
                    {t("Click Choose Folder above to select your WeChat or QQ directory.", "请先点击上方「选择目录」选择微信或 QQ 文件夹。")}
                  </p>
                ) : (
                  filteredChats.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className={`plugin-chat-item${selectedChat?.id === c.id ? " active" : ""}`}
                      onClick={() => {
                        setSelectedChat(c);
                        setPickedRefs([]);
                      }}
                    >
                      <strong>{c.title}</strong>
                      <span>
                        {(c.platform || "archive").toUpperCase()} · {c.media_count ?? 0}{" "}
                        {t("items", "项")}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </aside>

            <section className="plugin-stage-main">
              {selectedChat ? (
                <>
                  <div className="plugin-stage-toolbar">
                    <div>
                      <strong style={{ fontSize: 16 }}>{selectedChat.title}</strong>
                      <span className="hint" style={{ marginLeft: 8 }}>
                        {(selectedChat.platform || "").toUpperCase()} ·{" "}
                        {t(
                          `${selectedChat.photo_count ?? 0} photos · ${selectedChat.video_count ?? 0} videos`,
                          `${selectedChat.photo_count ?? 0} 张图片 · ${selectedChat.video_count ?? 0} 个视频`,
                        )}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {(["all", "video", "image"] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`cinema-about-btn${mediaFilter === k ? " active" : ""}`}
                          onClick={() => setMediaFilter(k)}
                        >
                          {k === "all" ? t("All", "全部") : k === "video" ? t("Videos", "仅视频") : t("Images", "仅图片")}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn"
                        disabled={candidatesLoading}
                        onClick={() => void handleBrowseArchiveCandidates(false)}
                      >
                        {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : <MagnifyingGlass size={14} />}
                        <span>{t("Browse & Pick", "浏览缩略图勾选")}</span>
                      </button>
                      <CinemaSelect
                        value={String(archiveDays)}
                        options={[
                          { value: "0", label: t("All History", "全部历史") },
                          { value: "7", label: t("Last 7 Days", "最近 7 天") },
                          { value: "30", label: t("Last 30 Days", "最近 30 天") },
                          { value: "90", label: t("Last 90 Days", "最近 90 天") },
                        ]}
                        onChange={(val) => setArchiveDays(Number(val))}
                        ariaLabel={t("History range", "时间范围")}
                      />
                      <button type="button" className="btn primary" onClick={() => void handleImportArchive(false)}>
                        <CloudArrowDown size={14} />
                        <span>{archiveDays > 0 ? t(`Import ${archiveDays}d`, `导入最近 ${archiveDays} 天`) : t("Import All", "导入全部")}</span>
                      </button>
                      {hasStoreOriginalOption ? (
                        <label
                          className={`check-row plugin-save-orig-pill${storeOriginalEnabled ? " active" : ""}`}
                          style={{ cursor: cfgBusy ? "wait" : "pointer" }}
                          title={t(
                            "When checked, full original photos and videos are stored in CineVec storage; when unchecked, only covers and keyframe embeddings are saved.",
                            "勾选后将把完整原图/原视频保存到本体库中（推荐，避免删掉导出目录后无法播放）；不勾选则仅保存封面与关键帧切片。",
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={storeOriginalEnabled}
                            disabled={cfgBusy}
                            onChange={(e) => void handleToggleStoreOriginal(e.target.checked)}
                          />
                          <span>{t("Save Originals", "保留原文件到库")}</span>
                        </label>
                      ) : null}
                    </div>
                  </div>

                  {activeRun ? (
                    <div className="plugin-run-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                        <strong>
                          {activeRun.status === "running" ? <SpinnerGap size={13} className="spin" style={{ marginRight: 6 }} /> : null}
                          {activeRun.step || activeRun.action_id}
                        </strong>
                        <span className="mono" style={{ fontSize: 12 }}>
                          {Math.round((activeRun.progress || 0) * 100)}%
                        </span>
                      </div>
                      <div className="plugin-progress-track">
                        <div className="plugin-progress-fill" style={{ width: `${Math.max(4, Math.min(100, (activeRun.progress || 0) * 100))}%` }} />
                      </div>
                      {activeRun.logs.length > 0 ? (
                        <pre className="plugin-log-box">{activeRun.logs.slice(-12).join("\n")}</pre>
                      ) : null}
                    </div>
                  ) : null}

                  {candidates.length > 0 ? (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                        <span className="hint">
                          {t(`${candidates.length} media items · ${pickedRefs.length} selected`, `共 ${candidates.length} 条媒体 · 已选 ${pickedRefs.length} 条`)}
                        </span>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => {
                              const fresh = candidates.filter((c) => !c.already_imported).map((c) => c.ref_id);
                              setPickedRefs(pickedRefs.length === fresh.length ? [] : fresh);
                            }}
                          >
                            {t("Select Unimported", "全选未入库")}
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={pickedRefs.length === 0}
                            onClick={() => void handleImportArchive(true)}
                          >
                            <CloudArrowDown size={14} />
                            <span>{t(`Import Selected (${pickedRefs.length})`, `导入所选 (${pickedRefs.length})`)}</span>
                          </button>
                        </div>
                      </div>
                      <div className="hit-grid">
                        {candidates.map((c) => {
                          const picked = pickedRefs.includes(c.ref_id);
                          const ctxHint = (c as PluginCandidate & { context?: string }).context;
                          return (
                            <article
                              key={c.ref_id}
                              className={`lib-tile${picked ? " is-checked checked" : ""}${c.already_imported ? " is-imported" : ""}`}
                              title={ctxHint || c.title}
                              onClick={() =>
                                setPickedRefs((prev) =>
                                  prev.includes(c.ref_id) ? prev.filter((x) => x !== c.ref_id) : [...prev, c.ref_id],
                                )
                              }
                            >
                              <div className="lib-thumb-wrap">
                                {c.thumb_data_url ? (
                                  <img className="lib-thumb" src={c.thumb_data_url} alt={c.title} loading="lazy" />
                                ) : (
                                  <div className="lib-thumb lib-thumb-empty">
                                    {c.kind === "video" ? <FilmStrip size={26} /> : <ImageSquare size={26} />}
                                  </div>
                                )}
                                <span className={`lib-check${picked ? " on" : ""}`}>
                                  {picked ? <Check size={12} weight="bold" /> : null}
                                </span>
                                {c.already_imported ? (
                                  <span className="plugin-imported-tag">{t("Imported", "已入库")}</span>
                                ) : null}
                                <div className="lib-cap">
                                  <span className="lib-cap-name" title={ctxHint || c.title}>
                                    {c.title} {fmtBytes(c.size_bytes) ? `· ${fmtBytes(c.size_bytes)}` : ""}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                      {nextOffsetId > 0 ? (
                        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
                          <button
                            type="button"
                            className="btn"
                            disabled={candidatesLoading}
                            onClick={() => void handleBrowseArchiveCandidates(true)}
                          >
                            {candidatesLoading ? <SpinnerGap size={14} className="spin" /> : null}
                            <span>{t("Load More Media", "加载更多媒体")}</span>
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <Empty title={t("Ready to import", "选好会话，随时导入")}>
                      {t(
                        "Click 'Browse & Pick' to preview thumbnails and select items, or click 'Import All' to batch import this session.",
                        "点「浏览缩略图勾选」精挑细选，或直接点「导入全部」批量导入该会话中的图片与视频。",
                      )}
                    </Empty>
                  )}
                </>
              ) : (
                <Empty title={t("Scan a chat export folder", "请先扫描聊天记录目录")}>
                  {t(
                    "Paste a local WeChat (MemoTrace/WeFlow) or QQ (QCE/QQExporter) export folder path above, or any local media cache directory.",
                    "在上方填入微信（MemoTrace / WeFlow）或 QQ（QCE / QQExporter）导出的聊天记录文件夹路径，或本地缓存目录后点击「扫描目录」。",
                  )}
                </Empty>
              )}
            </section>
          </div>
        </div>
      ) : isCloud ? null : (
        /* Generic Schema-Driven Plugin Workspace */
        <div className="plugin-generic-layout">
          <div className="plugin-actions-row">
            {(plugin.manifest.actions || []).map((act) => (
              <button
                key={act.id}
                type="button"
                className="btn primary"
                onClick={() => {
                  void api
                    .runPluginAction(plugin.id, act.id, {}, Boolean(act.async))
                    .then((res) => {
                      if (act.async) setActiveRun(res as unknown as PluginRun);
                      else setNotice(t(`Action ${act.label} completed.`, `动作「${act.label}」执行完成。`));
                    })
                    .catch((err) => setError(err instanceof Error ? err.message : "Action failed"));
                }}
              >
                <Play size={13} weight="fill" />
                <span>{act.label}</span>
              </button>
            ))}
          </div>
          {runs.length > 0 ? (
            <div className="plugin-run-card" style={{ marginTop: 14 }}>
              <strong>{t("Recent Runs", "最近运行记录")}</strong>
              {runs.slice(0, 5).map((r) => (
                <div key={r.id} style={{ fontSize: 12, marginTop: 6, opacity: 0.8 }}>
                  <code>{r.action_id}</code> · {r.status} · {r.step}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* CloudDrive Import Current Folder Confirm Modal */}
      {cloudImportDirOpen ? (
        <Portal>
          <div className="modal-backdrop" onClick={() => setCloudImportDirOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("Import current folder", "导入当前目录")}
              className="modal-card plugin-adv-modal cloud-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <header className="modal-head">
                <strong>{t("Import Current Folder", "导入当前目录")}</strong>
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setCloudImportDirOpen(false)}
                  aria-label="Close"
                >
                  <X size={14} />
                </button>
              </header>
              <div className="plugin-adv-body">
                <div className="cloud-modal-path" title={cloudPath}>
                  {cloudPath}
                </div>
                <label className="check-row" style={{ cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={cloudIncludeSubdirs}
                    onChange={(e) => setCloudIncludeSubdirs(e.target.checked)}
                  />
                  <span>
                    <strong>{t("Include subfolders", "包含子文件夹")}</strong>
                    <small style={{ display: "block", opacity: 0.65 }}>
                      {t(
                        "Recursively scan and import media items inside nested folders.",
                        "递归扫描并导入当前目录下的所有子文件夹媒体。",
                      )}
                    </small>
                  </span>
                </label>
                <div className="cloud-modal-summary">
                  {cloudStorageMode === "index_only" ? (
                    <>
                      <strong>{t("Current Mode: Index Only (Space Saver)", "当前模式：仅建索引（省空间）")}</strong>
                      <div style={{ marginTop: 4, opacity: 0.82 }}>
                        {t(
                          "Only covers and AI embeddings are stored locally; original files stay on OpenList / Alist.",
                          "不下载原文件，只保存封面与 AI 画面索引，播放时直连或跳转 Alist。",
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <strong>{t("Current Mode: Save Originals Locally", "当前模式：保存原片到本地")}</strong>
                      <div style={{ marginTop: 4, opacity: 0.82 }}>
                        {t(
                          "Full original videos and photos will be backed up to CineVec storage.",
                          "将原视频/原图备份到 CineVec 存储，断网也能播。",
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
              <div className="panel-actions plugin-adv-foot">
                <button type="button" className="btn ghost" onClick={() => setCloudImportDirOpen(false)}>
                  {t("Cancel", "取消")}
                </button>
                <button type="button" className="btn primary" onClick={() => void handleCloudImportDirectory()}>
                  <CloudArrowDown size={14} />
                  <span>{t("Start Import", "开始导入")}</span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      ) : null}

      {/* Manual Telegram Desktop Export (result.json) Import Modal */}
      {exportOpen ? (
        <Portal>
          <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
            <form
              role="dialog"
              aria-modal="true"
              aria-label={t("Import Telegram Desktop Export", "手动导入 Telegram 导出聊天记录")}
              className="modal-card plugin-adv-modal"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void handleImportExport(e)}
            >
              <header className="modal-head">
                <strong>{t("Import Telegram Desktop Export", "手动导入 Telegram 导出聊天记录")}</strong>
                <button type="button" className="dock-icon-btn" onClick={() => setExportOpen(false)} aria-label="Close">
                  <X size={14} />
                </button>
              </header>
              <div className="plugin-adv-body">
                <p className="hint" style={{ marginBottom: 14 }}>
                  {t(
                    "Enter the local folder path exported from Telegram Desktop (containing result.json + photos/video_files). Duplicate items are skipped automatically.",
                    "填入 Telegram Desktop 导出的本地文件夹路径（包含 result.json 与 photos/video_files 目录），支持自动去重与保留文案标签。",
                  )}
                </p>
                <input
                  className="input"
                  autoFocus
                  value={exportDir}
                  onChange={(e) => setExportDir(e.target.value)}
                  placeholder="D:\tg_export\ChatExport_2026-12-12"
                  required
                />
                {hasStoreOriginalOption ? (
                  <label className="check-row" style={{ marginTop: 14 }}>
                    <input
                      type="checkbox"
                      checked={storeOriginalEnabled}
                      disabled={cfgBusy}
                      onChange={(e) => void handleToggleStoreOriginal(e.target.checked)}
                    />
                    <span>
                      <strong>{t("Save original photos & videos to library", "保留原图与原视频到本体库")}</strong>
                      <small style={{ display: "block", opacity: 0.65 }}>
                        {t(
                          "Unchecked = save only covers, keyframe embeddings & source links (zero-retention mode).",
                          "不勾选则仅保存封面、关键帧向量与原链接（零保留省空间模式）。",
                        )}
                      </small>
                    </span>
                  </label>
                ) : null}
              </div>
              <div className="panel-actions plugin-adv-foot">
                <button type="button" className="btn ghost" onClick={() => setExportOpen(false)}>
                  {t("Cancel", "取消")}
                </button>
                <button type="submit" className="btn primary" disabled={!exportDir.trim()}>
                  <CloudArrowDown size={14} />
                  <span>{t("Start Import", "开始导入")}</span>
                </button>
              </div>
            </form>
          </div>
        </Portal>
      ) : null}

      {/* Collapsible Advanced Settings Drawer */}
      {advOpen ? (
        <Portal>
          <div className="modal-backdrop" onClick={() => setAdvOpen(false)}>
            <form
              role="dialog"
              aria-modal="true"
              aria-label={t(`${plugin.name} · Advanced Settings`, `${plugin.name} · 高级设置`)}
              className="modal-card plugin-adv-modal"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void handleSaveConfig(e)}
            >
              <header className="modal-head">
                <strong>{t(`${plugin.name} · Advanced Settings`, `${plugin.name} · 高级设置`)}</strong>
                <button type="button" className="dock-icon-btn" onClick={() => setAdvOpen(false)} aria-label="Close">
                  <X size={14} />
                </button>
              </header>
              <div className="plugin-adv-body">
                {schemaFields.length === 0 ? (
                  <p className="hint">{t("No configurable options declared.", "该插件未声明额外配置项。")}</p>
                ) : (
                  schemaFields.map(renderSchemaField)
                )}
              </div>
              <div className="panel-actions plugin-adv-foot">
                <button type="button" className="btn ghost" onClick={() => setAdvOpen(false)}>
                  {t("Cancel", "取消")}
                </button>
                <button type="submit" className="btn primary" disabled={cfgBusy}>
                  {cfgBusy ? t("Saving...", "保存中...") : t("Save Settings", "保存设置")}
                </button>
              </div>
            </form>
          </div>
        </Portal>
      ) : null}
    </div>
  );
}
