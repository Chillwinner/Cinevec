import { authorizationHeader, clearToken, readToken } from "./authStorage";
import type {
  AppSettings,
  ArchiveHealthSummary,
  Asset,
  AssetBookmark,
  AssetFacesResponse,
  AssetListResponse,
  Association,
  AuthPublicStatus,
  ClipItem,
  DashboardResponse,
  DuplicateGroup,
  FaceSearchResponse,
  FrameRecord,
  GalaxyResponse,
  Job,
  ObjectEntry,
  PersonAssetsResponse,
  PersonSummary,
  PrivacyStatus,
  SearchResponse,
  SmartCollectionItem,
  Source,
  SystemStatus,
  TagSummaryItem,
  VerifySourcesResult,
  WatchedFolderItem,
} from "./types";

const MOBILE_SERVER_KEY = "cinevec_mobile_server_url";

export function getApiBaseUrl(): string {
  try {
    const raw = (localStorage.getItem(MOBILE_SERVER_KEY) || "").trim();
    if (!raw) return "";
    return raw.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function setApiBaseUrl(url: string) {
  try {
    const cleaned = url.trim().replace(/\/+$/, "");
    if (!cleaned) {
      localStorage.removeItem(MOBILE_SERVER_KEY);
    } else {
      localStorage.setItem(MOBILE_SERVER_KEY, cleaned);
    }
  } catch {
    // ignore storage errors
  }
}

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  if (!base) return path;
  return path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;
}

export function authorizedMediaUrl(path: string, opts?: { width?: number }) {
  if (!path) return path;
  let full = resolveApiUrl(path);
  if (opts?.width && full.includes("/cover") && !full.includes("w=")) {
    const joinW = full.includes("?") ? "&" : "?";
    full = `${full}${joinW}w=${opts.width}`;
  }
  const stored = readToken();
  if (!stored?.token) return full;
  const join = full.includes("?") ? "&" : "?";
  return `${full}${join}access_token=${encodeURIComponent(stored.token)}`;
}

export class ApiError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

// Pure in-memory Protected Space unlock token (never written to localStorage)
let privacyUnlockToken: string | null = null;
export function setPrivacyUnlockToken(token: string | null) {
  privacyUnlockToken = token;
}
function privacyHeader(): Record<string, string> {
  return privacyUnlockToken ? { "X-CineVec-Unlock": privacyUnlockToken } : {};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseJsonSafe(text: string): any {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...authorizationHeader(readToken()),
    ...privacyHeader(),
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  const response = await fetch(resolveApiUrl(path), { ...init, headers });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    if (response.status === 401) {
      clearToken();
      onUnauthorized?.();
    }
    const message = data?.error?.message || `请求失败（${response.status}）`;
    throw new ApiError(message, data?.error?.code, response.status);
  }
  return data as T;
}

async function postFormData<T>(path: string, body: FormData): Promise<T> {
  const headers = { ...authorizationHeader(readToken()), ...privacyHeader() };
  const response = await fetch(resolveApiUrl(path), { method: "POST", headers, body });
  const text = await response.text();
  const data = parseJsonSafe(text);
  if (!response.ok) {
    if (response.status === 401) {
      clearToken();
      onUnauthorized?.();
    }
    throw new ApiError(data?.error?.message || `请求失败（${response.status}）`, data?.error?.code, response.status);
  }
  return data as T;
}

type AssetUpdateBody = {
  description?: string;
  display_name?: string;
  source_url?: string;
  tags?: string[];
  is_favorite?: boolean;
  is_private?: boolean;
  series?: string | null;
  attributes?: Record<string, unknown> | null;
  rating?: number;
  stack_id?: string | null;
  stack_primary?: boolean;
};

export const api = {
  health: () => request<{ status: string }>("/api/health"),
  status: () => request<SystemStatus>("/api/status"),
  sources: () => request<{ items: Source[] }>("/api/sources"),
  createSource: (body: Record<string, unknown>) =>
    request<Source>("/api/sources", { method: "POST", body: JSON.stringify(body) }),
  updateSource: (id: string, body: Record<string, unknown>) =>
    request<Source>(`/api/sources/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSource: (id: string) => request<{ ok: boolean }>(`/api/sources/${id}`, { method: "DELETE" }),
  probeSource: (id: string) => request<Source>(`/api/sources/${id}/probe`, { method: "POST" }),
  browse: (id: string, prefix = "") =>
    request<{ prefix: string; items: ObjectEntry[] }>(
      `/api/sources/${id}/browse?prefix=${encodeURIComponent(prefix)}`,
    ),
  imports: (sourceId: string, items: { object_key: string; vectorize: boolean; subtitle_object_key?: string }[]) =>
    request<{ assets: Asset[]; jobs: Job[] }>("/api/imports", {
      method: "POST",
      body: JSON.stringify({ source_id: sourceId, items }),
    }),
  uploadFiles: async (
    files: File[],
    meta: {
      relative_path: string;
      vectorize: boolean;
      subtitle_relative_path?: string;
      cover_relative_path?: string;
      is_cover?: boolean;
      store_original?: boolean;
      source_url?: string;
      description?: string;
    }[],
    onProgress?: (loaded: number, total: number) => void,
    cover?: File | null,
  ) => {
    const body = new FormData();
    body.append("meta", JSON.stringify(meta));
    files.forEach((file) => {
      body.append("files", file);
      body.append("relative_paths", (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name);
    });
    if (cover) {
      body.append("cover", cover, cover.name || "cover.jpg");
    }
    const headers = { ...authorizationHeader(readToken()), ...privacyHeader() };
    const data = await new Promise<{ assets: Asset[]; jobs: Job[]; prefix: string; batch_id: string; message: string; origin: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", resolveApiUrl("/api/uploads"));
      Object.entries(headers).forEach(([key, value]) => xhr.setRequestHeader(key, value));
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress?.(event.loaded, event.total);
      };
      xhr.onerror = () => reject(new ApiError("上传失败"));
      xhr.onload = () => {
        const parsed = parseJsonSafe(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300) {
          if (xhr.status === 401) {
            clearToken();
            onUnauthorized?.();
          }
          reject(new ApiError(parsed?.error?.message || `请求失败（${xhr.status}）`, parsed?.error?.code, xhr.status));
          return;
        }
        resolve(parsed);
      };
      xhr.send(body);
    });
    return data;
  },
  lexicalSearch: (query: string, sourceId?: string) =>
    request<{ kind: string; notes: string[]; embedding_used: boolean; items: Asset[] }>("/api/search/lexical", {
      method: "POST",
      body: JSON.stringify({ query, source_id: sourceId ?? null }),
    }),
  dashboard: (stage?: string) =>
    request<DashboardResponse>(stage ? `/api/jobs/dashboard?stage=${encodeURIComponent(stage)}` : "/api/jobs/dashboard"),
  addTag: (assetId: string, tag: string) =>
    request<{ items: string[] }>(`/api/assets/${assetId}/tags`, { method: "POST", body: JSON.stringify({ tag }) }),
  removeTag: (assetId: string, tag: string) =>
    request<{ items: string[] }>(`/api/assets/${assetId}/tags/${encodeURIComponent(tag)}`, { method: "DELETE" }),
  updateAsset: (assetId: string, body: AssetUpdateBody) =>
    request<Asset>(`/api/assets/${assetId}`, { method: "PATCH", body: JSON.stringify(body) }),
  patchAsset: (assetId: string, body: AssetUpdateBody): Promise<Asset> => api.updateAsset(assetId, body),
  backfillMeta: () => request<{ indexed: number; skipped: number }>("/api/meta/backfill", { method: "POST" }),
  uploadCover: async (assetId: string, file: File) => {
    const body = new FormData();
    body.append("cover", file, file.name || "cover.jpg");
    return postFormData<Asset>(`/api/assets/${assetId}/cover`, body);
  },
  enqueueVectorize: (assetId: string) =>
    request<{ asset: Asset; job: Job }>(`/api/assets/${assetId}/vectorize`, { method: "POST" }),
  asset: (assetId: string) => request<Asset>(`/api/assets/${assetId}`),
  retryJob: (id: string) => request<Job>(`/api/jobs/${id}/retry`, { method: "POST" }),
  assets: (opts?: {
    sourceId?: string;
    kind?: string;
    excluded?: boolean;
    pending?: boolean;
    indexed?: boolean;
    q?: string;
    favoriteOnly?: boolean;
    pluginId?: string;
    minDuration?: number;
    maxDuration?: number;
    privateOnly?: boolean;
    playableOnly?: boolean;
    untagged?: boolean;
    collectionId?: string;
    recentlyViewed?: boolean;
    ratingMin?: number;
    aspectBucket?: string;
    minResolution?: number;
    unwatched?: boolean;
    series?: string;
    batchId?: string;
    stackId?: string;
    collapseStacks?: boolean;
    tags?: string[];
    excludeTags?: string[];
    sort?: "recent" | "random" | "duration_desc" | "duration_asc" | "last_viewed" | "rating_desc";
    limit?: number;
    offset?: number;
  }) => {
    const params = new URLSearchParams();
    if (opts?.sourceId) params.set("source_id", opts.sourceId);
    if (opts?.kind) params.set("kind", opts.kind);
    if (opts?.excluded != null) params.set("excluded", String(opts.excluded));
    if (opts?.pending != null) params.set("pending", String(opts.pending));
    if (opts?.indexed != null) params.set("indexed", String(opts.indexed));
    if (opts?.q) params.set("q", opts.q);
    if (opts?.favoriteOnly) params.set("favorite_only", "true");
    if (opts?.pluginId) params.set("plugin_id", opts.pluginId);
    if (opts?.minDuration != null) params.set("min_duration", String(opts.minDuration));
    if (opts?.maxDuration != null) params.set("max_duration", String(opts.maxDuration));
    if (opts?.privateOnly) params.set("private_only", "true");
    if (opts?.playableOnly) params.set("playable_only", "true");
    if (opts?.untagged) params.set("untagged", "true");
    if (opts?.collectionId) params.set("collection_id", opts.collectionId);
    if (opts?.recentlyViewed) params.set("recently_viewed", "true");
    if (opts?.ratingMin != null && opts.ratingMin > 0) params.set("rating_min", String(opts.ratingMin));
    if (opts?.aspectBucket) params.set("aspect_bucket", opts.aspectBucket);
    if (opts?.minResolution != null && opts.minResolution > 0) params.set("min_resolution", String(opts.minResolution));
    if (opts?.unwatched) params.set("unwatched", "true");
    if (opts?.series) params.set("series", opts.series);
    if (opts?.batchId) params.set("batch_id", opts.batchId);
    if (opts?.stackId) params.set("stack_id", opts.stackId);
    if (opts?.collapseStacks) params.set("collapse_stacks", "true");
    for (const tg of opts?.tags || []) params.append("tag", tg);
    for (const etg of opts?.excludeTags || []) params.append("exclude_tag", etg);
    if (opts?.sort) params.set("sort", opts.sort);
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    if (opts?.offset != null) params.set("offset", String(opts.offset));
    const query = params.toString();
    return request<AssetListResponse>(query ? `/api/assets?${query}` : "/api/assets");
  },
  shuffleAssets: (opts?: {
    kind?: string;
    favoriteOnly?: boolean;
    pluginId?: string;
    minDuration?: number;
    maxDuration?: number;
    ratingMin?: number;
    aspectBucket?: string;
    minResolution?: number;
    unwatched?: boolean;
    playableOnly?: boolean;
    series?: string;
    tags?: string[];
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (opts?.kind) params.set("kind", opts.kind);
    if (opts?.favoriteOnly) params.set("favorite_only", "true");
    if (opts?.pluginId) params.set("plugin_id", opts.pluginId);
    if (opts?.minDuration != null) params.set("min_duration", String(opts.minDuration));
    if (opts?.maxDuration != null) params.set("max_duration", String(opts.maxDuration));
    if (opts?.ratingMin != null && opts.ratingMin > 0) params.set("rating_min", String(opts.ratingMin));
    if (opts?.aspectBucket) params.set("aspect_bucket", opts.aspectBucket);
    if (opts?.minResolution != null && opts.minResolution > 0) params.set("min_resolution", String(opts.minResolution));
    if (opts?.unwatched) params.set("unwatched", "true");
    if (opts?.playableOnly) params.set("playable_only", "true");
    if (opts?.series) params.set("series", opts.series);
    for (const tg of opts?.tags || []) params.append("tag", tg);
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    const q = params.toString();
    return request<{ items: Asset[]; limit: number }>(q ? `/api/assets/shuffle?${q}` : "/api/assets/shuffle");
  },
  objectKeys: (sourceId?: string) =>
    request<{ items: string[] }>(sourceId ? `/api/assets/object-keys?source_id=${encodeURIComponent(sourceId)}` : "/api/assets/object-keys"),
  batchAssets: (
    ids: string[],
    action:
      | "tag"
      | "remove_tag"
      | "exclude"
      | "restore"
      | "delete"
      | "vectorize"
      | "favorite"
      | "unfavorite"
      | "private"
      | "unprivate"
      | "add_collection"
      | "remove_collection"
      | "set_series"
      | "set_rating"
      | "bind_people",
    extra?: string | { tag?: string; collection_id?: string; series?: string; rating?: number; person_ids?: string[] },
  ) => {
    const payload =
      typeof extra === "string"
        ? { ids, action, tag: extra }
        : { ids, action, ...(extra ?? {}) };
    return request<{ ok: boolean; items?: Record<string, unknown>[]; added?: number; removed?: number }>(
      "/api/assets/batch",
      { method: "POST", body: JSON.stringify(payload) },
    );
  },
  rebuildPlan: () => request<{ model_mismatch_count: number; rebuildable_count: number; already_ready_count: number }>("/api/rebuild/plan"),
  rebuildQueue: () => request<{ queued_count: number; job_count?: number }>("/api/rebuild/queue", { method: "POST", body: JSON.stringify({ execute: true }) }),
  jobs: (stage?: string) =>
    request<{ items: Job[] }>(stage ? `/api/jobs?stage=${encodeURIComponent(stage)}` : "/api/jobs"),
  job: (id: string) => request<Job>(`/api/jobs/${id}`),
  pauseJob: (id: string) => request<Job>(`/api/jobs/${id}/pause`, { method: "POST" }),
  resumeJob: (id: string) => request<Job>(`/api/jobs/${id}/resume`, { method: "POST" }),
  cancelJob: (id: string) => request<Job>(`/api/jobs/${id}/cancel`, { method: "POST" }),
  deleteJob: (id: string) => request<{ ok: boolean }>(`/api/jobs/${id}`, { method: "DELETE" }),
  search: (
    query: string,
    extra?: Record<string, unknown> & { search_scope?: "all" | "visual" | "plot" },
  ) =>
    request<SearchResponse>("/api/search", { method: "POST", body: JSON.stringify({ query, has_image: false, ...(extra ?? {}) }) }),
  searchImage: async (
    image: File,
    extra?: {
      query?: string;
      top_n?: number;
      score_threshold?: number | null;
      person_ids?: string[];
      person_mode?: "or" | "and";
      exclude_person_ids?: string[];
      kind?: string | null;
      favorite_only?: boolean;
      plugin_id?: string | null;
      min_duration?: number | null;
      max_duration?: number | null;
    },
  ) => {
    const body = new FormData();
    body.append("image", image, image.name || "query.jpg");
    if (extra?.query) body.append("query", extra.query);
    if (extra?.top_n != null) body.append("top_n", String(extra.top_n));
    if (extra?.score_threshold != null) body.append("score_threshold", String(extra.score_threshold));
    if (extra?.kind) body.append("kind", extra.kind);
    if (extra?.person_mode) body.append("person_mode", extra.person_mode);
    if (extra?.favorite_only) body.append("favorite_only", "true");
    if (extra?.plugin_id) body.append("plugin_id", extra.plugin_id);
    if (extra?.min_duration != null) body.append("min_duration", String(extra.min_duration));
    if (extra?.max_duration != null) body.append("max_duration", String(extra.max_duration));
    for (const pid of extra?.person_ids ?? []) {
      body.append("person_ids", pid);
    }
    for (const pid of extra?.exclude_person_ids ?? []) {
      body.append("exclude_person_ids", pid);
    }
    return postFormData<SearchResponse>("/api/search/image", body);
  },
  searchFace: async (image: File, extra?: { face_index?: number | null; top_n?: number; score_threshold?: number | null }) => {
    const body = new FormData();
    body.append("image", image, image.name || "face.jpg");
    if (extra?.face_index != null) body.append("face_index", String(extra.face_index));
    if (extra?.top_n != null) body.append("top_n", String(extra.top_n));
    if (extra?.score_threshold != null) body.append("score_threshold", String(extra.score_threshold));
    return postFormData<FaceSearchResponse>("/api/search/face", body);
  },
  people: (opts?: { includeHidden?: boolean; q?: string; limit?: number; offset?: number }) => {
    const params = new URLSearchParams();
    if (opts?.includeHidden) params.set("include_hidden", "true");
    if (opts?.q) params.set("q", opts.q);
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    if (opts?.offset != null) params.set("offset", String(opts.offset));
    const query = params.toString();
    return request<{ items: PersonSummary[]; total: number; limit: number; offset: number }>(query ? `/api/people?${query}` : "/api/people");
  },
  person: (personId: string) => request<PersonSummary>(`/api/people/${personId}`),
  personAssets: (personId: string, opts?: { limit?: number; offset?: number }) => {
    const params = new URLSearchParams();
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    if (opts?.offset != null) params.set("offset", String(opts.offset));
    const query = params.toString();
    return request<PersonAssetsResponse>(query ? `/api/people/${personId}/assets?${query}` : `/api/people/${personId}/assets`);
  },
  updatePerson: (personId: string, body: { name?: string | null; hidden?: boolean; cover_face_id?: string }) =>
    request<PersonSummary>(`/api/people/${personId}`, { method: "PATCH", body: JSON.stringify(body) }),
  mergePeople: (targetId: string, sourceIds: string[]) =>
    request<{ person: PersonSummary; merged_faces: number }>("/api/people/merge", {
      method: "POST",
      body: JSON.stringify({ target_id: targetId, source_ids: sourceIds }),
    }),
  reassignFace: (faceId: string, body: { target_person_id?: string | null; new_person_name?: string | null }) =>
    request<{ face_id: string; person: PersonSummary }>(`/api/faces/${faceId}/reassign`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  assetFaces: (assetId: string) => request<AssetFacesResponse>(`/api/assets/${assetId}/faces`),
  backfillFaces: (force = false) =>
    request<Record<string, unknown>>("/api/faces/backfill", { method: "POST", body: JSON.stringify({ force }) }),
  reclusterFaces: (threshold?: number) =>
    request<Record<string, unknown>>("/api/faces/recluster", {
      method: "POST",
      body: JSON.stringify(threshold != null ? { threshold } : {}),
    }),
  getSettings: () => request<AppSettings>("/api/settings"),
  putSettings: (body: Record<string, unknown>) =>
    request<AppSettings>("/api/settings", { method: "PUT", body: JSON.stringify(body) }),
  frames: (assetId: string) => request<{ items: FrameRecord[] }>(`/api/assets/${assetId}/frames`),
  associations: (videoId?: string) =>
    request<{ items: Association[] }>(videoId ? `/api/subtitles/associations?video_asset_id=${videoId}` : "/api/subtitles/associations"),
  association: (id: string) => request<Association>(`/api/subtitles/associations/${id}`),
  associateSubtitle: (video_asset_id: string, subtitle_asset_id: string) =>
    request<{ association: Association; job: Job | null }>("/api/subtitles/associations", {
      method: "POST",
      body: JSON.stringify({ video_asset_id, subtitle_asset_id, enqueue: true }),
    }),
  deleteAssociation: (id: string) => request<{ ok: boolean }>(`/api/subtitles/associations/${id}`, { method: "DELETE" }),
  refresh: (sourceId: string, prefix = "") =>
    request<{ job: Job }>(`/api/refresh`, { method: "POST", body: JSON.stringify({ source_id: sourceId, prefix }) }),
  scans: (sourceId?: string) =>
    request<{ items: Record<string, unknown>[] }>(sourceId ? `/api/scans?source_id=${sourceId}` : "/api/scans"),
  excludeAsset: (id: string) => request<{ asset: Asset; job: Job; fully_deleted: boolean }>(`/api/assets/${id}/exclude`, { method: "POST" }),
  restoreAsset: (id: string) => request<{ asset: Asset }>(`/api/assets/${id}/restore`, { method: "POST" }),
  deleteAsset: (id: string) => request<{ id: string; deleted: boolean }>(`/api/assets/${id}`, { method: "DELETE" }),
  emptyRecycleBin: () => request<{ deleted_count: number }>("/api/assets/recycle-bin/empty", { method: "POST" }),
  catalog: (query: string) =>
    request<{ kind: string; note: string; items: Asset[] }>("/api/catalog", { method: "POST", body: JSON.stringify({ query }) }),
  setPolicy: (sourceId: string, prefix: string, vectorize: boolean) =>
    request<{ ok: boolean }>("/api/policies", { method: "POST", body: JSON.stringify({ source_id: sourceId, prefix, vectorize }) }),
  policies: (sourceId: string) => request<{ items: { prefix: string; vectorize: number | boolean }[] }>(`/api/policies?source_id=${sourceId}`),
  authStatus: () => request<AuthPublicStatus>("/api/auth/status"),
  authMe: () => request<{ identity: { id: string; username: string; roles: string[] } | null; auth: AuthPublicStatus }>("/api/auth/me"),
  login: (username: string, password: string) =>
    request<{ token: string; token_type: string; expires_in: number; username: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  enableAuth: (body: Record<string, unknown>) =>
    request<{ ok: boolean; auth: AuthPublicStatus; token?: string; expires_in?: number; username?: string }>("/api/auth/enable", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  disableAuth: () => request<{ ok: boolean; auth: AuthPublicStatus }>("/api/auth/disable", { method: "POST" }),
  updateSigningKey: (body: Record<string, unknown>) =>
    request<{ ok: boolean; auth: AuthPublicStatus }>("/api/auth/signing-key", { method: "POST", body: JSON.stringify(body) }),
  setupAuth: (body: Record<string, unknown>) =>
    request<{ ok: boolean; auth: AuthPublicStatus }>("/api/auth/setup", { method: "POST", body: JSON.stringify(body) }),
  apiTokens: () =>
    request<{ items: { id: string; name: string; token_prefix: string; created_at: string; last_used_at?: string | null; revoked_at: string | null }[] }>(
      "/api/settings/api-tokens",
    ),
  createApiToken: (name?: string) =>
    request<{
      id: string;
      name: string;
      token_prefix: string;
      created_at: string;
      token: string;
      message: string;
    }>("/api/settings/api-tokens", { method: "POST", body: JSON.stringify({ name: name || "plugin" }) }),
  revokeApiToken: (id: string) => request<{ ok: boolean }>(`/api/settings/api-tokens/${id}`, { method: "DELETE" }),
  bookmarks: (assetId: string) => request<{ items: AssetBookmark[] }>(`/api/assets/${assetId}/bookmarks`),
  addBookmark: (
    assetId: string,
    body: { start_seconds: number; end_seconds?: number | null; label?: string; title?: string; tags?: string[] },
  ) => request<AssetBookmark>(`/api/assets/${assetId}/bookmarks`, { method: "POST", body: JSON.stringify(body) }),
  patchBookmark: (
    bookmarkId: string,
    body: { start_seconds?: number; end_seconds?: number | null; label?: string; title?: string; tags?: string[] },
  ) => request<AssetBookmark>(`/api/bookmarks/${bookmarkId}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteBookmark: (bookmarkId: string) => request<{ ok: boolean }>(`/api/bookmarks/${bookmarkId}`, { method: "DELETE" }),
  clips: (opts?: { personId?: string; tag?: string; series?: string; ratingMin?: number; shuffle?: boolean; limit?: number; offset?: number }) => {
    const params = new URLSearchParams();
    if (opts?.personId) params.set("person_id", opts.personId);
    if (opts?.tag) params.set("tag", opts.tag);
    if (opts?.series) params.set("series", opts.series);
    if (opts?.ratingMin != null && opts.ratingMin > 0) params.set("rating_min", String(opts.ratingMin));
    if (opts?.shuffle) params.set("shuffle", "true");
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    if (opts?.offset != null) params.set("offset", String(opts.offset));
    const q = params.toString();
    return request<{ items: ClipItem[]; total: number; limit: number; offset: number }>(q ? `/api/clips?${q}` : "/api/clips");
  },
  privacyStatus: () => request<PrivacyStatus>("/api/privacy/status"),
  setPrivacyPin: (pin: string, currentPin?: string) =>
    request<{ ok: boolean; pin_configured: boolean; unlocked: boolean; unlock_token?: string }>("/api/privacy/pin", {
      method: "POST",
      body: JSON.stringify({ pin, current_pin: currentPin ?? null }),
    }),
  unlockPrivacy: (pin: string) =>
    request<{ ok: boolean; unlocked: boolean; unlock_token?: string }>("/api/privacy/unlock", {
      method: "POST",
      body: JSON.stringify({ pin }),
    }),
  lockPrivacy: () => request<{ ok: boolean; unlocked: boolean }>("/api/privacy/lock", { method: "POST" }),
  pluginIds: () => request<{ items: string[] }>("/api/plugins/ids"),
  lowPower: () => request<{ enabled: boolean }>("/api/jobs/low-power"),
  setLowPower: (enabled: boolean) =>
    request<{ enabled: boolean }>("/api/jobs/low-power", { method: "PUT", body: JSON.stringify({ enabled }) }),
  duplicates: (threshold = 0.95) =>
    request<{ groups: DuplicateGroup[]; total_groups: number; threshold: number }>(`/api/duplicates?threshold=${threshold}`),
  mergeDuplicates: (primaryId: string, duplicateIds: string[]) =>
    request<{ ok: boolean; primary_id: string; merged_ids: string[] }>("/api/duplicates/merge", {
      method: "POST",
      body: JSON.stringify({ primary_id: primaryId, duplicate_ids: duplicateIds }),
    }),
  stackDuplicates: (primaryId: string, memberIds: string[]) =>
    request<{ ok: boolean; stack_id: string; primary_id: string; member_ids: string[] }>("/api/duplicates/stack", {
      method: "POST",
      body: JSON.stringify({ primary_id: primaryId, member_ids: memberIds }),
    }),
  unstackDuplicate: (assetId: string) =>
    request<{ ok: boolean; asset_id: string }>("/api/duplicates/unstack", {
      method: "POST",
      body: JSON.stringify({ asset_id: assetId }),
    }),
  ignoreDuplicate: (assetA: string, assetB: string) =>
    request<{ ok: boolean }>("/api/duplicates/ignore", {
      method: "POST",
      body: JSON.stringify({ asset_a: assetA, asset_b: assetB }),
    }),
  watchFolders: () => request<{ items: WatchedFolderItem[] }>("/api/watch-folders"),
  createWatchFolder: (body: {
    name?: string;
    path: string;
    recursive?: boolean;
    interval_seconds?: number;
    default_tags?: string[];
    default_series?: string | null;
    default_collection_id?: string | null;
    default_private?: boolean;
    scan_now?: boolean;
  }) => request<WatchedFolderItem>("/api/watch-folders", { method: "POST", body: JSON.stringify(body) }),
  patchWatchFolder: (id: string, body: Record<string, unknown>) =>
    request<WatchedFolderItem>(`/api/watch-folders/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteWatchFolder: (id: string, purgeAssets = false) =>
    request<{ ok: boolean }>(`/api/watch-folders/${id}?purge_assets=${purgeAssets}`, { method: "DELETE" }),
  scanWatchFolder: (id: string) =>
    request<{ status: string; added: number; removed: number; updated: number; total_scanned: number; message?: string }>(
      `/api/watch-folders/${id}/scan`,
      { method: "POST" },
    ),
  smartCollections: () => request<{ items: SmartCollectionItem[] }>("/api/smart-collections"),
  createSmartCollection: (body: { name: string; icon?: string; filter: Record<string, unknown>; sort_by?: string }) =>
    request<SmartCollectionItem>("/api/smart-collections", { method: "POST", body: JSON.stringify(body) }),
  patchSmartCollection: (id: string, body: Record<string, unknown>) =>
    request<SmartCollectionItem>(`/api/smart-collections/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSmartCollection: (id: string) =>
    request<{ deleted: boolean }>(`/api/smart-collections/${id}`, { method: "DELETE" }),
  smartCollectionAssets: (id: string, opts?: { limit?: number; offset?: number }) => {
    const p = new URLSearchParams();
    if (opts?.limit != null) p.set("limit", String(opts.limit));
    if (opts?.offset != null) p.set("offset", String(opts.offset));
    const q = p.toString();
    return request<AssetListResponse>(q ? `/api/smart-collections/${id}/assets?${q}` : `/api/smart-collections/${id}/assets`);
  },
  patchCollection: (id: string, body: { name?: string; description?: string }) =>
    request<{ id: string; name: string; description: string; item_count: number }>(`/api/collections/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  tagsSummary: () => request<{ items: TagSummaryItem[] }>("/api/tags/summary"),
  renameTag: (oldName: string, newName: string) =>
    request<{ ok: boolean; affected: number }>("/api/tags/rename", {
      method: "POST",
      body: JSON.stringify({ old_name: oldName, new_name: newName }),
    }),
  mergeTags: (sourceTags: string[], targetTag: string) =>
    request<{ ok: boolean; merged_count: number }>("/api/tags/merge", {
      method: "POST",
      body: JSON.stringify({ source_tags: sourceTags, target_tag: targetTag }),
    }),
  patchTagDef: (tag: string, body: { canonical_name?: string | null; parent_tag?: string | null; color?: string | null }) =>
    request<Record<string, unknown>>(`/api/tags/${encodeURIComponent(tag)}`, { method: "PATCH", body: JSON.stringify(body) }),
  cleanupOrphanTags: () => request<{ ok: boolean; removed: number }>("/api/tags/cleanup", { method: "POST" }),
  archiveHealth: () => request<ArchiveHealthSummary>("/api/health/archive"),
  verifySources: (pluginIds?: string[]) =>
    request<VerifySourcesResult>("/api/health/verify-sources", {
      method: "POST",
      body: JSON.stringify(pluginIds && pluginIds.length > 0 ? { plugin_ids: pluginIds } : {}),
    }),
  exportMetadataSnapshot: () => request<Record<string, unknown>>("/api/export/metadata.json"),
  retryFailedJobs: () => request<{ ok: boolean; retried: number }>("/api/jobs/retry-failed", { method: "POST" }),
  resolvePlay: (assetId: string, startSeconds = 0) =>
    request<{ mode: string; play_url: string | null; external_url: string | null; ttl?: number | null; error?: string }>(
      `/api/assets/${assetId}/resolve-play`,
      { method: "POST", body: JSON.stringify({ start_seconds: startSeconds }) },
    ),
  popularTags: (q?: string, limit = 50) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    params.set("limit", String(limit));
    return request<{ items: { tag: string; count: number }[] }>(`/api/tags?${params.toString()}`);
  },
  relatedAssets: (assetId: string, limit = 8) =>
    request<{ items: Asset[] }>(`/api/assets/${assetId}/related?limit=${limit}`),
  updateProgress: (assetId: string, positionSeconds: number) =>
    request<{ ok: boolean; asset_id: string; last_position_seconds: number; last_viewed_at: string }>(
      `/api/assets/${assetId}/progress`,
      { method: "PUT", body: JSON.stringify({ position_seconds: positionSeconds }) },
    ),
  collections: () =>
    request<{ items: { id: string; name: string; description: string; item_count: number; created_at: string; updated_at: string }[] }>(
      "/api/collections",
    ),
  createCollection: (name: string, description = "") =>
    request<{ id: string; name: string; description: string; item_count: number; created_at: string; updated_at: string }>(
      "/api/collections",
      { method: "POST", body: JSON.stringify({ name, description }) },
    ),
  deleteCollection: (collectionId: string) =>
    request<{ deleted: boolean }>(`/api/collections/${collectionId}`, { method: "DELETE" }),
  addToCollection: (collectionId: string, assetIds: string[]) =>
    request<{ ok: boolean; added: number }>(`/api/collections/${collectionId}/items`, {
      method: "POST",
      body: JSON.stringify({ asset_ids: assetIds }),
    }),
  removeFromCollection: (collectionId: string, assetId: string) =>
    request<{ removed: boolean }>(`/api/collections/${collectionId}/items/${assetId}`, { method: "DELETE" }),
  assetCollections: (assetId: string) =>
    request<{ collection_ids: string[] }>(`/api/assets/${assetId}/collections`),
  // Plugin Host & Marketplace
  pluginRegistries: () => request<{ items: import("./types").PluginRegistry[] }>("/api/plugins/registries"),
  addPluginRegistry: (url: string, name?: string) =>
    request<import("./types").PluginRegistry>("/api/plugins/registries", {
      method: "POST",
      body: JSON.stringify({ url, name: name || null }),
    }),
  removePluginRegistry: (id: string) =>
    request<{ deleted: boolean }>(`/api/plugins/registries/${id}`, { method: "DELETE" }),
  pluginMarketplace: () =>
    request<{
      items: import("./types").MarketplacePlugin[];
      registries: import("./types").PluginRegistry[];
      errors: { registry_id: string; url: string; error: string }[];
    }>("/api/plugins/marketplace"),
  installedPlugins: () => request<{ items: import("./types").InstalledPlugin[] }>("/api/plugins/installed"),
  pluginNavPages: () => request<{ items: import("./types").PluginNavPage[] }>("/api/plugins/nav"),
  getInstalledPlugin: (pluginId: string) =>
    request<import("./types").InstalledPlugin>(`/api/plugins/installed/${pluginId}`),
  installPluginZip: async (file: File) => {
    const body = new FormData();
    body.append("file", file, file.name || "plugin.zip");
    return postFormData<import("./types").InstalledPlugin>("/api/plugins/install/zip", body);
  },
  installPluginUrl: (downloadUrl: string, sha256?: string) =>
    request<import("./types").InstalledPlugin>("/api/plugins/install/url", {
      method: "POST",
      body: JSON.stringify({ download_url: downloadUrl, sha256: sha256 || null }),
    }),
  patchPlugin: (pluginId: string, body: { enabled?: boolean; config?: Record<string, unknown> }) =>
    request<import("./types").InstalledPlugin>(`/api/plugins/installed/${pluginId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  uninstallPlugin: (pluginId: string, excludeAssets = false) =>
    request<{ deleted: boolean; plugin_id: string; excluded_assets: number }>(
      `/api/plugins/installed/${pluginId}?exclude_assets=${excludeAssets ? "true" : "false"}`,
      { method: "DELETE" },
    ),
  runPluginAction: (pluginId: string, actionId: string, payload?: Record<string, unknown>, asyncRun = false) =>
    request<Record<string, unknown>>(`/api/plugins/installed/${pluginId}/actions/${actionId}`, {
      method: "POST",
      body: JSON.stringify({ payload: payload ?? {}, async_run: asyncRun }),
    }),
  pluginRuns: (pluginId: string, limit = 20) =>
    request<{ items: import("./types").PluginRun[] }>(`/api/plugins/installed/${pluginId}/runs?limit=${limit}`),
  pluginRun: (runId: string) => request<import("./types").PluginRun>(`/api/plugins/runs/${runId}`),
  startPluginDaemon: (pluginId: string) =>
    request<{ running: boolean; pid: number | null; logs: string[] }>(
      `/api/plugins/installed/${pluginId}/daemon/start`,
      { method: "POST" },
    ),
  stopPluginDaemon: (pluginId: string) =>
    request<{ running: boolean; pid: number | null; logs: string[] }>(
      `/api/plugins/installed/${pluginId}/daemon/stop`,
      { method: "POST" },
    ),
  galaxy: (opts?: { limit?: number; kind?: string }) => {
    const qs = new URLSearchParams();
    if (opts?.limit) qs.set("limit", String(opts.limit));
    if (opts?.kind) qs.set("kind", opts.kind);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<GalaxyResponse>(`/api/galaxy${suffix}`);
  },
  setupStatus: () => request<SetupStatus>("/api/setup/status"),
  setupDownloadLocalOnnx: (body: { mirror?: string; face_enabled?: boolean; confirm_model_switch?: boolean }) =>
    request<SetupStatus>("/api/setup/download-local-onnx", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  setupConnectRemote: (body: { url: string; preset?: string; face_enabled?: boolean; confirm_model_switch?: boolean }) =>
    request<SetupStatus>("/api/setup/connect-remote", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  setupConnectCloud: (body: {
    provider: CloudProviderId;
    api_key: string;
    model?: string;
    endpoint?: string;
    dim?: number;
    face_enabled?: boolean;
    confirm_model_switch?: boolean;
  }) =>
    request<SetupStatus>("/api/setup/connect-cloud", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export type CloudProviderId =
  | "gemini"
  | "voyage"
  | "openrouter"
  | "jina"
  | "openai_compat"
  | "dashscope"
  | "volcengine";

export type SetupStatus = {
  desktop_mode: boolean;
  setup_required: boolean;
  configured: boolean;
  encoder_ready: boolean;
  encoder_message: string;
  active_mode: "local_onnx" | "cloud_api" | "remote_http" | "unconfigured";
  active_model_key: string;
  active_model_label: string;
  remote_url: string;
  cloud_provider: CloudProviderId;
  cloud_model: string;
  cloud_endpoint: string;
  cloud_dim: number;
  cloud_api_key_configured: boolean;
  local_onnx_ready: boolean;
  local_onnx_dir: string;
  face_enabled: boolean;
  face_model_name: string;
  indexed_count: number;
  model_locked: boolean;
  download: {
    status: "idle" | "downloading" | "done" | "error";
    file: string;
    file_index: number;
    file_total: number;
    bytes_done: number;
    bytes_total: number;
    percent: number;
    speed_bps: number;
    mirror: string;
    error: string;
  };
};



