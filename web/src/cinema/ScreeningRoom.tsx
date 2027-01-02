import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from "react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowUpRight,
  BookmarkSimple,
  Camera,
  CaretDown,
  CaretLeft,
  CaretRight,
  Copy,
  CornersOut,
  DotsThree,
  FilmStrip,
  ImageSquare,
  Lock,
  LockOpen,
  MagnifyingGlass,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Pause,
  PencilSimple,
  PictureInPicture,
  Play,
  Plus,
  Repeat,
  SidebarSimple,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  SpinnerGap,
  Star,
  Trash,
  Users,
  X,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../api";
import { usePrivacy } from "../PrivacyContext";
import { Collapse, Md3Bar, Portal } from "../components/ui";
import { useI18n } from "../i18n";
import { boxOf, clipToBox, EASE, MD3_EASE, morphFrames, type Box } from "../motion";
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
  rating?: number;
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
  fromBox?: Box | null;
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
let lastCopiedMeta: { series?: string | null; tags?: string[] } | null = null;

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
    rating: a.rating ?? 0,
  };
}

function DrawerGroup({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="md3-drawer-group">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="state md3-drawer-group-btn"
      >
        <span>{title}</span>
        <CaretDown size={13} className={`md3-drawer-chev${open ? " is-open" : ""}`} />
      </button>
      <Collapse open={open}>
        <div className="md3-drawer-group-body">{children}</div>
      </Collapse>
    </div>
  );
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
  const [historyStack, setHistoryStack] = useState<ScreeningTarget[]>([]);
  const [autoNext, setAutoNext] = useState(false);
  const [contactSheetOpen, setContactSheetOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [plotEditing, setPlotEditing] = useState(false);
  const [bmDrawerOpen, setBmDrawerOpen] = useState(false);
  const [showPopularTags, setShowPopularTags] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const ghostRef = useRef<HTMLImageElement | null>(null);
  const stagePrevRectRef = useRef<DOMRect | null>(null);
  const closingRef = useRef(false);
  const target = overrideTarget ?? initialTarget;
  const ghostPosterUrl =
    initialTarget.coverLocator || initialTarget.videoCoverLocator || initialTarget.previews?.[0]?.locator || null;

  /* MD3 Container transform: enter from clicked card rect + ghost poster morph */
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const ghost = ghostRef.current;
    const from = initialTarget.fromBox;
    if (!shell) return;
    const anims: Animation[] = [];
    if (from) {
      anims.push(
        shell.animate(
          [{ clipPath: clipToBox(from) }, { clipPath: "inset(0px 0px 0px 0px round 0px)" }],
          { duration: 500, easing: MD3_EASE.in },
        ),
      );
      if (ghost) {
        anims.push(
          ghost.animate(morphFrames(from, boxOf(ghost)), {
            duration: 500,
            easing: MD3_EASE.in,
            fill: "both",
          }),
        );
      }
    } else {
      anims.push(
        shell.animate(
          [
            { opacity: 0, transform: "scale(0.97)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 450, easing: MD3_EASE.in },
        ),
      );
    }
    if (ghost) {
      anims.push(
        ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 300,
          delay: from ? 520 : 0,
          fill: "forwards",
        }),
      );
    }
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* MD3 Container transform: reverse morph ghost + shell on close */
  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const shell = shellRef.current;
    const ghost = ghostRef.current;
    const morphEl = document.querySelector(`[data-morph="${CSS.escape(target.assetId)}"]`);
    const b = morphEl
      ? boxOf(morphEl)
      : target.assetId === initialTarget.assetId
        ? initialTarget.fromBox ?? null
        : null;
    const visible =
      b &&
      b.width > 10 &&
      b.left < window.innerWidth &&
      b.left + b.width > 0 &&
      b.top < window.innerHeight &&
      b.top + b.height > 0;
    if (shell && b && visible) {
      if (ghost) {
        ghost.getAnimations().forEach((a) => a.cancel());
        const frames = morphFrames(b, boxOf(ghost));
        ghost.animate([frames[1], frames[0]], {
          duration: 250,
          easing: MD3_EASE.std,
          fill: "forwards",
        });
      }
      const anim = shell.animate(
        [
          { clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 },
          { clipPath: clipToBox(b), opacity: 1, offset: 0.85 },
          { clipPath: clipToBox(b), opacity: 0 },
        ],
        { duration: 290, easing: MD3_EASE.std, fill: "forwards" },
      );
      anim.onfinish = () => onClose();
    } else if (shell) {
      const anim = shell.animate(
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "scale(0.97)" },
        ],
        { duration: 220, easing: MD3_EASE.out, fill: "forwards" },
      );
      anim.onfinish = () => onClose();
    } else {
      onClose();
    }
  }, [onClose, target.assetId]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const lastProgressSentRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(target.startSeconds ?? 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [scrubberDragging, setScrubberDragging] = useState(false);
  const [storyboardOk, setStoryboardOk] = useState<boolean | null>(null);

  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) return false;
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
  const [titleDraft, setTitleDraft] = useState(target.title);
  const [titleEditing, setTitleEditing] = useState(false);
  const [sourceUrlDraft, setSourceUrlDraft] = useState(target.sourceUrl ?? "");
  const [rating, setRating] = useState<number>(Number(target.rating ?? 0));
  const [description, setDescription] = useState<string>(target.description ?? "");
  const [descDirty, setDescDirty] = useState(false);
  const [descBusy, setDescBusy] = useState(false);
  const [descNotice, setDescNotice] = useState<string | null>(null);
  const [tlHover, setTlHover] = useState<{ pct: number; sec: number; tileIdx: number } | null>(null);
  const [videoDur, setVideoDur] = useState<number>(Number(target.durationSeconds ?? 0));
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
  const [resolveFailed, setResolveFailed] = useState(false);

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
    if (stageRef.current) {
      stagePrevRectRef.current = stageRef.current.getBoundingClientRect();
    }
    setInspectorOpen((cur) => {
      const next = !cur;
      try {
        window.localStorage.setItem(INSPECTOR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      if (next && typeof window !== "undefined" && window.innerWidth < 768) {
        requestAnimationFrame(() => {
          inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
      return next;
    });
  }

  /* MD3 Drawer toggle FLIP animation on stage */
  useLayoutEffect(() => {
    const prevRect = stagePrevRectRef.current;
    const el = stageRef.current;
    if (!prevRect || !el) return;
    const nextRect = el.getBoundingClientRect();
    stagePrevRectRef.current = null;
    if (!nextRect.width) return;
    const dx = prevRect.left + prevRect.width / 2 - (nextRect.left + nextRect.width / 2);
    const sx = prevRect.width / nextRect.width;
    if (Math.abs(dx) < 1 && Math.abs(sx - 1) < 0.005) return;
    const anim = el.animate(
      [{ transform: `translate(${dx}px, 0) scale(${sx})` }, { transform: "none" }],
      { duration: 460, easing: MD3_EASE.in },
    );
    return () => anim.cancel();
  }, [inspectorOpen]);

  // Sync overrideTarget when parent switches initialTarget
  useEffect(() => {
    setOverrideTarget(null);
    setHistoryStack([]);
  }, [initialTarget.assetId]);

  useEffect(() => {
    setPlotEditing(false);
  }, [target.assetId]);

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
    setTitleDraft(target.title);
    setTitleEditing(false);
    setSourceUrlDraft(target.sourceUrl ?? "");
    setRating(Number(target.rating ?? 0));
    setDescription(target.description ?? "");
    setDescDirty(false);
    setDescNotice(null);
    setVideoDur(Number(target.durationSeconds ?? 0));
    setCurrentTime(Number(target.startSeconds ?? 0));
    setBufferedPct(0);
    setIsPlaying(false);
    setTlHover(null);
    setStoryboardOk(null);
    setMoreMenuOpen(false);
    setBmDrawerOpen(false);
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
    setResolveFailed(false);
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

  useEffect(() => {
    if (target.kind !== "video") return;
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (active) setStoryboardOk(img.naturalWidth > 0 && img.naturalHeight > 0);
    };
    img.onerror = () => {
      if (active) setStoryboardOk(false);
    };
    img.src = authorizedMediaUrl(`/api/assets/${target.assetId}/storyboard`);
    return () => {
      active = false;
    };
  }, [target.assetId, target.kind]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [moreMenuOpen]);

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

  function pushHistoryAndOpen(nextTarget: ScreeningTarget) {
    if (descDirty) void handleSaveDescription();
    lastCopiedMeta = { series: seriesDraft || null, tags: [...tags] };
    const curPos = videoRef.current && videoRef.current.currentTime > 0 ? videoRef.current.currentTime : null;
    const snapshot: ScreeningTarget = {
      ...target,
      startSeconds: curPos ?? activeTime ?? target.startSeconds ?? null,
    };
    setHistoryStack((prev) => [...prev, snapshot]);
    setOverrideTarget(nextTarget);
  }

  function popHistory() {
    if (!historyStack.length) return;
    if (descDirty) void handleSaveDescription();
    const prev = historyStack[historyStack.length - 1];
    setHistoryStack((s) => s.slice(0, -1));
    setOverrideTarget(prev);
  }

  function navigateQueue(nextIdx: number) {
    if (!onSelectIndex) return;
    if (descDirty) void handleSaveDescription();
    lastCopiedMeta = { series: seriesDraft || null, tags: [...tags] };
    onSelectIndex(nextIdx);
  }

  const keyStateRef = useRef({
    historyLen: 0,
    descDirty: false,
    theaterMode: false,
    canPrev: false,
    canNext: false,
    activeIndex: undefined as number | undefined,
    activeTime: null as number | null,
    kind: target.kind,
    previews: target.previews,
    popHistory,
    navigateQueue,
    handleSaveDescription: () => void handleSaveDescription(),
    handleToggleFavorite: () => void handleToggleFavorite(),
    handleQuickBookmark: (sec?: number) => void handleQuickBookmark(sec),
    jumpToTime,
    showToast,
    onClose: handleClose,
    toggleInspector,
    toggleFullscreen,
    stepRate,
  });
  keyStateRef.current = {
    historyLen: historyStack.length,
    descDirty,
    theaterMode,
    canPrev,
    canNext,
    activeIndex,
    activeTime,
    kind: target.kind,
    previews: target.previews,
    popHistory,
    navigateQueue,
    handleSaveDescription: () => void handleSaveDescription(),
    handleToggleFavorite: () => void handleToggleFavorite(),
    handleQuickBookmark: (sec?: number) => void handleQuickBookmark(sec),
    jumpToTime,
    showToast,
    onClose: handleClose,
    toggleInspector,
    toggleFullscreen,
    stepRate,
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const ks = keyStateRef.current;
      if (event.altKey && event.key === "ArrowLeft" && ks.historyLen > 0) {
        event.preventDefault();
        ks.popHistory();
        return;
      }
      const tagName = (event.target as HTMLElement | null)?.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
        if (event.key === "Escape") {
          if (ks.descDirty) ks.handleSaveDescription();
          ks.onClose();
        }
        return;
      }
      if (event.key === "Escape") {
        if (ks.theaterMode) {
          setTheaterMode(false);
          return;
        }
        ks.onClose();
        return;
      }
      if (event.key === "d" || event.key === "D" || event.key === "\\") {
        event.preventDefault();
        ks.toggleInspector();
        return;
      }
      if (event.key === "t" || event.key === "T") {
        event.preventDefault();
        setTheaterMode((v) => !v);
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        ks.toggleFullscreen();
        return;
      }
      if (event.key === "s" || event.key === "S") {
        event.preventDefault();
        ks.handleToggleFavorite();
        return;
      }
      if (event.key === "[" && ks.canPrev && ks.activeIndex != null) {
        event.preventDefault();
        ks.navigateQueue(ks.activeIndex - 1);
        return;
      }
      if (event.key === "]" && ks.canNext && ks.activeIndex != null) {
        event.preventDefault();
        ks.navigateQueue(ks.activeIndex + 1);
        return;
      }
      if ((event.key === "h" || event.key === "H") && ks.kind === "video") {
        const hitTimes = (ks.previews || [])
          .map((p) => p.time_seconds)
          .filter((x): x is number => x != null && Number.isFinite(x))
          .sort((a, b) => a - b);
        if (hitTimes.length > 0) {
          event.preventDefault();
          const curT = videoRef.current?.currentTime ?? ks.activeTime ?? -1;
          const nextHit = hitTimes.find((sec) => sec > curT + 0.8) ?? hitTimes[0];
          ks.jumpToTime(nextHit);
          ks.showToast(t(`Hit frame @ ${fmtTime(nextHit)}`, `跳至命中帧 @ ${fmtTime(nextHit)}`));
          return;
        }
      }

      // Image-specific shortcuts
      if (ks.kind === "image") {
        if (event.key === "ArrowLeft" && ks.canPrev && ks.activeIndex != null) {
          event.preventDefault();
          ks.navigateQueue(ks.activeIndex - 1);
          return;
        }
        if (event.key === "ArrowRight" && ks.canNext && ks.activeIndex != null) {
          event.preventDefault();
          ks.navigateQueue(ks.activeIndex + 1);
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
        showToast(t("Restored from Recycle Bin", "已从回收站还原"));
      } else {
        await api.excludeAsset(target.assetId);
        setIsExcluded(true);
        showToast(t("Moved to Recycle Bin", "已移入回收站"));
      }
      onAssetChanged?.();
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePermanentDelete() {
    if (actionBusy) return;
    const ok = window.confirm(
      t(
        "Permanently delete this item from CineVec (metadata, vectors, and previews)? External source files are untouched.",
        "确定要彻底删除该条目吗？（将清除索引、向量与平台预览；外部网盘/本地原文件不会被删。）",
      ),
    );
    if (!ok) return;
    setActionBusy(true);
    try {
      await api.deleteAsset(target.assetId);
      onAssetChanged?.();
      handleClose();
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
        title: bmLabel.trim() || `Clip @ ${fmtTime(tSec) || "00:00"}`,
      });
      setBookmarks((prev) => [...prev, created].sort((a, b) => a.start_seconds - b.start_seconds));
      setBmLabel("");
      showToast(t("Clip bookmarked", "已添加片段标记"));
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
        setResolveFailed(false);
      } else if (res.external_url) {
        setResolveFailed(true);
        window.open(res.external_url, "_blank", "noopener,noreferrer");
      } else {
        setResolveFailed(true);
        showToast(t("Unable to resolve direct play URL", "未能获取直连播放地址"));
      }
    } catch {
      setResolveFailed(true);
      showToast(t("Direct play unavailable — try Open Source", "直连播放失败，可尝试「打开源位置」"));
    } finally {
      setResolveBusy(false);
    }
  }

  async function handleCopyPlayLink() {
    const link = resolvedPlayUrl || target.sourceUrl || "";
    if (!link) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        const ta = document.createElement("textarea");
        ta.value = link;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast(t("Link copied", "已复制链接"));
    } catch {
      showToast(t("Copy failed", "复制失败"));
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
    setVolume(el.volume);
    setMuted(el.muted);
    setIsPlaying(!el.paused);
    if (el.duration && Number.isFinite(el.duration)) {
      setVideoDur(el.duration);
    }
    if (target.startSeconds != null && target.startSeconds > 0 && Number.isFinite(target.startSeconds)) {
      el.currentTime = target.startSeconds;
      setCurrentTime(target.startSeconds);
    }
  }

  function togglePlayPause() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  }

  function toggleMute() {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  }

  function changeVolume(nextVol: number) {
    const el = videoRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, nextVol));
    el.volume = clamped;
    el.muted = clamped === 0;
    setVolume(clamped);
    setMuted(el.muted);
  }

  function scrubberClientXToPct(clientX: number) {
    const node = scrubberRef.current;
    if (!node) return 0;
    const box = node.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - box.left) / Math.max(box.width, 1)));
  }

  function nearestTimelineLocator(sec: number): string | null {
    if (!timelineItems.length) return coverUrl;
    const best = timelineItems.reduce((acc, item) =>
      Math.abs(item.timeSeconds - sec) < Math.abs(acc.timeSeconds - sec) ? item : acc,
    );
    return authorizedMediaUrl(best.locator);
  }

  async function handleSaveTitle() {
    const cleaned = titleDraft.trim();
    setTitleEditing(false);
    if (!cleaned || cleaned === target.title) {
      setTitleDraft(target.title);
      return;
    }
    try {
      const updated = await api.updateAsset(target.assetId, { display_name: cleaned });
      setTitleDraft(updated.display_name || cleaned);
      onAssetChanged?.();
      showToast(t("Title updated", "标题已更新"));
    } catch {
      setTitleDraft(target.title);
    }
  }

  async function handleSaveSourceUrl() {
    const cleaned = sourceUrlDraft.trim();
    if (cleaned === (target.sourceUrl ?? "")) return;
    try {
      await api.updateAsset(target.assetId, { source_url: cleaned });
      onAssetChanged?.();
      showToast(t("Source URL updated", "来源链接已更新"));
    } catch {
      // ignore
    }
  }

  async function handleSetRating(nextRating: number) {
    const val = rating === nextRating ? 0 : nextRating;
    setRating(val);
    try {
      await api.updateAsset(target.assetId, { rating: val });
      onAssetChanged?.();
    } catch {
      // ignore
    }
  }

  async function handleApplyLastMeta() {
    if (!lastCopiedMeta) return;
    try {
      if (lastCopiedMeta.series) {
        await api.updateAsset(target.assetId, { series: lastCopiedMeta.series });
        setSeriesDraft(lastCopiedMeta.series);
      }
      for (const tg of lastCopiedMeta.tags || []) {
        if (!tags.includes(tg)) {
          const res = await api.addTag(target.assetId, tg);
          setTags(res.items || []);
        }
      }
      onAssetChanged?.();
      showToast(t("Applied previous metadata", "已套用上一条系列与标签"));
    } catch {
      // ignore
    }
  }

  async function handleSaveDescription() {
    if (descBusy) return;
    setDescBusy(true);
    setDescNotice(null);
    try {
      const updated = await api.updateAsset(target.assetId, { description });
      setDescription(updated.description ?? description);
      setDescDirty(false);
      setDescNotice(t("Saved · Plot index updated", "已保存 · 已更新剧情索引"));
      onAssetChanged?.();
    } catch {
      setDescNotice(t("Save failed", "保存失败"));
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
    } catch {
      setMetaNotice(t("Save failed", "保存失败"));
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
      setMetaNotice(t("Updated · Plot index refreshed", "已更新 · 已同步剧情索引"));
      onAssetChanged?.();
    } catch {
      setMetaNotice(t("Save failed", "保存失败"));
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
    } catch {
      setMetaNotice(t("Save failed", "保存失败"));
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
  const canTryDirectResolve = target.kind === "video" && Boolean(target.sourceUrl) && !resolveFailed;
  const fallbackReason =
    noOriginalStored && !resolvedPlayUrl
      ? t("Space-saver mode: original file stays in your external cloud drive.", "省空间模式：原文件保存在外部网盘中")
      : mediaError
        ? t("Browser cannot play this format directly, or access is restricted (original file is safe).", "浏览器无法直接播放该格式，或网盘限制了直接访问（原文件完好）")
        : t("Original file is not stored locally — showing cover preview.", "原文件不在本地，正在显示封面预览");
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
        transition={{ duration: 0.24, ease: EASE }}
        onClick={handleClose}
      >
        <div
          ref={shellRef}
          role="dialog"
          aria-modal="true"
          aria-label={target.title}
          className={`screening-shell${inspectorOpen ? " inspector-open" : " inspector-closed"}${theaterMode ? " is-theater" : ""}`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* 顶部导演栏（剧场模式下悬停顶部自动浮出） */}
          <header className="screening-topbar">
            <div className="screening-title-group">
              {historyStack.length > 0 ? (
                <button
                  type="button"
                  className="screening-action-btn"
                  onClick={popHistory}
                  title={t("Back to previous (Alt+←)", "返回上一条 (Alt+←)")}
                >
                  <CaretLeft size={14} weight="bold" />
                  <span>{t("Back", "返回")}</span>
                </button>
              ) : null}
              <span className="screening-badge">
                {target.kind === "video" ? <FilmStrip size={13} /> : <ImageSquare size={13} />}
                {target.kind === "video" ? (durLabel ? `VIDEO · ${durLabel}` : "VIDEO") : "IMAGE"}
              </span>
              {titleEditing ? (
                <input
                  className="input"
                  style={{ height: 30, minWidth: 220, fontSize: 13, padding: "0 10px" }}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void handleSaveTitle()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleSaveTitle();
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      setTitleDraft(target.title);
                      setTitleEditing(false);
                    }
                  }}
                  autoFocus
                />
              ) : (
                <h2
                  className="screening-title"
                  title={t("Click to rename", "点击重命名")}
                  style={{ cursor: "pointer" }}
                  onClick={() => setTitleEditing(true)}
                >
                  {titleDraft || target.title}
                </h2>
              )}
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
              {target.sourceUrl ? (
                <a
                  className="screening-action-btn screening-source-shortcut screening-desktop-only"
                  href={target.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={t("Open original source location", "打开原始来源位置")}
                >
                  <span>{t("Open Source", "打开源位置")}</span>
                  <ArrowUpRight size={13} />
                </a>
              ) : null}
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
              {target.kind === "video" ? (
                <button
                  type="button"
                  className={`screening-action-btn screening-desktop-only${bmDrawerOpen ? " active" : ""}`}
                  onClick={() => setBmDrawerOpen((v) => !v)}
                  title={t("Bookmark timestamp (M)", "标记片段 (M)")}
                >
                  <BookmarkSimple size={14} />
                  <span>{t("Mark", "标记片段")}</span>
                </button>
              ) : null}
              {onSearchSimilar ? (
                <button
                  type="button"
                  className="screening-action-btn primary screening-desktop-only"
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
                className={`screening-action-btn screening-desktop-only${theaterMode ? " active" : ""}`}
                onClick={() => setTheaterMode((v) => !v)}
                title={t("Theater mode (T)", "影院模式 (T)")}
              >
                <span>{t("Theater", "影院模式")}</span>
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
              {isExcluded ? (
                <>
                  <button
                    type="button"
                    className="screening-action-btn screening-desktop-only"
                    disabled={actionBusy}
                    onClick={() => void handleExcludeOrRestore()}
                    title={t("Restore from Recycle Bin", "从回收站还原")}
                  >
                    <ArrowCounterClockwise size={14} />
                    <span>{t("Restore", "还原")}</span>
                  </button>
                  <button
                    type="button"
                    className="screening-action-btn danger screening-desktop-only"
                    disabled={actionBusy}
                    onClick={() => void handlePermanentDelete()}
                    title={t("Permanently Delete", "彻底删除")}
                  >
                    <Trash size={14} />
                    <span>{t("Delete Forever", "彻底删除")}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="screening-action-btn danger screening-desktop-only"
                  disabled={actionBusy}
                  onClick={() => void handleExcludeOrRestore()}
                  title={t("Move to Recycle Bin", "移入回收站")}
                >
                  <Trash size={14} />
                  <span>{t("Delete", "删除")}</span>
                </button>
              )}
              <div
                className={`screening-more-wrap${!(showVideo || timelineItems.length > 1 || vaultUnlocked) ? " screening-mobile-only" : ""}`}
                ref={moreMenuRef}
              >
                <button
                  type="button"
                  className={`screening-action-btn${moreMenuOpen ? " active" : ""}`}
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  aria-label={t("More actions", "更多操作")}
                  title={t("More actions", "更多操作")}
                >
                  <DotsThree size={16} weight="bold" />
                </button>
                {moreMenuOpen ? (
                  <div className="screening-more-menu" role="menu">
                    {onSearchSimilar ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="screening-more-item screening-mobile-only"
                        disabled={similarBusy}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void handleSearchSimilar();
                        }}
                      >
                        <MagnifyingGlass size={14} weight="bold" />
                        <span>{similarBusy ? t("Sampling...", "采样中...") : t("Find Similar", "搜相似")}</span>
                      </button>
                    ) : null}
                    {target.kind === "video" ? (
                      <button
                        type="button"
                        role="menuitem"
                        className={`screening-more-item screening-mobile-only${bmDrawerOpen ? " active" : ""}`}
                        onClick={() => {
                          setBmDrawerOpen((v) => !v);
                          setMoreMenuOpen(false);
                        }}
                      >
                        <BookmarkSimple size={14} />
                        <span>{t("Mark Clip", "标记片段")}</span>
                      </button>
                    ) : null}
                    {target.sourceUrl ? (
                      <a
                        role="menuitem"
                        className="screening-more-item screening-mobile-only"
                        href={target.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setMoreMenuOpen(false)}
                        style={{ textDecoration: "none" }}
                      >
                        <ArrowUpRight size={14} />
                        <span>{t("Open Source", "打开源位置")}</span>
                      </a>
                    ) : null}
                    {showVideo && hasQueue ? (
                      <button
                        type="button"
                        role="menuitem"
                        className={`screening-more-item${autoNext ? " active" : ""}`}
                        onClick={() => {
                          setAutoNext((v) => !v);
                          setMoreMenuOpen(false);
                        }}
                      >
                        <Repeat size={14} />
                        <span>{t("Auto-Next", "自动连播")}</span>
                      </button>
                    ) : null}
                    {showVideo ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="screening-more-item"
                          disabled={frameBusy}
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void handleSaveFramePng();
                          }}
                        >
                          <Camera size={14} />
                          <span>{t("Save Frame PNG", "截取当前帧 PNG")}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="screening-more-item"
                          disabled={frameBusy || coverBusy}
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void handleSetFrameAsCover();
                          }}
                        >
                          <ImageSquare size={14} />
                          <span>{t("Set Frame as Cover", "当前帧设为封面")}</span>
                        </button>
                      </>
                    ) : null}
                    {timelineItems.length > 1 ? (
                      <button
                        type="button"
                        role="menuitem"
                        className={`screening-more-item${contactSheetOpen ? " active" : ""}`}
                        onClick={() => {
                          setContactSheetOpen((v) => !v);
                          setMoreMenuOpen(false);
                        }}
                      >
                        <FilmStrip size={14} />
                        <span>{contactSheetOpen ? t("Strip View", "时间轴") : t("Contact Sheet", "分镜一览")}</span>
                      </button>
                    ) : null}
                    {vaultUnlocked ? (
                      <button
                        type="button"
                        role="menuitem"
                        className={`screening-more-item${isPrivate ? " active" : ""}`}
                        disabled={actionBusy}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void handleTogglePrivate();
                        }}
                      >
                        {isPrivate ? <Lock size={14} weight="fill" /> : <LockOpen size={14} />}
                        <span>{isPrivate ? t("Remove Protection", "移出私密空间") : t("Move to Protected", "移入私密空间")}</span>
                      </button>
                    ) : null}
                    {isExcluded ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="screening-more-item screening-mobile-only"
                          disabled={actionBusy}
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void handleExcludeOrRestore();
                          }}
                        >
                          <ArrowCounterClockwise size={14} />
                          <span>{t("Restore", "还原")}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="screening-more-item danger screening-mobile-only"
                          disabled={actionBusy}
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void handlePermanentDelete();
                          }}
                        >
                          <Trash size={14} />
                          <span>{t("Delete Forever", "彻底删除")}</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="screening-more-item danger screening-mobile-only"
                        disabled={actionBusy}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void handleExcludeOrRestore();
                        }}
                      >
                        <Trash size={14} />
                        <span>{t("Delete", "删除")}</span>
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
              <button type="button" className="screening-close-btn state" onClick={handleClose} aria-label={t("Close Screening Room", "关闭")}>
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
                {ghostPosterUrl && target.assetId === initialTarget.assetId ? (
                  <img
                    ref={ghostRef}
                    src={authorizedMediaUrl(ghostPosterUrl)}
                    alt=""
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      borderRadius: 14,
                      pointerEvents: "none",
                      zIndex: 12,
                      opacity: initialTarget.fromBox ? 1 : 0,
                    }}
                  />
                ) : null}
                {/* 左右无缝切换按钮 */}
                {canPrev && onSelectIndex && activeIndex != null ? (
                  <button
                    type="button"
                    className="screening-nav-arrow prev"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateQueue(activeIndex - 1);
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
                      navigateQueue(activeIndex + 1);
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
                    autoPlay
                    playsInline
                    onClick={togglePlayPause}
                    onDoubleClick={toggleFullscreen}
                    onLoadedMetadata={handleVideoLoaded}
                    onDurationChange={() => {
                      const el = videoRef.current;
                      if (el && el.duration && Number.isFinite(el.duration)) setVideoDur(el.duration);
                    }}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onProgress={() => {
                      const el = videoRef.current;
                      if (!el || !el.duration || !el.buffered.length) return;
                      try {
                        const end = el.buffered.end(el.buffered.length - 1);
                        setBufferedPct(Math.min(100, (end / el.duration) * 100));
                      } catch {
                        // ignore
                      }
                    }}
                    onVolumeChange={() => {
                      const el = videoRef.current;
                      if (!el) return;
                      setVolume(el.volume);
                      setMuted(el.muted);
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
                      setCurrentTime(el.currentTime);
                      if (loopA != null && loopB != null && loopB > loopA && el.currentTime >= loopB) {
                        el.currentTime = loopA;
                      }
                      const nowMs = Date.now();
                      if (nowMs - lastProgressSentRef.current > 10000 && el.currentTime > 3) {
                        lastProgressSentRef.current = nowMs;
                        reportProgress(el.currentTime);
                      }
                    }}
                    onEnded={() => {
                      setIsPlaying(false);
                      if (autoNext && canNext && activeIndex != null) {
                        navigateQueue(activeIndex + 1);
                      }
                    }}
                    onError={() => {
                      setMediaError(true);
                      if (resolvedPlayUrl) setResolveFailed(true);
                    }}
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
                      onError={() => {
                      setMediaError(true);
                      if (resolvedPlayUrl) setResolveFailed(true);
                    }}
                    />
                  </>
                ) : coverUrl ? (
                  <div className="screening-fallback-wrap">
                    <img
                      className="screening-media screening-fallback-bg screening-zoom-img"
                      style={target.kind === "image" ? { transform: imgTransform } : undefined}
                      src={coverUrl}
                      alt={target.title}
                    />
                    <div
                      className={`screening-fallback-card${target.kind === "image" ? " is-image" : ""}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <p className="screening-fallback-reason">{fallbackReason}</p>
                      {target.sourceUrl || resolvedPlayUrl ? (
                        <div className="screening-fallback-actions">
                          {canTryDirectResolve ? (
                            <button
                              type="button"
                              className="screening-action-btn screening-fallback-primary"
                              disabled={resolveBusy}
                              onClick={() => void handleResolvePlay()}
                            >
                              {resolveBusy ? <SpinnerGap size={14} className="spin" /> : <Play size={14} weight="fill" />}
                              <span>{resolveBusy ? t("Resolving...", "解析中...") : t("Try Direct Play", "尝试直连播放")}</span>
                            </button>
                          ) : target.sourceUrl ? (
                            <a
                              className="screening-action-btn screening-fallback-primary"
                              href={target.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <span>{t("Open Source", "打开源位置观看")}</span>
                              <ArrowUpRight size={14} />
                            </a>
                          ) : null}
                          {canTryDirectResolve && target.sourceUrl ? (
                            <a
                              className="screening-action-btn"
                              href={target.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <span>{t("Open Source", "打开源位置")}</span>
                              <ArrowUpRight size={14} />
                            </a>
                          ) : null}
                          {resolvedPlayUrl || target.sourceUrl ? (
                            <button
                              type="button"
                              className="screening-action-btn"
                              onClick={() => void handleCopyPlayLink()}
                            >
                              <Copy size={14} />
                              <span>{t("Copy Play Link", "复制播放链接")}</span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="screening-empty-media">
                    {target.kind === "video" ? <FilmStrip size={42} /> : <ImageSquare size={42} />}
                    <p>{t("No preview frame available", "暂无可用画面预览")}</p>
                    {target.sourceUrl || resolvedPlayUrl ? (
                      <div className="screening-fallback-card is-static" onClick={(e) => e.stopPropagation()}>
                        <p className="screening-fallback-reason">{fallbackReason}</p>
                        <div className="screening-fallback-actions">
                          {canTryDirectResolve ? (
                            <button
                              type="button"
                              className="screening-action-btn screening-fallback-primary"
                              disabled={resolveBusy}
                              onClick={() => void handleResolvePlay()}
                            >
                              {resolveBusy ? <SpinnerGap size={14} className="spin" /> : <Play size={14} weight="fill" />}
                              <span>{resolveBusy ? t("Resolving...", "解析中...") : t("Try Direct Play", "尝试直连播放")}</span>
                            </button>
                          ) : target.sourceUrl ? (
                            <a
                              className="screening-action-btn screening-fallback-primary"
                              href={target.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <span>{t("Open Source", "打开源位置观看")}</span>
                              <ArrowUpRight size={14} />
                            </a>
                          ) : null}
                          {canTryDirectResolve && target.sourceUrl ? (
                            <a
                              className="screening-action-btn"
                              href={target.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <span>{t("Open Source", "打开源位置")}</span>
                              <ArrowUpRight size={14} />
                            </a>
                          ) : null}
                          <button
                            type="button"
                            className="screening-action-btn"
                            onClick={() => void handleCopyPlayLink()}
                          >
                            <Copy size={14} />
                            <span>{t("Copy Play Link", "复制播放链接")}</span>
                          </button>
                        </div>
                      </div>
                    ) : null}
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

              {/* 自定义暗金影院播放器控制条 + 进度条雪碧图悬停 */}
              {showVideo ? (
                <div className="screening-player-bar" onClick={(e) => e.stopPropagation()}>
                  {videoDur > 0 ? (
                    <div
                      ref={scrubberRef}
                      className="screening-scrubber"
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setScrubberDragging(true);
                        const pct = scrubberClientXToPct(e.clientX);
                        const sec = pct * videoDur;
                        setCurrentTime(sec);
                        jumpToTime(sec);
                      }}
                      onPointerMove={(e) => {
                        const pct = scrubberClientXToPct(e.clientX);
                        const sec = pct * videoDur;
                        const tileIdx = Math.min(11, Math.max(0, Math.floor(pct * 12)));
                        setTlHover({ pct: pct * 100, sec, tileIdx });
                        if (scrubberDragging) {
                          setCurrentTime(sec);
                          if (videoRef.current) videoRef.current.currentTime = sec;
                        }
                      }}
                      onPointerUp={(e) => {
                        if (scrubberDragging) {
                          setScrubberDragging(false);
                          try {
                            e.currentTarget.releasePointerCapture(e.pointerId);
                          } catch {
                            // ignore
                          }
                        }
                      }}
                      onMouseLeave={() => {
                        if (!scrubberDragging) setTlHover(null);
                      }}
                      title={t("Drag or click to seek · Press H for next hit frame", "悬停预览画面 · 点击或拖拽跳播 · 按 H 跳下一命中点")}
                    >
                      <div className="screening-scrubber-track">
                        <div className="screening-scrubber-buf" style={{ width: `${bufferedPct}%` }} />
                        <div
                          className="screening-scrubber-fill"
                          style={{ width: `${Math.min(100, Math.max(0, (currentTime / videoDur) * 100))}%` }}
                        />
                        {(target.previews || []).map((p, idx) => {
                          if (p.time_seconds == null) return null;
                          const leftPct = Math.min(99, Math.max(1, (p.time_seconds / videoDur) * 100));
                          return <span key={`tl-hit-${idx}`} className="screening-tl-tick is-hit" style={{ left: `${leftPct}%` }} />;
                        })}
                        {bookmarks.map((bm) => {
                          const leftPct = Math.min(99, Math.max(1, (bm.start_seconds / videoDur) * 100));
                          return <span key={`tl-bm-${bm.id}`} className="screening-tl-tick is-bm" style={{ left: `${leftPct}%` }} />;
                        })}
                      </div>
                      <span
                        className="screening-scrubber-thumb"
                        style={{ left: `${Math.min(100, Math.max(0, (currentTime / videoDur) * 100))}%` }}
                      />
                      {tlHover ? (
                        <div className="screening-tl-preview" style={{ left: `${Math.min(90, Math.max(10, tlHover.pct))}%` }}>
                          {storyboardOk === true ? (
                            <div
                              className="screening-tl-preview-thumb"
                              style={{
                                backgroundImage: `url(${authorizedMediaUrl(`/api/assets/${target.assetId}/storyboard`)})`,
                                backgroundSize: "400% 300%",
                                backgroundPosition: `${((tlHover.tileIdx % 4) / 3) * 100}% ${(Math.floor(tlHover.tileIdx / 4) / 2) * 100}%`,
                              }}
                            />
                          ) : (
                            <img
                              className="screening-tl-preview-thumb"
                              style={{ objectFit: "cover", display: "block" }}
                              src={nearestTimelineLocator(tlHover.sec) || ""}
                              alt=""
                            />
                          )}
                          <span className="screening-tl-preview-tc">{fmtTime(tlHover.sec)}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="screening-controls-row">
                    <div className="screening-controls-left">
                      <button
                        type="button"
                        className="screening-ctrl-btn"
                        onClick={togglePlayPause}
                        title={isPlaying ? t("Pause (K / Space)", "暂停 (K / 空格)") : t("Play (K / Space)", "播放 (K / 空格)")}
                      >
                        {isPlaying ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
                      </button>
                      <span className="screening-ctrl-time">
                        {fmtTime(currentTime) || "00:00.0"} / {fmtTime(videoDur) || "00:00.0"}
                      </span>
                    </div>
                    <div className="screening-controls-right">
                      <button
                        type="button"
                        className="screening-ctrl-btn"
                        onClick={toggleMute}
                        title={muted ? t("Unmute", "取消静音") : t("Mute", "静音")}
                      >
                        {muted || volume === 0 ? <SpeakerSlash size={15} /> : <SpeakerHigh size={15} />}
                      </button>
                      <input
                        type="range"
                        className="screening-vol-slider"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => changeVolume(Number(e.target.value))}
                        aria-label={t("Volume", "音量")}
                      />
                      <button
                        type="button"
                        className="screening-ctrl-btn text"
                        onClick={() => stepRate(1)}
                        title={t("Playback speed (< / >)", "切换倍速 (< / >)")}
                      >
                        {playbackRate}x
                      </button>
                      {document.pictureInPictureEnabled ? (
                        <button
                          type="button"
                          className="screening-ctrl-btn"
                          onClick={() => void togglePiP()}
                          title={t("Picture-in-Picture", "画中画 (PiP)")}
                        >
                          <PictureInPicture size={15} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="screening-ctrl-btn"
                        onClick={toggleFullscreen}
                        title={t("Fullscreen (F)", "全屏 (F)")}
                      >
                        <CornersOut size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* 片段书签 & A-B 循环条（仅在有书签/A-B循环/用户点开存片段时显示） */}
              {target.kind === "video" && (bookmarks.length > 0 || loopA != null || loopB != null || bmDrawerOpen) ? (
                <div className="screening-bookmarks-bar">
                  <div className="screening-strip-head">
                    <span>
                      <BookmarkSimple size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                      {t(`CLIP MARKS · ${bookmarks.length}`, `片段书签 · ${bookmarks.length}`)}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <input
                        className="input"
                        style={{ height: 24, width: 150, fontSize: 11, padding: "0 8px" }}
                        value={bmLabel}
                        onChange={(e) => setBmLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleQuickBookmark();
                          }
                        }}
                        placeholder={t("Clip title (Enter to save)", "片段名称（回车即存）")}
                      />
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
                      <span className="screening-kbd-hint">{t("J/K/L · H Next Hit · I/O A-B · M Mark", "J/K/L 播控 · H 下一命中 · I/O 循环 · M 标记")}</span>
                    </div>
                  </div>
                  {bookmarks.length > 0 ? (
                    <div className="screening-bookmarks-list">
                      {bookmarks.map((bm) => (
                        <span key={bm.id} className="screening-bm-chip">
                          <button type="button" onClick={() => jumpToTime(bm.start_seconds)}>
                            <Play size={10} weight="fill" />
                            <span>{fmtTime(bm.start_seconds)}</span>
                            <em>{bm.title || bm.label}</em>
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
                  ) : null}
                </div>
              ) : null}

              {/* 视频关键帧缩略图时间轨 / 全帧接触表 */}
              {timelineItems.length > 1 ? (
                <div className="screening-filmstrip">
                  <div className="screening-strip-head">
                    <span>{t(`KEYFRAME TIMELINE · ${timelineItems.length} FRAMES`, `关键帧时间轨 · ${timelineItems.length} 帧`)}</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <button
                        type="button"
                        className="inspector-mini-btn"
                        onClick={() => setContactSheetOpen((v) => !v)}
                      >
                        {contactSheetOpen ? t("Strip View", "时间轴") : t("Contact Sheet", "分镜一览")}
                      </button>
                      <span className="screening-kbd-hint">{t("Click a frame to seek directly · D Details · T Theater", "点击帧跳转 · D 详情 · T 剧场")}</span>
                    </div>
                  </div>
                  <div className={contactSheetOpen ? "screening-contact-sheet" : "screening-strip-track"}>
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

            {/* MD3 1:1 右侧详情抽屉（复刻 md3-demo/src/pages/ScreeningRoom.tsx） */}
            <aside ref={inspectorRef} className="screening-inspector" aria-hidden={!inspectorOpen}>
              {/* 1. 眉标 + 可编辑衬线标题 + 五星评分 */}
              <div className="rise" style={{ ["--i" as string]: 7 }}>
                <div className="md3-drawer-top">
                  <p className="eyebrow" style={{ margin: 0 }}>
                    {target.storeOriginal === false ? t("External", "外部来源") : t("Archive", "资料库")} ·{" "}
                    {target.kind === "video" ? t("Film", "影片") : t("Still", "剧照")}
                  </p>
                  <button
                    type="button"
                    className="screening-inspector-close state"
                    onClick={toggleInspector}
                    aria-label={t("Close inspector", "收起详情")}
                  >
                    <X size={13} />
                  </button>
                </div>

                <input
                  value={titleDraft}
                  aria-label={t("Title", "标题")}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void handleSaveTitle()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  className="md3-drawer-title"
                />

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div className="md3-drawer-stars" role="group" aria-label={t("Star rating", "星级评分")}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-label={`${n} ★`}
                        className={`state md3-drawer-star${rating >= n ? " is-on" : ""}`}
                        onClick={() => void handleSetRating(n)}
                      >
                        <Star size={14} weight={rating >= n ? "fill" : "regular"} />
                      </button>
                    ))}
                  </div>
                  {lastCopiedMeta && (lastCopiedMeta.series || (lastCopiedMeta.tags && lastCopiedMeta.tags.length > 0)) ? (
                    <button
                      type="button"
                      className="inspector-mini-btn state"
                      onClick={() => void handleApplyLastMeta()}
                      title={t("Apply series & tags from previous item", "套用上一条的系列与标签")}
                    >
                      <span>{t("Copy Prev", "复用上一条")}</span>
                    </button>
                  ) : null}
                </div>
                {metaNotice ? (
                  <p style={{ margin: "6px 0 0", fontSize: 11, color: "var(--color-gold)" }}>{metaNotice}</p>
                ) : null}
              </div>

              {/* 2. 点击即编辑剧情简介 */}
              <div className="rise" style={{ marginTop: 20, ["--i" as string]: 8 }}>
                {target.plotExcerpt ? (
                  <blockquote className="inspector-quote" style={{ marginBottom: 10 }}>
                    <span className="quote-badge">{t("Matched Plot Excerpt", "命中的剧情摘要")}</span>
                    <p>“{target.plotExcerpt}”</p>
                  </blockquote>
                ) : null}
                {plotEditing ? (
                  <div className="fade">
                    <textarea
                      autoFocus
                      rows={4}
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        setDescDirty(true);
                        setDescNotice(null);
                      }}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                          e.preventDefault();
                          setPlotEditing(false);
                          void handleSaveDescription();
                        }
                      }}
                      placeholder={t("Add plot synopsis…", "补充剧情或画面简介…")}
                      className="md3-drawer-textarea"
                    />
                    <div style={{ marginTop: 8, display: "flex", justifyContent: "flex-end", gap: 6 }}>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          setPlotEditing(false);
                          setDescription(target.description ?? "");
                          setDescDirty(false);
                        }}
                      >
                        {t("Cancel", "取消")}
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={descBusy}
                        onClick={() => {
                          setPlotEditing(false);
                          void handleSaveDescription();
                        }}
                      >
                        {descBusy ? t("Saving…", "保存中…") : t("Save & Reindex", "保存并重建索引")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPlotEditing(true)}
                    title={t("Click to edit synopsis", "点击编辑简介")}
                    className="state md3-drawer-plot-btn"
                  >
                    <span>
                      {description.trim() || t("Click to add synopsis or director notes…", "点击补充剧情简介或拍摄备注…")}
                    </span>
                    <span className="md3-plot-edit-ic" aria-hidden="true">
                      <PencilSimple size={12} />
                    </span>
                  </button>
                )}
                <Collapse open={descBusy}>
                  <div style={{ paddingTop: 10 }}>
                    <p style={{ margin: "0 0 6px", fontSize: 11, color: "var(--color-gold)" }}>
                      {t("Updating semantic index…", "正在更新语义索引…")}
                    </p>
                    <Md3Bar value={0.65} />
                  </div>
                </Collapse>
                {descNotice && !descBusy ? (
                  <p style={{ margin: "6px 0 0", fontSize: 11, color: "var(--color-gold)" }}>{descNotice}</p>
                ) : null}
              </div>

              {/* 3. 极简细线标签行 + 行内 + 标签输入 */}
              <div className="rise md3-drawer-tags" style={{ ["--i" as string]: 9 }}>
                {tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    disabled={tagBusy}
                    title={t(`Remove tag ${tag}`, `移除标签 ${tag}`)}
                    onClick={() => void handleRemoveTag(tag)}
                    className="state md3-drawer-tag"
                  >
                    <span>{tag}</span>
                    <span className="md3-drawer-tag-x">×</span>
                  </button>
                ))}
                <form
                  onSubmit={(e) => void handleAddTag(e)}
                  style={{ display: "inline-flex", alignItems: "center" }}
                >
                  <input
                    list="cinevec-popular-tags"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder={t("+ Tag", "+ 标签")}
                    disabled={tagBusy}
                    className="md3-drawer-tag-input"
                  />
                  <datalist id="cinevec-popular-tags">
                    {popularTags.map((pt) => (
                      <option key={pt.tag} value={pt.tag} />
                    ))}
                  </datalist>
                </form>
                {popularTags.length > 0 ? (
                  <button
                    type="button"
                    className="inspector-mini-btn state"
                    onClick={() => setShowPopularTags((v) => !v)}
                    style={{ marginLeft: "auto" }}
                  >
                    {showPopularTags ? t("Hide", "收起") : t("Quick", "常用")}
                  </button>
                ) : null}
              </div>
              <Collapse open={showPopularTags && popularTags.length > 0}>
                <div className="inspector-quick-tags" style={{ paddingTop: 8 }}>
                  {popularTags
                    .filter((pt) => !tags.includes(pt.tag))
                    .slice(0, 8)
                    .map((pt) => (
                      <button
                        type="button"
                        key={pt.tag}
                        className="state md3-drawer-tag"
                        onClick={() => void handleAddTag(undefined, pt.tag)}
                      >
                        + {pt.tag}
                      </button>
                    ))}
                </div>
              </Collapse>

              {/* 4. 系列 / 合集 极简两列定义列表 */}
              <dl className="rise md3-drawer-dl" style={{ ["--i" as string]: 10 }}>
                <dt>{t("Series", "系列")}</dt>
                <dd>
                  {seriesEditing ? (
                    <form
                      onSubmit={(e) => void handleSaveSeries(e)}
                      style={{ display: "flex", alignItems: "center", gap: 6 }}
                    >
                      <input
                        value={seriesDraft}
                        onChange={(e) => setSeriesDraft(e.target.value)}
                        onBlur={() => void handleSaveSeries()}
                        placeholder={t("Series name…", "输入系列名称…")}
                        disabled={seriesBusy}
                        autoFocus
                        className="input"
                        style={{ padding: "2px 0", fontSize: 13 }}
                      />
                    </form>
                  ) : (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {seriesDraft ? (
                        <Link
                          to={`/library?series=${encodeURIComponent(seriesDraft)}`}
                          onClick={handleClose}
                          style={{ color: "var(--color-ink)", textDecoration: "none" }}
                        >
                          {seriesDraft}
                        </Link>
                      ) : (
                        <span style={{ color: "var(--color-faint)" }}>—</span>
                      )}
                      <button
                        type="button"
                        className="inspector-mini-btn state"
                        onClick={() => setSeriesEditing(true)}
                        title={t("Edit series", "编辑系列")}
                      >
                        <PencilSimple size={11} />
                      </button>
                    </div>
                  )}
                </dd>

                <dt>{t("Collection", "合集")}</dt>
                <dd>
                  {collections.filter((c) => assetColIds.includes(c.id)).length > 0 ? (
                    <span>
                      {collections
                        .filter((c) => assetColIds.includes(c.id))
                        .map((c) => c.name)
                        .join(" · ")}
                    </span>
                  ) : (
                    <span style={{ color: "var(--color-faint)" }}>—</span>
                  )}
                </dd>

                {target.score != null ? (
                  <>
                    <dt>{t("Match", "匹配度")}</dt>
                    <dd>
                      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                        <span className="tc" style={{ color: "var(--color-gold)", fontSize: 12 }}>
                          {target.score.toFixed(4)}
                        </span>
                        <span style={{ fontSize: 11, color: "var(--color-faint)" }}>
                          {(hitMethodMap[target.hitSource || ""] &&
                            t(hitMethodMap[target.hitSource || ""][0], hitMethodMap[target.hitSource || ""][1])) ||
                            target.hitSource ||
                            t("Vector", "向量")}
                        </span>
                      </div>
                      <Md3Bar value={Math.max(0.04, Math.min(1, target.score))} className="mt-1" />
                    </dd>
                  </>
                ) : null}
              </dl>

              {/* 5. 细线折叠手风琴分组（1:1 对齐 md3-demo Group） */}
              <div className="rise" style={{ ["--i" as string]: 11 }}>
                <DrawerGroup
                  title={`${t("People", "出镜人物")} · ${assetPeople.length}`}
                  defaultOpen={assetPeople.length > 0}
                >
                  <div className="media md3-drawer-people">
                    {assetPeople.map((p) => (
                      <Link
                        key={p.id}
                        to={`/people?id=${p.id}`}
                        onClick={handleClose}
                        className="state md3-drawer-person"
                      >
                        {p.avatar_url ? (
                          <img src={authorizedMediaUrl(p.avatar_url)} alt={p.display_name} />
                        ) : (
                          <span className="md3-drawer-person-fallback">
                            <Users size={16} />
                          </span>
                        )}
                        <span>{p.display_name}</span>
                      </Link>
                    ))}
                    {assetPeople.length === 0 ? (
                      <p style={{ margin: 0, fontSize: 12, color: "var(--color-faint)" }}>
                        {t("No faces detected", "未检测到人脸")}
                      </p>
                    ) : null}
                  </div>
                </DrawerGroup>

                <DrawerGroup title={`${t("Collections", "所属合集")} · ${assetColIds.length}`}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                    {collections.map((c) => {
                      const active = assetColIds.includes(c.id);
                      return (
                        <button
                          type="button"
                          key={c.id}
                          className={`state md3-drawer-tag${active ? " is-active" : ""}`}
                          style={
                            active
                              ? { borderColor: "rgba(212, 168, 83, 0.55)", color: "var(--color-gold)" }
                              : undefined
                          }
                          onClick={() => void handleToggleCollection(c.id)}
                        >
                          {c.name} ({c.item_count})
                        </button>
                      );
                    })}
                  </div>
                  <form
                    onSubmit={(e) => void handleCreateCollection(e)}
                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                  >
                    <input
                      value={newColName}
                      onChange={(e) => setNewColName(e.target.value)}
                      placeholder={t("New collection name…", "新建合集名称…")}
                      className="input"
                      style={{ flex: 1, fontSize: 12, padding: "4px 0" }}
                    />
                    <button type="submit" className="btn ghost" disabled={!newColName.trim()} style={{ padding: "4px 10px" }}>
                      <Plus size={12} /> {t("Add", "新建")}
                    </button>
                  </form>
                </DrawerGroup>

                <DrawerGroup title={t("Custom Attributes & Source", "自定义属性与来源")}>
                  {Object.keys(attrsMap).length > 0 ? (
                    <div style={{ marginBottom: 8 }}>
                      {Object.entries(attrsMap).map(([k, v]) => (
                        <div key={k} className="md3-drawer-attr-row">
                          <span className="md3-drawer-attr-k" title={k}>{k}</span>
                          <span className="md3-drawer-attr-v" title={v}>{v}</span>
                          <button
                            type="button"
                            className="state"
                            style={{ border: 0, background: "transparent", color: "var(--color-faint)", padding: 2 }}
                            onClick={() => void handleRemoveAttribute(k)}
                            disabled={attrsBusy}
                            aria-label={t(`Remove ${k}`, `移除 ${k}`)}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    className="btn ghost"
                    style={{ padding: "4px 0", fontSize: 12 }}
                    onClick={() => setAttrAddOpen((v) => !v)}
                  >
                    <Plus size={12} /> {t("Add attribute", "添加属性")}
                  </button>

                  <Collapse open={attrAddOpen}>
                    <div style={{ display: "grid", gap: 8, paddingTop: 8 }}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {["code", "studio", "year", "resolution", "note"].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className="state md3-drawer-tag"
                            onClick={() => setAttrKeyInput(preset)}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => void handleAddAttribute(e)}
                        style={{ display: "flex", alignItems: "center", gap: 8 }}
                      >
                        <input
                          value={attrKeyInput}
                          onChange={(e) => setAttrKeyInput(e.target.value)}
                          placeholder={t("Key", "属性名")}
                          disabled={attrsBusy}
                          className="input"
                          style={{ width: 84, fontSize: 12, padding: "4px 0" }}
                        />
                        <input
                          value={attrValInput}
                          onChange={(e) => setAttrValInput(e.target.value)}
                          placeholder={t("Value", "属性值")}
                          disabled={attrsBusy}
                          className="input"
                          style={{ flex: 1, fontSize: 12, padding: "4px 0" }}
                        />
                        <button
                          type="submit"
                          className="btn ghost"
                          disabled={attrsBusy || !attrKeyInput.trim() || !attrValInput.trim()}
                          style={{ padding: "4px 8px" }}
                          aria-label={t("Add attribute", "添加属性")}
                        >
                          <Plus size={12} />
                        </button>
                      </form>
                    </div>
                  </Collapse>

                  <div style={{ marginTop: 12 }}>
                    <input
                      value={sourceUrlDraft}
                      onChange={(e) => setSourceUrlDraft(e.target.value)}
                      onBlur={() => void handleSaveSourceUrl()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleSaveSourceUrl();
                        }
                      }}
                      placeholder={t("Source URL (Enter to save)", "来源链接（回车或失焦保存）")}
                      className="input"
                      style={{ width: "100%", fontSize: 12, padding: "6px 0" }}
                    />
                    {sourceUrlDraft ? (
                      <a
                        className="inspector-source-link"
                        href={sourceUrlDraft}
                        target="_blank"
                        rel="noreferrer"
                        style={{ marginTop: 6 }}
                      >
                        <span>{t("Open source", "打开原址")}: {sourceUrlDraft}</span>
                        <ArrowUpRight size={12} />
                      </a>
                    ) : null}
                  </div>
                </DrawerGroup>

                <DrawerGroup title={t("Cover Image", "封面管理")}>
                  {videoCoverUrl ? (
                    <div className="inspector-cover-wrap" style={{ marginBottom: 10 }}>
                      <img className="inspector-cover-img" src={videoCoverUrl} alt={`${target.title} cover`} />
                    </div>
                  ) : (
                    <p style={{ margin: "0 0 8px", fontSize: 12, color: "var(--color-faint)" }}>
                      {t("No cover image", "暂无封面图")}
                    </p>
                  )}
                  <label className="btn state" style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      disabled={coverBusy}
                      onChange={(e) => void handleUploadCover(e)}
                    />
                    <Plus size={12} />
                    <span>{coverBusy ? t("Uploading…", "上传中…") : t("Replace Cover", "更换封面")}</span>
                  </label>
                </DrawerGroup>

                <DrawerGroup title={t("File Parameters", "文件参数")}>
                  <dl className="tc md3-drawer-specs">
                    <dt>{t("Asset ID", "文件 ID")}</dt>
                    <dd>{target.assetId.slice(0, 12)}</dd>
                    <dt>{t("Duration", "时长")}</dt>
                    <dd>{durLabel || "—"}</dd>
                    {target.objectKey ? (
                      <>
                        <dt>{t("Path", "路径")}</dt>
                        <dd>{target.objectKey}</dd>
                      </>
                    ) : null}
                    {target.modelId ? (
                      <>
                        <dt>{t("Model", "模型")}</dt>
                        <dd>{target.modelId}{target.dim ? ` (${target.dim}D)` : ""}</dd>
                      </>
                    ) : null}
                    {target.collection ? (
                      <>
                        <dt>{t("Index", "索引集")}</dt>
                        <dd>{target.collection}</dd>
                      </>
                    ) : null}
                  </dl>
                </DrawerGroup>

                {subtitleCues.length > 0 || target.subtitleExcerpt ? (
                  <DrawerGroup title={`${t("Subtitles", "字幕时间轴")}${subtitleCues.length ? ` · ${subtitleCues.length}` : ""}`}>
                    {target.subtitleExcerpt ? (
                      <blockquote className="inspector-quote" style={{ marginBottom: 10 }}>
                        “{target.subtitleExcerpt}”
                      </blockquote>
                    ) : null}
                    {subtitleCues.length > 0 ? (
                      <div className="inspector-cues">
                        {subtitleCues.map((cue) => (
                          <button
                            type="button"
                            key={`${cue.index}-${cue.start}`}
                            className="inspector-cue-item state"
                            onClick={() => jumpToTime(cue.start)}
                          >
                            <span className="cue-time tc">{fmtTime(cue.start)}</span>
                            <span className="cue-text">{cue.text}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </DrawerGroup>
                ) : null}

                {related.length > 0 ? (
                  <DrawerGroup title={`${t("Similar & Related", "相似推荐")} · ${related.length}`}>
                    <div className="md3-drawer-related">
                      {related.map((item) => {
                        const thumb = item.video_cover_locator || item.cover_locator || `/api/previews/${item.id}/frames/0`;
                        return (
                          <button
                            type="button"
                            key={item.id}
                            className="state md3-drawer-rel-card"
                            onClick={() => pushHistoryAndOpen(assetToQuickTarget(item))}
                            title={item.display_name || item.object_key}
                          >
                            <div className="md3-drawer-rel-thumb">
                              <img src={authorizedMediaUrl(thumb)} alt="" loading="lazy" />
                            </div>
                            <p className="md3-drawer-rel-title">
                              {item.display_name || item.object_key.split("/").pop()}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </DrawerGroup>
                ) : null}
              </div>
            </aside>
          </div>
        </div>
      </motion.div>
    </Portal>
  );
}
