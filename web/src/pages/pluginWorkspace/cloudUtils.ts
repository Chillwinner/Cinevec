import type { CloudFavorite, CloudFolder, CloudMediaItem } from "./types";

export function capRecord<T>(rec: Record<string, T>, maxEntries: number): Record<string, T> {
  const keys = Object.keys(rec);
  if (keys.length <= maxEntries) return rec;
  const trimmed: Record<string, T> = {};
  for (const k of keys.slice(keys.length - maxEntries)) {
    trimmed[k] = rec[k];
  }
  return trimmed;
}

export function fmtBytes(n?: number | null) {
  if (!n || n <= 0) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function normalizeCloudPath(raw?: string | null): string {
  const s = String(raw || "/").trim().replace(/\\/g, "/");
  if (!s || s === "/") return "/";
  const withLead = s.startsWith("/") ? s : `/${s}`;
  return withLead.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
}

export function parentCloudPath(raw: string): string {
  const norm = normalizeCloudPath(raw);
  if (norm === "/") return "/";
  const idx = norm.lastIndexOf("/");
  if (idx <= 0) return "/";
  return norm.slice(0, idx) || "/";
}

export function extractCloudMonthKey(raw?: string | number | null): string {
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

export function formatCloudFolderLabel(folderPath: string, rootLabel: string): string {
  const norm = normalizeCloudPath(folderPath);
  if (norm === "/") return rootLabel;
  return norm.replace(/^\/+/, "").split("/").filter(Boolean).join(" / ");
}

export function cloudBaseName(path: string): string {
  const norm = normalizeCloudPath(path);
  if (norm === "/") return "/";
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] || norm;
}

export function splitCloudBreadcrumbs(raw: string): { label: string; path: string }[] {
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

export function normalizeCloudFavorites(raw: unknown): CloudFavorite[] {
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

export const CLOUD_SCHEMA_I18N: Record<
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

export function formatCloudError(err: unknown, fallback: string, lang?: string): string {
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

export function normalizeCloudDirResponse(data: Record<string, unknown>, fallbackPath: string): {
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
