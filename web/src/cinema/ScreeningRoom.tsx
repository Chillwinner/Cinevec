import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowUpRight,
  BookmarkSimple,
  Camera,
  CaretLeft,
  CaretRight,
  CornersOut,
  FilmStrip,
  FolderSimplePlus,
  ImageSquare,
  Lock,
  LockOpen,
  MagnifyingGlass,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  PencilSimple,
  PictureInPicture,
  Play,
  Plus,
  Repeat,
  SidebarSimple,
  Sparkle,
  Star,
  Subtitles,
  Tag,
  Trash,
  Users,
  X,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../api";
import { usePrivacy } from "../PrivacyContext";
import { Portal } from "../components/ui";
import { useI18n } from "../i18n";
import { EASE } from "../motion";
import { formatDuration } from "../utils/formatDuration";
import type { Asset, AssetBookmark, AssetFacesResponse, Association, FrameRecord, MediaCollection, PopularTag } from "../types";

export type ScreeningTarget = {
  assetId: string;
  kind: string;
  title: string;
  coverLocator?: string | null;
  videoCoverLocator?: string | null;
  description?: string | null;
  sourceUrl?: string | null;
  storeOriginal?: boolean;
  startSeconds?: number | null;
  sourceMissing?: boolean;
  score?: number | null;
  hitSource?: string | null;
  subtitleExcerpt?: string | null;
  plotExcerpt?: string | null;
  plotScore?: number | null;
  visualScore?: number | null;
  series?: string | null;
  attributes?: Record<string, unknown> | null;
  objectKey?: string | null;
  collection?: string | null;
  dim?: number | null;
  modelId?: string | null;
  tags?: string[] | null;
  isFavorite?: boolean;
  isPrivate?: boolean;
  excluded?: boolean;
  vectorize?: boolean;
  indexState?: string;
  durationSeconds?: number | null;
  lastPositionSeconds?: number | null;
  previews?: {
    frame_index: number;
    time_seconds: number | null;
    locator: string;
    score?: number | null;
    near_subtitle?: boolean | string | null;
  }[];
};

const hitMethodMap: Record<string, [string, string]> = {
  visual: ["Visual Vector", "画面命中"],
  plot: ["Plot Match", "剧情命中"],
  subtitle: ["Subtitle Semantic", "字幕语义"],
  face: ["Face Match", "人脸匹配"],
  mixed: ["Visual + Plot", "画面 + 剧情"],
  visual_only: ["Visual Only", "仅画面"],
  subtitle_only: ["Subtitle Only", "仅字幕"],
  visual_and_subtitle: ["Visual + Subtitle", "画面 + 字幕"],
};

const INSPECTOR_STORAGE_KEY = "cinevec_screening_inspector";
const VOL_STORAGE_KEY = "cinevec_video_volume";
const MUTED_STORAGE_KEY = "cinevec_video_muted";
const RATE_STORAGE_KEY = "cinevec_video_rate";
const RATES = [0.75, 1, 1.25, 1.5, 2];

function fmtTime(sec: number | null | undefined) {
  if (sec == null || Number.isNaN(sec)) return null;
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  const tenths = Math.floor((sec % 1) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

function assetToQuickTarget(a: Asset): ScreeningTarget {
  const cover = a.cover_locator || `/api/previews/${a.id}/frames/0`;
  return {
    assetId: a.id,
    kind: a.kind,
    title: a.display_name || a.object_key.split("/").pop() || a.object_key,
    coverLocator: cover,
    videoCoverLocator: a.video_cover_locator || a.cover_locator || cover,
    description: a.description ?? "",
    sourceUrl: a.source_url ?? null,
    storeOriginal: a.store_original ?? (a.origin ? a.origin === "hosted" : undefined),
    sourceMissing: a.source_deleted === true,
    objectKey: a.object_key,
    tags: a.tags ?? [],
    isFavorite: a.is_favorite,
    isPrivate: a.is_private,
    excluded: a.excluded,
    durationSeconds: a.duration_seconds ?? null,
    lastPositionSeconds: a.last_position_seconds ?? null,
    series: a.series ?? null,
    attributes: a.attributes ?? null,
  };
}

export default function ScreeningRoom({
  target: initialTarget,
  items,
  activeIndex,
  onSelectIndex,
  onClose,
  onSearchSimilar,
  onAssetChanged,
}: {
  target: ScreeningTarget;
  items?: ScreeningTarget[];
  activeIndex?: number;
  onSelectIndex?: (index: number) => void;
  onClose: () => void;
  onSearchSimilar?: (file: File) => void;
  onAssetChanged?: () => void;
}) {
  const { t } = useI18n();
  const { vaultUnlocked, incognito } = usePrivacy();
  const [overrideTarget, setOverrideTarget] = useState<ScreeningTarget | null>(null);
  const target = overrideTarget ?? initialTarget;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastProgressSentRef = useRef<number>(0);

  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(INSPECTOR_STORAGE_KEY);
      return saved === null ? false : saved === "1";
    } catch {
      return false;
    }
  });
  const [theaterMode, setTheaterMode] = useState(false);

  const [mediaError, setMediaError] = useState(false);
  const [hdReady, setHdReady] = useState(false);
  const [activeCover, setActiveCover] = useState<string | null>(target.coverLocator ?? null);
  const [videoCover, setVideoCover] = useState<string | null>(target.videoCoverLocator ?? target.coverLocator ?? null);
  const [description, setDescription] = useState<string>(target.description ?? "");
  const [descBusy, setDescBusy] = useState(false);
  const [descNotice, setDescNotice] = useState<string | null>(null);
  const [seriesDraft, setSeriesDraft] = useState<string>(target.series ?? "");
  const [seriesEditing, setSeriesEditing] = useState(false);
  const [seriesBusy, setSeriesBusy] = useState(false);
  const [attrsMap, setAttrsMap] = useState<Record<string, string>>({});
  const [attrAddOpen, setAttrAddOpen] = useState(false);
  const [attrKeyInput, setAttrKeyInput] = useState("");
  const [attrValInput, setAttrValInput] = useState("");
  const [attrsBusy, setAttrsBusy] = useState(false);
  const [metaNotice, setMetaNotice] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [activeTime, setActiveTime] = useState<number | null>(target.startSeconds ?? null);
  const [frames, setFrames] = useState<FrameRecord[]>([]);
  const [associations, setAssociations] = useState<Association[]>([]);
  const [assetPeople, setAssetPeople] = useState<AssetFacesResponse["people"]>([]);
  const [tags, setTags] = useState<string[]>(target.tags ?? []);
  const [popularTags, setPopularTags] = useState<PopularTag[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [similarBusy, setSimilarBusy] = useState(false);
  const [frameBusy, setFrameBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState<boolean>(Boolean(target.isFavorite));
  const [isPrivate, setIsPrivate] = useState<boolean>(Boolean(target.isPrivate));
  const [isExcluded, setIsExcluded] = useState<boolean>(Boolean(target.excluded));
  const [actionBusy, setActionBusy] = useState(false);
  const [bookmarks, setBookmarks] = useState<AssetBookmark[]>([]);
  const [bmLabel, setBmLabel] = useState("");
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [resolvedPlayUrl, setResolvedPlayUrl] = useState<string | null>(null);
  const [resolveBusy, setResolveBusy] = useState(false);

  // Video playback rate & resume prompt
  const [playbackRate, setPlaybackRate] = useState<number>(() => {
    try {
      const r = Number(window.localStorage.getItem(RATE_STORAGE_KEY));
      return RATES.includes(r) ? r : 1;
    } catch {
      return 1;
    }
  });
  const [resumePromptSec, setResumePromptSec] = useState<number | null>(null);

  // Image viewer transform state (pure GPU transform)
  const [imgScale, setImgScale] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const [imgOffset, setImgOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  // Related assets & Collections (loaded lazily when inspector is open)
  const [related, setRelated] = useState<Asset[]>([]);
  const [collections, setCollections] = useState<MediaCollection[]>([]);
  const [assetColIds, setAssetColIds] = useState<string[]>([]);
  const [newColName, setNewColName] = useState("");

  const hasQueue = Boolean(items && items.length > 1 && activeIndex != null && onSelectIndex && !overrideTarget);
  const canPrev = hasQueue && (activeIndex as number) > 0;
  const canNext = hasQueue && (activeIndex as number) < (items as ScreeningTarget[]).length - 1;

  const mediaUrl = resolvedPlayUrl || authorizedMediaUrl(`/api/assets/${target.assetId}/media`);
  const coverUrl = activeCover ? authorizedMediaUrl(activeCover) : null;
  const videoCoverUrl = videoCover ? authorizedMediaUrl(videoCover) : null;

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  }

  function toggleInspector() {
    setInspectorOpen((cur) => {
      const next = !cur;
      try {
        window.localStorage.setItem(INSPECTOR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  // Sync overrideTarget when parent switches initialTarget
  useEffect(() => {
    setOverrideTarget(null);
  }, [initialTarget.assetId]);

  // Preload adjacent 1 cover image for instant Prev/Next
  useEffect(() => {
    if (!hasQueue || !items || activeIndex == null) return;
    const neighbors = [items[activeIndex - 1], items[activeIndex + 1]].filter(Boolean);
    for (const nb of neighbors) {
      const loc = nb.coverLocator || nb.videoCoverLocator;
      if (loc) {
        const img = new Image();
        img.src = authorizedMediaUrl(loc);
      }
    }
  }, [hasQueue, items, activeIndex]);

  useEffect(() => {
    setMediaError(false);
    setHdReady(false);
    setActiveCover(target.coverLocator ?? null);
    setVideoCover(target.videoCoverLocator ?? target.coverLocator ?? null);
    setDescription(target.description ?? "");
    setDescNotice(null);
    setSeriesDraft(target.series ?? "");
    setSeriesEditing(false);
    const normalizedAttrs: Record<string, string> = {};
    if (target.attributes && typeof target.attributes === "object") {
      for (const [k, v] of Object.entries(target.attributes)) {
        if (k && v != null && String(v).trim() !== "") {
          normalizedAttrs[k] = String(v);
        }
      }
    }
    setAttrsMap(normalizedAttrs);
    setAttrAddOpen(false);
    setAttrKeyInput("");
    setAttrValInput("");
    setMetaNotice(null);
    setActiveTime(target.startSeconds ?? null);
    setTags(target.tags ?? []);
    setFrames([]);
    setAssociations([]);
    setAssetPeople([]);
    setBookmarks([]);
    setRelated([]);
    setLoopA(null);
    setLoopB(null);
    setResolvedPlayUrl(null);
    setIsFavorite(Boolean(target.isFavorite));
    setIsPrivate(Boolean(target.isPrivate));
    setIsExcluded(Boolean(target.excluded));
    setImgScale(1);
    setImgRotate(0);
    setImgOffset({ x: 0, y: 0 });
    lastProgressSentRef.current = 0;

    // Show non-intrusive resume toast if opened without search startSeconds
    if (
      target.kind === "video" &&
      (target.startSeconds == null || target.startSeconds <= 0) &&
      target.lastPositionSeconds != null &&
      target.lastPositionSeconds > 5 &&
      (target.durationSeconds == null || target.lastPositionSeconds < target.durationSeconds - 5)
    ) {
      setResumePromptSec(target.lastPositionSeconds);
      const timer = window.setTimeout(() => setResumePromptSec(null), 5500);
      return () => window.clearTimeout(timer);
    } else {
      setResumePromptSec(null);
    }
  }, [target.assetId, target.kind, target.startSeconds, target.lastPositionSeconds, target.durationSeconds]);

  useEffect(() => {
    let cancelled = false;
    void api
      .frames(target.assetId)
      .then((res) => {
        if (!cancelled) setFrames(res.items || []);
      })
      .catch(() => undefined);

    void api
      .assetFaces(target.assetId)
      .then((res) => {
        if (!cancelled) setAssetPeople(res.people || []);
      })
      .catch(() => undefined);

    void api
      .bookmarks(target.assetId)
      .then((res) => {
        if (!cancelled) setBookmarks(res.items || []);
      })
      .catch(() => undefined);

    if (target.kind === "video") {
      void api
        .associations(target.assetId)
        .then((res) => {
          if (!cancelled) setAssociations(res.items || []);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [target.assetId, target.kind]);

  // Lazy load popular tags, collections & related assets ONLY when inspector is open
  useEffect(() => {
    if (!inspectorOpen) return;
    let cancelled = false;
    void api
      .popularTags(undefined, 30)
      .then((res) => {
        if (!cancelled) setPopularTags(res.items || []);
      })
      .catch(() => undefined);
    void api
      .relatedAssets(target.assetId, 6)
      .then((res) => {
        if (!cancelled) setRelated(res.items || []);
      })
      .catch(() => undefined);
    void api
      .collections()
      .then((res) => {
        if (!cancelled) setCollections(res.items || []);
      })
      .catch(() => undefined);
    void api
      .assetCollections(target.assetId)
      .then((res) => {
        if (!cancelled) setAssetColIds(res.collection_ids || []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [inspectorOpen, target.assetId]);

  function reportProgress(pos: number) {
    if (incognito || isPrivate || target.kind !== "video") return;
    if (!Number.isFinite(pos) || pos < 2) return;
    void api.updateProgress(target.assetId, pos).catch(() => undefined);
  }

  // Report final playback progress on close / switch
  useEffect(() => {
    return () => {
      const el = videoRef.current;
      if (el && el.currentTime > 2) {
        reportProgress(el.currentTime);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.assetId]);

  function stepRate(delta: number) {
    setPlaybackRate((cur) => {
      const idx = RATES.indexOf(cur);
      const nextIdx = Math.max(0, Math.min(RATES.length - 1, (idx < 0 ? 1 : idx) + delta));
      const next = RATES[nextIdx];
      if (videoRef.current) videoRef.current.playbackRate = next;
      try {
        window.localStorage.setItem(RATE_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      showToast(`${next}x`);
      return next;
    });
  }

  function toggleFullscreen() {
    const node = stageRef.current;
    if (!node) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void node.requestFullscreen().catch(() => undefined);
    }
  }

  async function togglePiP() {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tagName = (event.target as HTMLElement | null)?.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
        if (event.key === "Escape") onClose();
        return;
      }
      if (event.key === "Escape") {
        if (theaterMode) {
          setTheaterMode(false);
          return;
        }
        onClose();
        return;
      }
      if (event.key === "d" || event.key === "D" || event.key === "\\") {
        event.preventDefault();
        toggleInspector();
        return;
      }
      if (event.key === "t" || event.key === "T") {
        event.preventDefault();
        setTheaterMode((v) => !v);
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (event.key === "s" || event.key === "S") {
        event.preventDefault();
        void handleToggleFavorite();
        return;
      }
      if (event.key === "[" && canPrev && onSelectIndex && activeIndex != null) {
        event.preventDefault();
        onSelectIndex(activeIndex - 1);
        return;
      }
      if (event.key === "]" && canNext && onSelectIndex && activeIndex != null) {
        event.preventDefault();
        onSelectIndex(activeIndex + 1);
        return;
      }

      // Image-specific shortcuts
      if (target.kind === "image") {
        if (event.key === "ArrowLeft" && canPrev && onSelectIndex && activeIndex != null) {
          event.preventDefault();
          onSelectIndex(activeIndex - 1);
          return;
        }
        if (event.key === "ArrowRight" && canNext && onSelectIndex && activeIndex != null) {
          event.preventDefault();
          onSelectIndex(activeIndex + 1);
          return;
        }
        if (event.key === "r" || event.key === "R") {
          event.preventDefault();
          setImgRotate((deg) => (deg + 90) % 360);
          return;
        }
        if (event.key === "0") {
          event.preventDefault();
          setImgScale(1);
          setImgRotate(0);
          setImgOffset({ x: 0, y: 0 });
          return;
        }
        return;
      }

      // Video-specific shortcuts
      const el = videoRef.current;
      if (!el || target.kind !== "video") return;
      if (event.key === "j" || event.key === "J" || event.key === "ArrowLeft") {
        event.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 5);
        setActiveTime(el.currentTime);
      } else if (event.key === "l" || event.key === "L" || event.key === "ArrowRight") {
        event.preventDefault();
        el.currentTime = Math.min(el.duration || el.currentTime + 5, el.currentTime + 5);
        setActiveTime(el.currentTime);
      } else if (event.key === "k" || event.key === "K" || event.key === " ") {
        event.preventDefault();
        if (el.paused) void el.play().catch(() => undefined);
        else el.pause();
      } else if (event.key === "i" || event.key === "I") {
        setLoopA(el.currentTime);
      } else if (event.key === "o" || event.key === "O") {
        setLoopB(el.currentTime);
      } else if (event.key === "m" || event.key === "M") {
        void handleQuickBookmark(el.currentTime);
      } else if (event.key === "," && el.paused) {
        event.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 1 / 30);
        setActiveTime(el.currentTime);
      } else if (event.key === "." && el.paused) {
        event.preventDefault();
        el.currentTime = Math.min(el.duration || el.currentTime + 1 / 30, el.currentTime + 1 / 30);
        setActiveTime(el.currentTime);
      } else if (event.key === "<") {
        event.preventDefault();
        stepRate(-1);
      } else if (event.key === ">") {
        event.preventDefault();
        stepRate(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, target.assetId, target.kind, loopA, loopB, theaterMode, canPrev, canNext, activeIndex, onSelectIndex, isFavorite]);

  async function captureCurrentVideoFrame(): Promise<File | null> {
    const el = videoRef.current;
    if (el && el.videoWidth > 0 && el.videoHeight > 0) {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = el.videoWidth;
        canvas.height = el.videoHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png", 0.92));
          if (blob) {
            return new File([blob], `${target.title}-frame.png`, { type: "image/png" });
          }
        }
      } catch {
        // CORS tainted canvas fallback below
      }
    }
    // Fallback to nearest keyframe or cover
    const cur = el?.currentTime ?? activeTime ?? 0;
    const nearest = timelineItems.length
      ? timelineItems.reduce((best, item) =>
          Math.abs(item.timeSeconds - cur) < Math.abs(best.timeSeconds - cur) ? item : best,
        )
      : null;
    const fallbackUrl = nearest
      ? authorizedMediaUrl(nearest.locator)
      : coverUrl || authorizedMediaUrl(`/api/previews/${target.assetId}/frames/0`);
    const res = await fetch(fallbackUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new File([blob], `${target.title}-frame.jpg`, { type: blob.type || "image/jpeg" });
  }

  async function handleSaveFramePng() {
    if (frameBusy) return;
    setFrameBusy(true);
    try {
      const file = await captureCurrentVideoFrame();
      if (!file) return;
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      URL.revokeObjectURL(url);
      showToast(t("Frame saved", "已保存当前帧截图"));
    } finally {
      setFrameBusy(false);
    }
  }

  async function handleSetFrameAsCover() {
    if (frameBusy || coverBusy) return;
    setFrameBusy(true);
    try {
      const file = await captureCurrentVideoFrame();
      if (!file) return;
      const updated = await api.uploadCover(target.assetId, file);
      setVideoCover(updated.video_cover_locator || updated.cover_locator || `/api/assets/${target.assetId}/cover?v=${Date.now()}`);
      onAssetChanged?.();
      showToast(t("Cover updated from current frame", "已将当前帧设为封面"));
    } finally {
      setFrameBusy(false);
    }
  }

  async function handleToggleFavorite() {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const next = !isFavorite;
      await api.updateAsset(target.assetId, { is_favorite: next });
      setIsFavorite(next);
      onAssetChanged?.();
      showToast(next ? t("Starred", "已加入收藏") : t("Removed from starred", "已取消收藏"));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleTogglePrivate() {
    if (actionBusy || !vaultUnlocked) return;
    setActionBusy(true);
    try {
      const next = !isPrivate;
      await api.updateAsset(target.assetId, { is_private: next });
      setIsPrivate(next);
      onAssetChanged?.();
    } finally {
      setActionBusy(false);
    }
  }

  async function handleExcludeOrRestore() {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      if (isExcluded) {
        await api.restoreAsset(target.assetId);
        setIsExcluded(false);
      } else {
        await api.excludeAsset(target.assetId);
        setIsExcluded(true);
      }
      onAssetChanged?.();
    } finally {
      setActionBusy(false);
    }
  }

  async function handleQuickBookmark(startSec?: number) {
    const tSec = startSec ?? videoRef.current?.currentTime ?? activeTime ?? 0;
    try {
      const created = await api.addBookmark(target.assetId, {
        start_seconds: tSec,
        end_seconds: loopB != null && loopB > tSec ? loopB : null,
        label: bmLabel.trim() || `Clip @ ${fmtTime(tSec) || "00:00"}`,
      });
      setBookmarks((prev) => [...prev, created].sort((a, b) => a.start_seconds - b.start_seconds));
      setBmLabel("");
      showToast(t("Clip bookmarked", "已保存片段书签"));
    } catch {
      // ignore
    }
  }

  async function handleDeleteBookmark(id: string) {
    try {
      await api.deleteBookmark(id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } catch {
      // ignore
    }
  }

  async function handleResolvePlay() {
    if (resolveBusy) return;
    setResolveBusy(true);
    try {
      const res = await api.resolvePlay(target.assetId, activeTime ?? 0);
      if (res.play_url) {
        setResolvedPlayUrl(res.play_url);
        setMediaError(false);
      } else if (res.external_url) {
        window.open(res.external_url, "_blank", "noopener,noreferrer");
      }
    } finally {
      setResolveBusy(false);
    }
  }

  function jumpToTime(seconds: number, locator?: string | null) {
    setActiveTime(seconds);
    if (locator) setActiveCover(locator);
    const el = videoRef.current;
    if (el && !mediaError && !target.sourceMissing) {
      el.currentTime = Math.max(0, seconds);
      void el.play().catch(() => undefined);
    }
  }

  function handleVideoLoaded() {
    const el = videoRef.current;
    if (!el) return;
    // Restore remembered volume/mute/rate instead of hard-blasting sound
    try {
      const savedVol = window.localStorage.getItem(VOL_STORAGE_KEY);
      if (savedVol !== null) {
        const v = Number(savedVol);
        if (Number.isFinite(v) && v >= 0 && v <= 1) el.volume = v;
      }
      const savedMuted = window.localStorage.getItem(MUTED_STORAGE_KEY);
      if (savedMuted !== null) {
        el.muted = savedMuted === "1";
      }
    } catch {
      // ignore
    }
    el.playbackRate = playbackRate;
    if (target.startSeconds != null && target.startSeconds > 0 && Number.isFinite(target.startSeconds)) {
      el.currentTime = target.startSeconds;
    }
  }

  async function handleSaveDescription() {
    if (descBusy) return;
    setDescBusy(true);
    setDescNotice(null);
    try {
      const updated = await api.updateAsset(target.assetId, { description });
      setDescription(updated.description ?? description);
      setDescNotice(t("Saved · Plot index updated", "已保存 · 已更新剧情索引"));
      onAssetChanged?.();
    } finally {
      setDescBusy(false);
    }
  }

  async function handleSaveSeries(e?: FormEvent) {
    e?.preventDefault();
    if (seriesBusy) return;
    setSeriesBusy(true);
    setMetaNotice(null);
    try {
      const cleaned = seriesDraft.trim();
      const updated = await api.updateAsset(target.assetId, { series: cleaned || null });
      setSeriesDraft(updated.series ?? "");
      setSeriesEditing(false);
      setMetaNotice(t("Updated · Plot index refreshed", "已更新 · 已同步剧情索引"));
      onAssetChanged?.();
    } finally {
      setSeriesBusy(false);
    }
  }

  async function handleAddAttribute(e: FormEvent) {
    e.preventDefault();
    const k = attrKeyInput.trim();
    const v = attrValInput.trim();
    if (!k || !v || attrsBusy) return;
    setAttrsBusy(true);
    setMetaNotice(null);
    try {
      const next = { ...attrsMap, [k]: v };
      await api.updateAsset(target.assetId, { attributes: next });
      setAttrsMap(next);
      setAttrKeyInput("");
      setAttrValInput("");
      setAttrAddOpen(false);
      setMetaNotice(t("Updated · Plot index refreshed", "已更新 · 已同步剧情索引"));
      onAssetChanged?.();
    } finally {
      setAttrsBusy(false);
    }
  }

  async function handleRemoveAttribute(key: string) {
    if (attrsBusy) return;
    setAttrsBusy(true);
    setMetaNotice(null);
    try {
      const next = { ...attrsMap };
      delete next[key];
      await api.updateAsset(target.assetId, { attributes: next });
      setAttrsMap(next);
      setMetaNotice(t("Updated · Plot index refreshed", "已更新 · 已同步剧情索引"));
      onAssetChanged?.();
    } finally {
      setAttrsBusy(false);
    }
  }

  async function handleUploadCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || coverBusy) return;
    setCoverBusy(true);
    try {
      const updated = await api.uploadCover(target.assetId, file);
      setVideoCover(updated.video_cover_locator || updated.cover_locator || `/api/assets/${target.assetId}/cover?v=${Date.now()}`);
    } finally {
      setCoverBusy(false);
    }
  }

  async function handleAddTag(event?: FormEvent, presetTag?: string) {
    event?.preventDefault();
    const cleaned = (presetTag ?? tagInput).trim();
    if (!cleaned || tagBusy) return;
    if (tags.includes(cleaned)) {
      setTagInput("");
      return;
    }
    setTagBusy(true);
    try {
      const res = await api.addTag(target.assetId, cleaned);
      setTags(res.items || []);
      if (!presetTag) setTagInput("");
      onAssetChanged?.();
    } finally {
      setTagBusy(false);
    }
  }

  async function handleRemoveTag(tag: string) {
    if (tagBusy) return;
    setTagBusy(true);
    try {
      const res = await api.removeTag(target.assetId, tag);
      setTags(res.items || []);
      onAssetChanged?.();
    } finally {
      setTagBusy(false);
    }
  }

  async function handleToggleCollection(colId: string) {
    const inCol = assetColIds.includes(colId);
    try {
      if (inCol) {
        await api.removeFromCollection(colId, target.assetId);
        setAssetColIds((prev) => prev.filter((id) => id !== colId));
      } else {
        await api.addToCollection(colId, [target.assetId]);
        setAssetColIds((prev) => [...prev, colId]);
      }
      const res = await api.collections();
      setCollections(res.items || []);
    } catch {
      // ignore
    }
  }

  async function handleCreateCollection(e: FormEvent) {
    e.preventDefault();
    const name = newColName.trim();
    if (!name) return;
    try {
      const created = await api.createCollection(name);
      await api.addToCollection(created.id, [target.assetId]);
      setNewColName("");
      setAssetColIds((prev) => [...prev, created.id]);
      const res = await api.collections();
      setCollections(res.items || []);
      showToast(t(`Added to "${name}"`, `已加入合集「${name}」`));
    } catch {
      // ignore
    }
  }

  async function handleSearchSimilar() {
    if (!onSearchSimilar || similarBusy) return;
    setSimilarBusy(true);
    try {
      let file: File | null = null;
      if (target.kind === "video" && showVideo) {
        file = await captureCurrentVideoFrame();
      }
      if (!file) {
        const candidateUrl =
          target.kind === "image" && !target.sourceMissing && !mediaError
            ? mediaUrl
            : coverUrl || authorizedMediaUrl(`/api/previews/${target.assetId}/frames/0`);
        const res = await fetch(candidateUrl);
        if (!res.ok) throw new Error("无法读取画面用于相似检索");
        const blob = await res.blob();
        const ext = blob.type.includes("png") ? "png" : "jpg";
        file = new File([blob], `${target.title}.${ext}`, { type: blob.type || "image/jpeg" });
      }
      onSearchSimilar(file);
    } catch {
      // ignore fetch failures quietly
    } finally {
      setSimilarBusy(false);
    }
  }

  const timelineItems = useMemo(() => {
    const map = new Map<
      number,
      { frameIndex: number; timeSeconds: number; locator: string; score?: number; isHit?: boolean }
    >();
    for (const f of frames) {
      if (!f.kept && !f.preview_key) continue;
      map.set(f.index, {
        frameIndex: f.index,
        timeSeconds: f.time_seconds,
        locator: `/api/previews/${target.assetId}/frames/${f.index}`,
      });
    }
    for (const hit of target.previews || []) {
      map.set(hit.frame_index, {
        frameIndex: hit.frame_index,
        timeSeconds: hit.time_seconds ?? 0,
        locator: hit.locator,
        score: hit.score ?? undefined,
        isHit: true,
      });
    }
    return Array.from(map.values()).sort((a, b) => a.timeSeconds - b.timeSeconds);
  }, [frames, target]);

  const subtitleCues = useMemo(() => {
    const cues: { index: number; start: number; end: number; text: string }[] = [];
    for (const assoc of associations) {
      if (assoc.cues?.length) {
        for (const c of assoc.cues) {
          cues.push({ index: c.cue_index, start: c.start_seconds, end: c.end_seconds, text: c.text });
        }
      }
    }
    return cues.slice(0, 60);
  }, [associations]);

  const noOriginalStored = target.storeOriginal === false;
  const showVideo = target.kind === "video" && (!noOriginalStored || Boolean(resolvedPlayUrl)) && !target.sourceMissing && !mediaError;
  const showFullImage = target.kind === "image" && !noOriginalStored && !target.sourceMissing && !mediaError;
  const durLabel = formatDuration(target.durationSeconds);

  function onImageWheel(e: ReactWheelEvent<HTMLDivElement>) {
    if (target.kind !== "image") return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setImgScale((cur) => {
      const next = Math.max(0.5, Math.min(6, Number((cur * factor).toFixed(3))));
      if (next <= 1) setImgOffset({ x: 0, y: 0 });
      return next;
    });
  }

  function onImagePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (target.kind !== "image" || imgScale <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: imgOffset.x, oy: imgOffset.y };
  }

  function onImagePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current.active) return;
    setImgOffset({
      x: dragRef.current.ox + (e.clientX - dragRef.current.sx),
      y: dragRef.current.oy + (e.clientY - dragRef.current.sy),
    });
  }

  function onImagePointerUp() {
    dragRef.current.active = false;
  }

  const imgTransform = `translate3d(${imgOffset.x}px, ${imgOffset.y}px, 0) scale(${imgScale}) rotate(${imgRotate}deg)`;

  return (
    <Portal>
      <motion.div
        className={`screening-backdrop${theaterMode ? " is-theater" : ""}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.22, ease: EASE }}
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={target.title}
          className={`screening-shell${inspectorOpen ? " inspector-open" : " inspector-closed"}${theaterMode ? " is-theater" : ""}`}
          initial={{ opacity: 0, scale: 0.97, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 8 }}
          transition={{ duration: 0.28, ease: EASE }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* 顶部导演栏（剧场模式下悬停顶部自动浮出） */}
          <header className="screening-topbar">
            <div className="screening-title-group">
              <span className="screening-badge">
                {target.kind === "video" ? <FilmStrip size={13} /> : <ImageSquare size={13} />}
                {target.kind === "video" ? (durLabel ? `VIDEO · ${durLabel}` : "VIDEO") : "IMAGE"}
              </span>
              <h2 className="screening-title" title={target.title}>
                {target.title}
              </h2>
              {hasQueue && items && activeIndex != null ? (
                <span className="screening-queue-pill">
                  {activeIndex + 1} / {items.length}
                </span>
              ) : null}
              {activeTime != null && target.kind === "video" && target.hitSource !== "plot" ? (
                <span className="screening-tc">TC {fmtTime(activeTime)}</span>
              ) : null}
            </div>

            <div className="screening-actions">
              <button
                type="button"
                className={`screening-action-btn${isFavorite ? " active" : ""}`}
                disabled={actionBusy}
                onClick={() => void handleToggleFavorite()}
                title={t("Star / Favorite (S)", "收藏 / 取消收藏 (S)")}
              >
                <Star size={14} weight={isFavorite ? "fill" : "regular"} />
                <span>{isFavorite ? t("Starred", "已收藏") : t("Star", "收藏")}</span>
              </button>
              {vaultUnlocked ? (
                <button
                  type="button"
                  className={`screening-action-btn${isPrivate ? " active" : ""}`}
                  disabled={actionBusy}
                  onClick={() => void handleTogglePrivate()}
                  title={t("Move to / from Protected Space", "移入或移出受保护空间")}
                >
                  {isPrivate ? <Lock size={14} weight="fill" /> : <LockOpen size={14} />}
                  <span>{isPrivate ? t("Protected", "已保护") : t("Protect", "移入保护")}</span>
                </button>
              ) : null}
              {target.kind === "video" ? (
                <button
                  type="button"
                  className="screening-action-btn"
                  onClick={() => void handleQuickBookmark()}
                  title={t("Bookmark current timestamp (M)", "收藏当前时间点片段 (M)")}
                >
                  <BookmarkSimple size={14} />
                  <span>{t("Mark", "存片段")}</span>
                </button>
              ) : null}
              {showVideo ? (
                <>
                  <button
                    type="button"
                    className="screening-action-btn"
                    onClick={() => stepRate(1)}
                    title={t("Playback speed (< / >)", "切换倍速 (< / >)")}
                  >
                    <span>{playbackRate}x</span>
                  </button>
                  <button
                    type="button"
                    className="screening-action-btn"
                    disabled={frameBusy}
                    onClick={() => void handleSaveFramePng()}
                    title={t("Save current frame PNG", "截取当前暂停帧 PNG")}
                  >
                    <Camera size={14} />
                  </button>
                  <button
                    type="button"
                    className="screening-action-btn"
                    disabled={frameBusy || coverBusy}
                    onClick={() => void handleSetFrameAsCover()}
                    title={t("Set current frame as cover", "将当前帧设为封面")}
                  >
                    <span>{t("Set Cover", "设封面")}</span>
                  </button>
                  {document.pictureInPictureEnabled ? (
                    <button
                      type="button"
                      className="screening-action-btn"
                      onClick={() => void togglePiP()}
                      title={t("Picture-in-Picture", "画中画 (PiP)")}
                    >
                      <PictureInPicture size={14} />
                    </button>
                  ) : null}
                </>
              ) : null}
              <button
                type="button"
                className="screening-action-btn"
                disabled={actionBusy}
                onClick={() => void handleExcludeOrRestore()}
                title={isExcluded ? t("Restore asset", "恢复该资产") : t("Exclude asset", "排除该资产")}
              >
                {isExcluded ? <ArrowCounterClockwise size={14} /> : <Trash size={14} />}
                <span>{isExcluded ? t("Restore", "恢复") : t("Exclude", "排除")}</span>
              </button>
              {onSearchSimilar ? (
                <button
                  type="button"
                  className="screening-action-btn primary"
                  disabled={similarBusy}
                  onClick={() => void handleSearchSimilar()}
                  title={target.kind === "video" ? t("Search similar using current video frame", "用当前暂停帧搜相似画面") : undefined}
                >
                  <MagnifyingGlass size={14} weight="bold" />
                  <span>{similarBusy ? t("Sampling...", "采样中...") : t("Find Similar", "搜相似")}</span>
                </button>
              ) : null}
              <button
                type="button"
                className={`screening-action-btn${theaterMode ? " active" : ""}`}
                onClick={() => setTheaterMode((v) => !v)}
                title={t("Theater mode (T)", "剧场沉浸模式 (T)")}
              >
                <span>{t("Theater", "剧场")}</span>
              </button>
              <button
                type="button"
                className="screening-action-btn"
                onClick={toggleFullscreen}
                title={t("Fullscreen (F)", "全屏 (F)")}
              >
                <CornersOut size={14} />
              </button>
              <button
                type="button"
                className={`screening-action-btn${inspectorOpen ? " active" : ""}`}
                onClick={toggleInspector}
                title={t("Toggle Details Panel (D)", "展开 / 收起右侧详情面板 (D)")}
              >
                <SidebarSimple size={14} weight={inspectorOpen ? "fill" : "regular"} />
                <span>{t("Details", "详情")}</span>
              </button>
              <button type="button" className="screening-close-btn" onClick={onClose} aria-label={t("Close Screening Room", "关闭放映室")}>
                <X size={16} weight="bold" />
              </button>
            </div>
          </header>

          {/* 主放映区 + 可折叠右侧审片台 */}
          <div className="screening-body">
            <div className="screening-stage" ref={stageRef}>
              <div
                className={`screening-viewport${target.kind === "image" && imgScale > 1 ? " is-pannable" : ""}`}
                onWheel={onImageWheel}
                onPointerDown={onImagePointerDown}
                onPointerMove={onImagePointerMove}
                onPointerUp={onImagePointerUp}
                onDoubleClick={() => {
                  if (target.kind !== "image") return;
                  if (imgScale === 1) {
                    setImgScale(2);
                  } else {
                    setImgScale(1);
                    setImgOffset({ x: 0, y: 0 });
                  }
                }}
              >
                {/* 左右无缝切换按钮 */}
                {canPrev && onSelectIndex && activeIndex != null ? (
                  <button
                    type="button"
                    className="screening-nav-arrow prev"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectIndex(activeIndex - 1);
                    }}
                    title={t("Previous ([)", "上一条 ([)")}
                    aria-label={t("Previous", "上一条")}
                  >
                    <CaretLeft size={24} weight="bold" />
                  </button>
                ) : null}
                {canNext && onSelectIndex && activeIndex != null ? (
                  <button
                    type="button"
                    className="screening-nav-arrow next"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectIndex(activeIndex + 1);
                    }}
                    title={t("Next (])", "下一条 (])")}
                    aria-label={t("Next", "下一条")}
                  >
                    <CaretRight size={24} weight="bold" />
                  </button>
                ) : null}

                {showVideo ? (
                  <video
                    ref={videoRef}
                    className="screening-media"
                    src={mediaUrl}
                    poster={coverUrl ?? undefined}
                    crossOrigin="anonymous"
                    controls
                    autoPlay
                    playsInline
                    onLoadedMetadata={handleVideoLoaded}
                    onVolumeChange={() => {
                      const el = videoRef.current;
                      if (!el) return;
                      try {
                        window.localStorage.setItem(VOL_STORAGE_KEY, String(el.volume));
                        window.localStorage.setItem(MUTED_STORAGE_KEY, el.muted ? "1" : "0");
                      } catch {
                        // ignore
                      }
                    }}
                    onTimeUpdate={() => {
                      const el = videoRef.current;
                      if (!el) return;
                      if (loopA != null && loopB != null && loopB > loopA && el.currentTime >= loopB) {
                        el.currentTime = loopA;
                      }
                      const nowMs = Date.now();
                      if (nowMs - lastProgressSentRef.current > 10000 && el.currentTime > 3) {
                        lastProgressSentRef.current = nowMs;
                        reportProgress(el.currentTime);
                      }
                    }}
                    onError={() => setMediaError(true)}
                  />
                ) : showFullImage ? (
                  <>
                    {!hdReady && coverUrl ? (
                      <img
                        className="screening-media screening-zoom-img"
                        style={{ transform: imgTransform }}
                        src={coverUrl}
                        alt={target.title}
                      />
                    ) : null}
                    <img
                      className="screening-media screening-zoom-img"
                      style={{
                        ...((!hdReady && coverUrl) ? { display: "none" } : {}),
                        transform: imgTransform,
                      }}
                      src={mediaUrl}
                      alt={target.title}
                      onLoad={() => setHdReady(true)}
                      onError={() => setMediaError(true)}
                    />
                  </>
                ) : coverUrl ? (
                  <div className="screening-fallback-wrap">
                    <img
                      className="screening-media screening-zoom-img"
                      style={target.kind === "image" ? { transform: imgTransform } : undefined}
                      src={coverUrl}
                      alt={target.title}
                    />
                    <span className="screening-source-note">
                      {noOriginalStored
                        ? t("No original stored (external-link mode) · Showing preview frame", "未保存原文件（外链检索模式）· 正在展示预览帧")
                        : target.sourceMissing
                          ? t("Original file not stored locally · Showing preview frame", "源文件未保存在本地 · 正在放映预览帧")
                          : t("Original cannot be played directly · Switched to preview frame", "原文件无法直接播放 · 已切换预览帧")}
                    </span>
                    {target.sourceUrl ? (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                        {target.kind === "video" ? (
                          <button
                            type="button"
                            className="screening-action-btn primary"
                            disabled={resolveBusy}
                            onClick={() => void handleResolvePlay()}
                          >
                            <Play size={14} weight="fill" />
                            <span>
                              {resolveBusy
                                ? t("Resolving...", "解析中...")
                                : t(
                                    `Play / Resolve${activeTime ? ` @ ${fmtTime(activeTime)}` : ""}`,
                                    `唤醒插件播放 / 跳转${activeTime ? ` @ ${fmtTime(activeTime)}` : ""}`,
                                  )}
                            </span>
                          </button>
                        ) : null}
                        <a className="screening-action-btn" href={target.sourceUrl} target="_blank" rel="noreferrer">
                          <span>{t("Open source URL", "打开原网页")}</span>
                          <ArrowUpRight size={14} />
                        </a>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="screening-empty-media">
                    {target.kind === "video" ? <FilmStrip size={42} /> : <ImageSquare size={42} />}
                    <p>{t("No preview frame available", "暂无可用画面预览")}</p>
                  </div>
                )}

                {/* 看图工具条 */}
                {target.kind === "image" ? (
                  <div className="screening-img-toolbar" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setImgScale((s) => Math.max(0.5, Number((s / 1.25).toFixed(2))))}
                      title={t("Zoom out", "缩小")}
                    >
                      <MagnifyingGlassMinus size={14} />
                    </button>
                    <span className="screening-zoom-pct">{Math.round(imgScale * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => setImgScale((s) => Math.min(6, Number((s * 1.25).toFixed(2))))}
                      title={t("Zoom in", "放大")}
                    >
                      <MagnifyingGlassPlus size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImgScale(1);
                        setImgRotate(0);
                        setImgOffset({ x: 0, y: 0 });
                      }}
                      title={t("Reset (0)", "适应窗口 (0)")}
                    >
                      {t("Fit", "适应")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setImgRotate((d) => (d + 90) % 360)}
                      title={t("Rotate 90° (R)", "顺时针旋转 90° (R)")}
                    >
                      <ArrowClockwise size={14} />
                    </button>
                  </div>
                ) : null}

                {/* 断点续播轻量提示 */}
                {resumePromptSec != null && showVideo ? (
                  <div className="screening-resume-toast" onClick={(e) => e.stopPropagation()}>
                    <span>{t(`Last watched at ${fmtTime(resumePromptSec)}`, `上次看到 ${fmtTime(resumePromptSec)}`)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        jumpToTime(resumePromptSec);
                        setResumePromptSec(null);
                      }}
                    >
                      {t("Resume", "继续播放")}
                    </button>
                    <button type="button" className="ghost" onClick={() => setResumePromptSec(null)}>
                      <X size={12} />
                    </button>
                  </div>
                ) : null}

                {/* 操作轻提示 */}
                {toast ? <div className="screening-toast">{toast}</div> : null}
              </div>

              {/* 片段书签 & A-B 循环条 */}
              {target.kind === "video" && (bookmarks.length > 0 || loopA != null || loopB != null) ? (
                <div className="screening-bookmarks-bar">
                  <div className="screening-strip-head">
                    <span>
                      <BookmarkSimple size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                      {t(`CLIP MARKS · ${bookmarks.length}`, `片段书签 · ${bookmarks.length}`)}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {loopA != null || loopB != null ? (
                        <span className="screening-ab-pill">
                          <Repeat size={11} />
                          A:{loopA != null ? fmtTime(loopA) : "--"} → B:{loopB != null ? fmtTime(loopB) : "--"}
                          <button
                            type="button"
                            onClick={() => {
                              setLoopA(null);
                              setLoopB(null);
                            }}
                            style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0 }}
                          >
                            <X size={10} />
                          </button>
                        </span>
                      ) : null}
                      <span>{t("J/K/L · I/O A-B Loop · M Mark · ,/. Frame", "J/K/L 播控 · I/O A-B循环 · M 存片段 · ,/. 逐帧")}</span>
                    </div>
                  </div>
                  <div className="screening-bookmarks-list">
                    {bookmarks.map((bm) => (
                      <span key={bm.id} className="screening-bm-chip">
                        <button type="button" onClick={() => jumpToTime(bm.start_seconds)}>
                          <Play size={10} weight="fill" />
                          <span>{fmtTime(bm.start_seconds)}</span>
                          <em>{bm.label}</em>
                        </button>
                        <button
                          type="button"
                          className="bm-del"
                          onClick={() => void handleDeleteBookmark(bm.id)}
                          aria-label={t("Delete clip mark", "删除片段书签")}
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* 视频关键帧缩略图时间轨 */}
              {timelineItems.length > 1 ? (
                <div className="screening-filmstrip">
                  <div className="screening-strip-head">
                    <span>{t(`KEYFRAME TIMELINE · ${timelineItems.length} FRAMES`, `关键帧时间轨 · ${timelineItems.length} 帧`)}</span>
                    <span>{t("Click a frame to seek directly · D Details · T Theater", "点击帧跳转 · D 详情 · T 剧场")}</span>
                  </div>
                  <div className="screening-strip-track">
                    {timelineItems.map((frame) => {
                      const active = activeTime != null && Math.abs(activeTime - frame.timeSeconds) < 0.6;
                      return (
                        <button
                          type="button"
                          key={frame.frameIndex}
                          className={`screening-thumb${active ? " active" : ""}${frame.isHit ? " matched" : ""}`}
                          onClick={() => jumpToTime(frame.timeSeconds, frame.locator)}
                          title={`${fmtTime(frame.timeSeconds) ?? ""}${frame.score != null ? ` · ${t("Similarity", "相似度")} ${frame.score.toFixed(3)}` : ""}`}
                        >
                          <img src={authorizedMediaUrl(frame.locator)} alt="" loading="lazy" />
                          <span className="thumb-tc">{fmtTime(frame.timeSeconds)}</span>
                          {frame.isHit ? (
                            <span className="thumb-hit-dot" title="命中关键帧">
                              <Sparkle size={9} weight="fill" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {/* 可折叠右侧检视信息面板 */}
            <aside className="screening-inspector" aria-hidden={!inspectorOpen}>
              <div className="screening-inspector-head">
                <span>{t("Details", "资产详情")}</span>
                <button
                  type="button"
                  className="screening-inspector-close"
                  onClick={() => setInspectorOpen(false)}
                  aria-label={t("Close inspector", "收起详情")}
                >
                  <X size={13} />
                </button>
              </div>
              <div className="inspector-block">
                <div className="inspector-label">
                  {target.kind === "video" ? t("Video Cover", "视频封面") : t("Asset Cover", "资产封面")}
                </div>
                {videoCoverUrl ? (
                  <div className="inspector-cover-wrap">
                    <img className="inspector-cover-img" src={videoCoverUrl} alt={`${target.title} cover`} />
                  </div>
                ) : (
                  <span className="inspector-empty">{t("No cover image", "暂无封面图")}</span>
                )}
                <label className="inspector-upload-btn">
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={coverBusy}
                    onChange={(e) => void handleUploadCover(e)}
                  />
                  <Plus size={12} />
                  {coverBusy ? t("Uploading…", "上传中…") : t("Replace Cover", "更换封面")}
                </label>
              </div>

              {/* 作品档案：系列 Series & 扩展属性 Attributes */}
              <div className="inspector-block">
                <div className="inspector-label-row">
                  <span className="inspector-label">{t("SERIES & ATTRIBUTES", "系列与扩展属性")}</span>
                  <div className="inspector-mini-actions">
                    {!seriesEditing ? (
                      <button
                        type="button"
                        className="inspector-mini-btn"
                        onClick={() => setSeriesEditing(true)}
                        title={t("Edit series", "编辑系列")}
                      >
                        <PencilSimple size={11} />
                        <span>{seriesDraft ? t("Series", "改系列") : t("+ Series", "+ 系列")}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="inspector-mini-btn"
                      onClick={() => setAttrAddOpen((v) => !v)}
                      title={t("Add attribute", "添加属性")}
                    >
                      <Plus size={11} />
                      <span>{t("Attr", "属性")}</span>
                    </button>
                  </div>
                </div>

                {seriesEditing ? (
                  <form className="inspector-tag-form" onSubmit={(e) => void handleSaveSeries(e)}>
                    <input
                      value={seriesDraft}
                      onChange={(e) => setSeriesDraft(e.target.value)}
                      placeholder={t("Series / franchise name...", "输入所属系列名称...")}
                      disabled={seriesBusy}
                      autoFocus
                    />
                    <button type="submit" disabled={seriesBusy} aria-label={t("Save series", "保存系列")}>
                      <Plus size={13} weight="bold" />
                    </button>
                  </form>
                ) : seriesDraft ? (
                  <div className="inspector-series-row">
                    <span className="inspector-series-pill" title={seriesDraft}>
                      <span className="series-prefix">SERIES</span>
                      <span className="series-name">{seriesDraft}</span>
                    </span>
                  </div>
                ) : null}

                {Object.keys(attrsMap).length > 0 ? (
                  <div className="inspector-attr-grid">
                    {Object.entries(attrsMap).map(([k, v]) => (
                      <div key={k} className="inspector-attr-pill">
                        <span className="attr-k">{k}</span>
                        <span className="attr-v" title={v}>{v}</span>
                        <button
                          type="button"
                          onClick={() => void handleRemoveAttribute(k)}
                          disabled={attrsBusy}
                          aria-label={t(`Remove ${k}`, `移除 ${k}`)}
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {attrAddOpen ? (
                  <form className="inspector-attr-form" onSubmit={(e) => void handleAddAttribute(e)}>
                    <input
                      value={attrKeyInput}
                      onChange={(e) => setAttrKeyInput(e.target.value)}
                      placeholder={t("Key (e.g. Code)", "键（如 编号/年份）")}
                      disabled={attrsBusy}
                    />
                    <input
                      value={attrValInput}
                      onChange={(e) => setAttrValInput(e.target.value)}
                      placeholder={t("Value", "值")}
                      disabled={attrsBusy}
                    />
                    <button type="submit" disabled={attrsBusy || !attrKeyInput.trim() || !attrValInput.trim()} aria-label={t("Add attribute", "添加属性")}>
                      <Plus size={13} weight="bold" />
                    </button>
                  </form>
                ) : null}

                {metaNotice ? <span className="inspector-saved">{metaNotice}</span> : null}
              </div>

              {/* 合集 / 待看清单 */}
              <div className="inspector-block">
                <div className="inspector-label">
                  <FolderSimplePlus size={13} /> {t("Collections", "加入合集 / 待看清单")}
                </div>
                <div className="inspector-tags">
                  {collections.map((c) => {
                    const active = assetColIds.includes(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        className={`inspector-quick-pill${active ? " active" : ""}`}
                        onClick={() => void handleToggleCollection(c.id)}
                      >
                        {c.name} ({c.item_count})
                      </button>
                    );
                  })}
                </div>
                <form className="inspector-tag-form" onSubmit={(e) => void handleCreateCollection(e)}>
                  <input
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                    placeholder={t("New collection name...", "新建合集名称...")}
                  />
                  <button type="submit" disabled={!newColName.trim()} aria-label={t("Create collection", "新建合集")}>
                    <Plus size={13} weight="bold" />
                  </button>
                </form>
              </div>

              {/* 标签读写 + 热门常用标签一键点贴 */}
              <div className="inspector-block">
                <div className="inspector-label">
                  <Tag size={13} /> {t("Tags", "标签档案")}
                </div>
                <div className="inspector-tags">
                  {tags.length ? (
                    tags.map((tag) => (
                      <span className="inspector-tag" key={tag}>
                        <span>{tag}</span>
                        <button
                          type="button"
                          onClick={() => void handleRemoveTag(tag)}
                          disabled={tagBusy}
                          aria-label={t(`Remove tag ${tag}`, `移除标签 ${tag}`)}
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))
                  ) : (
                    <span className="inspector-empty">{t("No tags", "暂无标签")}</span>
                  )}
                </div>
                {popularTags.length > 0 ? (
                  <div className="inspector-quick-tags">
                    {popularTags
                      .filter((pt) => !tags.includes(pt.tag))
                      .slice(0, 8)
                      .map((pt) => (
                        <button
                          type="button"
                          key={pt.tag}
                          className="inspector-quick-pill"
                          onClick={() => void handleAddTag(undefined, pt.tag)}
                        >
                          + {pt.tag}
                        </button>
                      ))}
                  </div>
                ) : null}
                <form className="inspector-tag-form" onSubmit={(e) => void handleAddTag(e)}>
                  <input
                    list="cinevec-popular-tags"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder={t("Add note / tag...", "添加导演注释 / 标签...")}
                    disabled={tagBusy}
                  />
                  <datalist id="cinevec-popular-tags">
                    {popularTags.map((pt) => (
                      <option key={pt.tag} value={pt.tag} />
                    ))}
                  </datalist>
                  <button type="submit" disabled={tagBusy || !tagInput.trim()} aria-label={t("Add tag", "添加标签")}>
                    <Plus size={13} weight="bold" />
                  </button>
                </form>
              </div>

              <div className="inspector-block">
                <div className="inspector-label">{t("Synopsis & Source", "剧情简介与来源")}</div>
                {target.plotExcerpt ? (
                  <blockquote className="inspector-quote">
                    <span className="quote-badge">{t("Matched Plot Excerpt", "命中的剧情摘要")}</span>
                    <p>“{target.plotExcerpt}”</p>
                  </blockquote>
                ) : null}
                <textarea
                  className="inspector-textarea"
                  rows={3}
                  value={description}
                  placeholder={t("Add plot synopsis or description (searchable via Plot Semantic Search)", "补充剧情简介或视频描述（支持按剧情语义检索）")}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setDescNotice(null);
                  }}
                />
                <div className="inspector-desc-actions">
                  <button
                    type="button"
                    className="inspector-save-btn"
                    disabled={descBusy}
                    onClick={() => void handleSaveDescription()}
                  >
                    {descBusy ? t("Saving…", "保存中…") : t("Save Description", "保存描述")}
                  </button>
                  {descNotice ? <span className="inspector-saved">{descNotice}</span> : null}
                </div>
                {target.sourceUrl ? (
                  <a className="inspector-source-link" href={target.sourceUrl} target="_blank" rel="noreferrer">
                    <span>{t("Open source", "打开原网页")}: {target.sourceUrl}</span>
                    <ArrowUpRight size={12} />
                  </a>
                ) : null}
              </div>

              {target.score != null ? (
                <div className="inspector-block">
                  <div className="inspector-label">SEMANTIC RELEVANCE</div>
                  <div className="inspector-score-row">
                    <strong>{target.score.toFixed(4)}</strong>
                    <span>
                      {(hitMethodMap[target.hitSource || ""] &&
                        t(hitMethodMap[target.hitSource || ""][0], hitMethodMap[target.hitSource || ""][1])) ||
                        target.hitSource ||
                        t("Vector Search", "向量检索")}
                    </span>
                  </div>
                  <div className="inspector-score-bar">
                    <div
                      className="inspector-score-fill"
                      style={{ width: `${Math.max(4, Math.min(100, target.score * 100))}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {target.subtitleExcerpt ? (
                <div className="inspector-block">
                  <div className="inspector-label">
                    <Subtitles size={13} /> {t("Matched Subtitle Cue", "命中的台词 / 字幕片段")}
                  </div>
                  <blockquote className="inspector-quote">“{target.subtitleExcerpt}”</blockquote>
                </div>
              ) : null}

              {/* 画面人物 */}
              {assetPeople.length > 0 ? (
                <div className="inspector-block">
                  <div className="inspector-label">
                    <Users size={13} /> {t("People in Frame", "画面人物")} ({assetPeople.length})
                  </div>
                  <div className="inspector-people">
                    {assetPeople.map((p) => (
                      <Link
                        key={p.id}
                        to={`/people?id=${p.id}`}
                        onClick={onClose}
                        className="inspector-person-chip"
                      >
                        {p.avatar_url ? (
                          <img src={authorizedMediaUrl(p.avatar_url)} alt={p.display_name} />
                        ) : (
                          <Users size={14} />
                        )}
                        <span>{p.display_name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* 相关资产 / 同人物接着看 */}
              {related.length > 0 ? (
                <div className="inspector-block">
                  <div className="inspector-label">{t("Related / Up Next", "相关资产 / 接着看")}</div>
                  <div className="inspector-related-grid">
                    {related.map((item) => {
                      const thumb = item.video_cover_locator || item.cover_locator || `/api/previews/${item.id}/frames/0`;
                      const dur = item.kind === "video" ? formatDuration(item.duration_seconds) : null;
                      return (
                        <button
                          type="button"
                          key={item.id}
                          className="inspector-related-card"
                          onClick={() => setOverrideTarget(assetToQuickTarget(item))}
                          title={item.display_name || item.object_key}
                        >
                          <img src={authorizedMediaUrl(thumb)} alt="" loading="lazy" />
                          {dur ? <span className="duration-badge">{dur}</span> : null}
                          <span className="inspector-related-name">
                            {item.display_name || item.object_key.split("/").pop()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="inspector-block">
                <div className="inspector-label">PROVENANCE & VECTOR SPACE</div>
                <dl className="inspector-meta-list">
                  <div>
                    <dt>{t("Asset ID", "资产编号")}</dt>
                    <dd className="mono">{target.assetId.slice(0, 12)}</dd>
                  </div>
                  {durLabel ? (
                    <div>
                      <dt>{t("Duration", "视频时长")}</dt>
                      <dd className="mono">{durLabel}</dd>
                    </div>
                  ) : null}
                  {target.objectKey ? (
                    <div>
                      <dt>{t("Object Key", "存储对象")}</dt>
                      <dd className="mono break">{target.objectKey}</dd>
                    </div>
                  ) : null}
                  {target.modelId ? (
                    <div>
                      <dt>{t("Vision Model", "视觉模型")}</dt>
                      <dd>{target.modelId}{target.dim ? ` (${target.dim}D)` : ""}</dd>
                    </div>
                  ) : null}
                  {target.collection ? (
                    <div>
                      <dt>{t("Milvus Collection", "Milvus 集合")}</dt>
                      <dd className="mono break">{target.collection}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              {/* 关联字幕台词时间轴 */}
              {subtitleCues.length > 0 ? (
                <div className="inspector-block">
                  <div className="inspector-label">
                    <Play size={13} /> {t("Subtitle Timeline", "关联字幕时间轴")} ({subtitleCues.length})
                  </div>
                  <div className="inspector-cues">
                    {subtitleCues.map((cue) => (
                      <button
                        type="button"
                        key={`${cue.index}-${cue.start}`}
                        className="inspector-cue-item"
                        onClick={() => jumpToTime(cue.start)}
                      >
                        <span className="cue-time">{fmtTime(cue.start)}</span>
                        <span className="cue-text">{cue.text}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </aside>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}
