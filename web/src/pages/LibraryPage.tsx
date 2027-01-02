import { AnimatePresence, motion } from "motion/react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowCounterClockwise,
  CaretDown,
  Check,
  CopySimple,
  FilmStrip,
  FunnelSimple,
  ImageSquare,
  Lock,
  MagnifyingGlass,
  Plus,
  SpinnerGap,
  Stack,
  Star,
  Tag,
  Trash,
  X,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../api";
import ScreeningRoom, { type ScreeningTarget } from "../cinema/ScreeningRoom";
import { usePrivacy } from "../PrivacyContext";
import { useI18n } from "../i18n";
import CinemaSelect from "../components/CinemaSelect";
import { ClipsWallPanel, TagManagerPanel } from "../components/LibraryPanels";
import { Banner, Empty, PageHead, Pill, Portal, Segmented } from "../components/ui";
import { formatScrubTime, useVideoScrub } from "../components/useVideoScrub";
import { boxOf, EASE, spring, useCardTilt, type Box } from "../motion";
import { formatDuration } from "../utils/formatDuration";
import type { Asset, DuplicateGroup, MediaCollection, SmartCollectionItem } from "../types";

type Filter =
  | "all"
  | "image"
  | "video"
  | "favorites"
  | "recent"
  | "pending"
  | "clips"
  | "duplicates"
  | "tags"
  | "excluded"
  | "private";
type SortMode = "recent" | "duration_desc" | "duration_asc" | "last_viewed" | "rating_desc" | "random";

function titleOf(asset: Asset) {
  return asset.display_name || asset.object_key.split("/").pop() || asset.object_key;
}

function assetToScreening(asset: Asset, startSeconds?: number | null, fromBox?: Box | null): ScreeningTarget {
  return {
    assetId: asset.id,
    kind: asset.kind,
    title: titleOf(asset),
    coverLocator: asset.cover_locator ?? (asset.kind === "image" ? `/api/assets/${asset.id}/media` : null),
    videoCoverLocator: asset.video_cover_locator ?? asset.cover_locator ?? null,
    description: asset.description ?? "",
    sourceUrl: asset.source_url ?? null,
    storeOriginal: asset.store_original,
    sourceMissing: Boolean(asset.source_deleted || asset.lifecycle === "missing" || asset.lifecycle === "source_invalid"),
    startSeconds: startSeconds ?? null,
    objectKey: asset.object_key,
    tags: asset.tags ?? [],
    isFavorite: asset.is_favorite,
    isPrivate: asset.is_private,
    excluded: asset.excluded,
    vectorize: asset.vectorize,
    indexState: asset.index_state,
    durationSeconds: asset.duration_seconds ?? null,
    lastPositionSeconds: asset.last_position_seconds ?? null,
    fromBox: fromBox ?? null,
    series: asset.series ?? null,
    attributes: asset.attributes ?? null,
    rating: asset.rating ?? 0,
  };
}

function LibraryTile({
  asset,
  checked,
  onToggleCheck,
  onOpen,
  onExpandStack,
  onToggleFavorite,
  onHoverChange,
}: {
  asset: Asset;
  checked: boolean;
  onToggleCheck: (shiftKey: boolean) => void;
  onOpen: (fromBox?: Box) => void;
  onExpandStack?: (stackId: string) => void;
  onToggleFavorite: () => void;
  onHoverChange: (asset: Asset | null) => void;
}) {
  const { t } = useI18n();
  const isVideo = asset.kind === "video";
  const durLabel = isVideo ? formatDuration(asset.duration_seconds) : null;
  const scrub = useVideoScrub(asset.id, isVideo, asset.duration_seconds);
  const tilt = useCardTilt(5);
  const baseCover = asset.cover_locator ? authorizedMediaUrl(asset.cover_locator) : null;
  const shownCover = scrub.activeSrc || baseCover;
  const stackCount = Number(asset.stack_count ?? 1);

  return (
    <motion.article
      layout
      className={`lib-tile tilt-card${checked ? " checked" : ""}`}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, ease: EASE }}
      onMouseEnter={() => onHoverChange(asset)}
      onMouseMove={tilt.onMouseMove}
      onMouseLeave={(e) => {
        tilt.onMouseLeave(e);
        onHoverChange(null);
      }}
    >
      <div
        data-morph={asset.id}
        className="lib-thumb-wrap state"
        onClick={(e) => onOpen(boxOf(e.currentTarget))}
        onMouseEnter={scrub.onMouseEnter}
        onMouseMove={scrub.onMouseMove}
        onMouseLeave={scrub.onMouseLeave}
        onPointerDown={scrub.onPointerDown}
        onPointerMove={scrub.onPointerMove}
        onPointerUp={scrub.onPointerUp}
      >
        {scrub.storyboardStyle ? (
          <div className="lib-thumb scrub-storyboard" style={scrub.storyboardStyle} />
        ) : shownCover ? (
          <img className="lib-thumb" src={shownCover} alt={titleOf(asset)} loading="lazy" />
        ) : (
          <div className="lib-thumb lib-thumb-empty">
            {isVideo ? <FilmStrip size={28} /> : <ImageSquare size={28} />}
          </div>
        )}

        <button
          type="button"
          className={`lib-check${checked ? " on" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCheck(e.shiftKey);
          }}
          aria-label={t("Select", "选择")}
          title={t("Select (Shift+Click for range)", "选择（Shift+点击连选）")}
        >
          {checked ? <Check size={12} weight="bold" /> : null}
        </button>

        <button
          type="button"
          className={`lib-fav-btn${asset.is_favorite ? " on" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          aria-label={t("Favorite", "收藏")}
          title={t("Favorite", "收藏")}
        >
          <Star size={13} weight={asset.is_favorite ? "fill" : "regular"} />
        </button>

        {stackCount > 1 && asset.stack_id && onExpandStack ? (
          <button
            type="button"
            className="duration-badge"
            style={{ left: 38, right: "auto", cursor: "pointer", background: "rgba(229, 193, 123, 0.22)", border: "1px solid rgba(229, 193, 123, 0.55)", color: "#ffe5a3" }}
            onClick={(e) => {
              e.stopPropagation();
              onExpandStack(asset.stack_id!);
            }}
            title={t("Expand variant stack", "展开多版本")}
          >
            +{stackCount - 1}
          </button>
        ) : null}

        {durLabel ? <span className="duration-badge">{durLabel}</span> : null}

        {scrub.scrubbing && scrub.activeTime !== null ? (
          <>
            <span className="scrub-time-pill">{formatScrubTime(scrub.activeTime)}</span>
            <span className="scrub-progress">
              <span style={{ width: `${scrub.progressPct}%` }} />
            </span>
          </>
        ) : null}

        <div className="lib-cap">
          <span className="lib-cap-kind">
            {isVideo ? <FilmStrip size={11} /> : <ImageSquare size={11} />}
            {asset.is_private ? <Lock size={10} weight="fill" /> : null}
            {asset.rating && asset.rating > 0 ? <span style={{ color: "#e5c17b", fontSize: 10 }}>{asset.rating}★</span> : null}
          </span>
          <span className="lib-cap-name" title={titleOf(asset)}>
            {titleOf(asset)}
          </span>
        </div>
      </div>
    </motion.article>
  );
}

const PAGE = 48;

export default function LibraryPage() {
  const { t } = useI18n();
  const { vaultUnlocked } = usePrivacy();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("id");

  // URL-synced filters
  const filter = (params.get("filter") as Filter) || "all";
  const sortMode = (params.get("sort") as SortMode) || "recent";
  const pluginFilter = params.get("plugin") || "";
  const collectionFilter = params.get("collection") || "";
  const smartFilterId = params.get("smart") || "";
  const seriesFilter = params.get("series") || "";
  const batchFilter = params.get("batch") || "";
  const stackFilter = params.get("stack") || "";
  const ratingMin = Number(params.get("rating") || "0") || 0;
  const aspectBucket = params.get("aspect") || "";
  const playableOnly = params.get("playable") === "1";
  const untaggedOnly = params.get("untagged") === "1";
  const unwatchedOnly = params.get("unwatched") === "1";
  const collapseStacks = params.get("collapse") !== "0";
  const urlQuery = params.get("q") || "";

  const [queryInput, setQueryInput] = useState(urlQuery);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreViewsOpen, setMoreViewsOpen] = useState(false);
  const moreViewsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setQueryInput(urlQuery);
  }, [urlQuery]);
  useEffect(() => {
    if (!moreViewsOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreViewsRef.current && !moreViewsRef.current.contains(e.target as Node)) {
        setMoreViewsOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [moreViewsOpen]);

  const setParam = useCallback(
    (patch: Record<string, string | null>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (!v) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const [assets, setAssets] = useState<Asset[]>([]);
  const [dupGroups, setDupGroups] = useState<DuplicateGroup[]>([]);
  const [pluginIds, setPluginIds] = useState<string[]>([]);
  const [collections, setCollections] = useState<MediaCollection[]>([]);
  const [smartCollections, setSmartCollections] = useState<SmartCollectionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const [batchTag, setBatchTag] = useState("");
  const [batchSeries, setBatchSeries] = useState("");
  const [batchColId, setBatchColId] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchMoreOpen, setBatchMoreOpen] = useState(false);
  const lastSelectedIdRef = useRef<string | null>(null);

  const [screening, setScreening] = useState<ScreeningTarget | null>(null);
  const hoveredAssetRef = useRef<Asset | null>(null);
  const [quickPeekAsset, setQuickPeekAsset] = useState<Asset | null>(null);
  const [quickClassifyOpen, setQuickClassifyOpen] = useState(false);
  const [quickClassifyInput, setQuickClassifyInput] = useState("");

  function filterOpts(nextOffset = 0) {
    return {
      kind: filter === "image" || filter === "video" ? filter : undefined,
      favoriteOnly: filter === "favorites" ? true : undefined,
      recentlyViewed: filter === "recent" ? true : undefined,
      pending: filter === "pending" ? true : undefined,
      excluded: filter === "excluded",
      privateOnly: filter === "private" ? true : undefined,
      pluginId: pluginFilter || undefined,
      collectionId: collectionFilter || undefined,
      series: seriesFilter || undefined,
      batchId: batchFilter || undefined,
      stackId: stackFilter || undefined,
      collapseStacks: stackFilter ? false : collapseStacks,
      ratingMin: ratingMin > 0 ? ratingMin : undefined,
      aspectBucket: aspectBucket || undefined,
      unwatched: unwatchedOnly || undefined,
      playableOnly: playableOnly || undefined,
      untagged: untaggedOnly || undefined,
      sort: filter === "recent" ? ("last_viewed" as SortMode) : sortMode,
      q: urlQuery.trim() || undefined,
      limit: PAGE,
      offset: nextOffset,
    };
  }

  const load = useCallback(
    async (nextOffset = 0, append = false) => {
      if (filter === "clips" || filter === "tags") {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        if (filter === "duplicates") {
          const res = await api.duplicates(0.95);
          setDupGroups(res.groups || []);
          setTotal(res.total_groups || 0);
          setError(null);
        } else if (smartFilterId) {
          const [scRes, cols, scList] = await Promise.all([
            api.smartCollectionAssets(smartFilterId, { limit: PAGE, offset: nextOffset }),
            api.collections().catch(() => ({ items: [] })),
            api.smartCollections().catch(() => ({ items: [] })),
          ]);
          setAssets((prev) => (append ? [...prev, ...scRes.items] : scRes.items));
          setTotal(scRes.total);
          setOffset(nextOffset);
          setCollections(cols.items || []);
          setSmartCollections(scList.items || []);
          setError(null);
        } else {
          const [assetData, pids, cols, scList] = await Promise.all([
            api.assets(filterOpts(nextOffset)),
            api.pluginIds().catch(() => ({ items: [] })),
            api.collections().catch(() => ({ items: [] })),
            api.smartCollections().catch(() => ({ items: [] })),
          ]);
          setAssets((prev) => (append ? [...prev, ...assetData.items] : assetData.items));
          setTotal(assetData.total);
          setOffset(nextOffset);
          setPluginIds(pids.items || []);
          setCollections(cols.items || []);
          setSmartCollections(scList.items || []);
          setError(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : t("Failed to load library", "加载资料库失败"));
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      filter,
      smartFilterId,
      pluginFilter,
      collectionFilter,
      seriesFilter,
      batchFilter,
      stackFilter,
      collapseStacks,
      ratingMin,
      aspectBucket,
      unwatchedOnly,
      sortMode,
      playableOnly,
      untaggedOnly,
      urlQuery,
      vaultUnlocked,
    ],
  );

  useEffect(() => {
    if (filter === "private" && !vaultUnlocked) {
      setParam({ filter: null });
      return;
    }
    setSelectedIds([]);
    void load(0, false);
  }, [filter, vaultUnlocked, load, setParam]);

  useEffect(() => {
    if (selectedIds.length === 0) setBatchMoreOpen(false);
  }, [selectedIds.length]);

  useEffect(() => {
    if (!selectedId) return;
    const hit = assets.find((a) => a.id === selectedId);
    if (hit) {
      setScreening(assetToScreening(hit));
    }
  }, [selectedId, assets]);

  // Global Library hotkeys: Ctrl+A select all, Space quick peek, F quick classify
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screening || quickClassifyOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && assets.length > 0) {
        e.preventDefault();
        setSelectedIds(assets.map((a) => a.id));
        return;
      }
      if (e.key === " ") {
        const candidate =
          hoveredAssetRef.current ||
          (selectedIds.length === 1 ? assets.find((a) => a.id === selectedIds[0]) ?? null : null);
        if (quickPeekAsset) {
          e.preventDefault();
          setQuickPeekAsset(null);
        } else if (candidate) {
          e.preventDefault();
          setQuickPeekAsset(candidate);
        }
        return;
      }
      if (e.key === "Escape" && quickPeekAsset) {
        setQuickPeekAsset(null);
        return;
      }
      if ((e.key === "f" || e.key === "F") && selectedIds.length > 0) {
        e.preventDefault();
        setQuickClassifyOpen(true);
        setQuickClassifyInput("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [assets, screening, quickPeekAsset, quickClassifyOpen, selectedIds]);

  function openAsset(asset: Asset, startSeconds?: number | null, fromBox?: Box | null) {
    setScreening(assetToScreening(asset, startSeconds, fromBox));
  }

  function closeScreening() {
    setScreening(null);
    if (selectedId) {
      setParam({ id: null });
    }
  }

  // Optimistic single-asset refresh without resetting pagination or scroll
  async function handleAssetChangedInPlace(assetId: string) {
    try {
      const updated = await api.asset(assetId);
      setAssets((prev) => {
        if (filter === "excluded" && !updated.excluded) {
          return prev.filter((a) => a.id !== assetId);
        }
        if (filter !== "excluded" && updated.excluded) {
          return prev.filter((a) => a.id !== assetId);
        }
        return prev.map((a) => (a.id === assetId ? { ...a, ...updated } : a));
      });
    } catch {
      // ignore transient refresh failure
    }
  }

  function toggleSelect(id: string, shiftKey = false) {
    if (shiftKey && lastSelectedIdRef.current) {
      const idxA = assets.findIndex((a) => a.id === lastSelectedIdRef.current);
      const idxB = assets.findIndex((a) => a.id === id);
      if (idxA >= 0 && idxB >= 0) {
        const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        const rangeIds = assets.slice(lo, hi + 1).map((a) => a.id);
        setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
        lastSelectedIdRef.current = id;
        return;
      }
    }
    lastSelectedIdRef.current = id;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function toggleFavorite(asset: Asset) {
    const nextVal = !asset.is_favorite;
    setAssets((prev) => prev.map((a) => (a.id === asset.id ? { ...a, is_favorite: nextVal } : a)));
    try {
      await api.updateAsset(asset.id, { is_favorite: nextVal });
    } catch {
      setAssets((prev) => prev.map((a) => (a.id === asset.id ? { ...a, is_favorite: !nextVal } : a)));
    }
  }

  async function runBatch(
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
      | "set_series"
      | "set_rating",
    extra?: { tag?: string; collection_id?: string; series?: string; rating?: number },
  ) {
    if (selectedIds.length === 0 || busy) return;
    if (action === "delete") {
      const ok = window.confirm(
        t(
          `Permanently delete ${selectedIds.length} selected item(s)? This removes metadata, vectors, and previews.`,
          `确定要彻底删除已选的 ${selectedIds.length} 条记录吗？将清除索引、向量与平台预览，不可撤销。`,
        ),
      );
      if (!ok) return;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await api.batchAssets(selectedIds, action, extra);
      setNotice(
        action === "delete"
          ? t(`Permanently deleted ${selectedIds.length} item(s).`, `已彻底删除 ${selectedIds.length} 条记录。`)
          : t(`Updated ${selectedIds.length} items.`, `已批量处理 ${selectedIds.length} 条资产。`),
      );
      const touched = new Set(selectedIds);
      if (action === "exclude" || action === "restore" || action === "delete") {
        setAssets((prev) => prev.filter((a) => !touched.has(a.id)));
        setTotal((prev) => Math.max(0, prev - touched.size));
      } else if (action === "favorite" || action === "unfavorite") {
        setAssets((prev) => prev.map((a) => (touched.has(a.id) ? { ...a, is_favorite: action === "favorite" } : a)));
      } else if (action === "set_rating" && extra?.rating != null) {
        setAssets((prev) => prev.map((a) => (touched.has(a.id) ? { ...a, rating: extra.rating } : a)));
      } else {
        await load(0, false);
      }
      setSelectedIds([]);
      setBatchTag("");
      setBatchSeries("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Batch action failed", "批量操作失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleEmptyRecycleBin() {
    if (busy || assets.length === 0) return;
    const ok = window.confirm(
      t(
        "Empty the Recycle Bin? All excluded items will be permanently removed from CineVec (external files stay untouched).",
        "确定要清空回收站吗？回收站内的所有记录、向量与平台预览将被彻底删除，不可撤销。",
      ),
    );
    if (!ok) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.emptyRecycleBin();
      setAssets([]);
      setSelectedIds([]);
      setTotal(0);
      setNotice(t(`Emptied Recycle Bin (${res.deleted_count} item(s) deleted).`, `已清空回收站，共彻底删除 ${res.deleted_count} 条记录。`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to empty Recycle Bin", "清空回收站失败"));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSmartView() {
    const viewName = window.prompt(t("Smart Collection Name:", "输入智能分组名称："));
    if (!viewName || !viewName.trim()) return;
    const flt: Record<string, unknown> = {};
    if (filter === "video" || filter === "image") flt.kind = filter;
    if (filter === "favorites") flt.favorite_only = true;
    if (pluginFilter) flt.plugin_id = pluginFilter;
    if (seriesFilter) flt.series = seriesFilter;
    if (ratingMin > 0) flt.rating_min = ratingMin;
    if (aspectBucket) flt.aspect_bucket = aspectBucket;
    if (untaggedOnly) flt.untagged = true;
    if (unwatchedOnly) flt.unwatched = true;
    if (playableOnly) flt.playable_only = true;
    const created = await api.createSmartCollection({ name: viewName.trim(), filter: flt, sort_by: sortMode });
    setSmartCollections((prev) => [...prev, created]);
    setNotice(t(`Saved Smart View "${created.name}"`, `已保存智能分组「${created.name}」`));
  }

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setParam({ q: queryInput.trim() || null });
  }

  const primaryFilterItems = useMemo(
    () => [
      { value: "all" as Filter, label: t("All", "全部") },
      { value: "video" as Filter, label: t("Videos", "视频") },
      { value: "image" as Filter, label: t("Images", "图片") },
      { value: "favorites" as Filter, label: t("Starred", "收藏") },
      { value: "clips" as Filter, label: t("Clips", "精彩片段") },
    ],
    [t],
  );

  const moreViewItems = useMemo(() => {
    const items: { value: Filter; label: string }[] = [
      { value: "recent", label: t("Recently Watched", "最近看过") },
      { value: "duplicates", label: t("Duplicates & Stacks", "重复清理") },
      { value: "tags", label: t("Tag Manager", "标签管理") },
      { value: "excluded", label: t("Excluded", "回收站") },
    ];
    if (vaultUnlocked) {
      items.push({ value: "private", label: t("Protected Space", "私密空间") });
    }
    return items;
  }, [t, vaultUnlocked]);

  const activeMoreView = moreViewItems.find((item) => item.value === filter);
  const activeFilterCount =
    (collectionFilter ? 1 : 0) +
    (pluginFilter ? 1 : 0) +
    (ratingMin > 0 ? 1 : 0) +
    (aspectBucket ? 1 : 0) +
    (unwatchedOnly ? 1 : 0) +
    (playableOnly ? 1 : 0) +
    (untaggedOnly ? 1 : 0) +
    (!collapseStacks ? 1 : 0) +
    (smartFilterId ? 1 : 0);

  const isSpecialPanel = filter === "clips" || filter === "tags";

  return (
    <div className="library-page">
      <PageHead
        eyebrow="ARCHIVE CATALOG"
        title={t("Media Library", "资料库")}
        desc={
          filter === "duplicates" ? (
            t(`${total} near-duplicate groups found`, `共发现 ${total} 组重复文件`)
          ) : (
            <>
              {t(`${total} items`, `共 ${total} 项`)}
              <span className="desktop-only-hint">
                {t(
                  " · Shift+Click range · Space quick peek · Ctrl+K jump",
                  " · Shift 连选 · 空格预览 · Ctrl+K 快捷搜索",
                )}
              </span>
            </>
          )
        }
        actions={
          !isSpecialPanel ? (
            <form className="lib-toolbar-controls" onSubmit={onSearchSubmit}>
              {filter !== "duplicates" ? (
                <CinemaSelect
                  value={sortMode}
                  options={[
                    { value: "recent", label: t("Newest", "最新入库") },
                    { value: "rating_desc", label: t("Top rated", "评分从高到低") },
                    { value: "duration_desc", label: t("Longest first", "时长从长到短") },
                    { value: "duration_asc", label: t("Shortest first", "时长从短到长") },
                    { value: "last_viewed", label: t("Recently watched", "最近看过") },
                    { value: "random", label: t("Shuffle", "随机排序") },
                  ]}
                  onChange={(val) => setParam({ sort: val === "recent" ? null : val })}
                  ariaLabel={t("Sort order", "排序方式")}
                />
              ) : null}
              <div className="lib-search-box">
                <MagnifyingGlass size={14} />
                <input
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder={t("Filter by name, tag, caption...", "按名称、标签或描述过滤...")}
                />
              </div>
              {filter !== "duplicates" ? (
                <button
                  type="button"
                  className={`cinema-about-btn${filtersOpen || activeFilterCount > 0 ? " active" : ""}`}
                  onClick={() => setFiltersOpen((v) => !v)}
                >
                  <FunnelSimple size={14} />
                  <span>
                    {activeFilterCount > 0 ? t(`Filters · ${activeFilterCount}`, `筛选 · ${activeFilterCount}`) : t("Filters", "筛选")}
                  </span>
                </button>
              ) : null}
            </form>
          ) : null
        }
      />

      <div className="lib-filter-row" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <Segmented
          id="library-filter"
          ariaLabel={t("Library filter", "资料库分组")}
          value={(primaryFilterItems.some((i) => i.value === filter) ? filter : "all") as Filter}
          onChange={(v) => setParam({ filter: v === "all" ? null : v, smart: null, stack: null })}
          options={primaryFilterItems}
        />
        <div className="lib-more-wrap" ref={moreViewsRef}>
          <button
            type="button"
            className={`cinema-about-btn${activeMoreView ? " active" : ""}`}
            onClick={() => setMoreViewsOpen((v) => !v)}
          >
            <span>{activeMoreView ? activeMoreView.label : t("More Views", "更多视图")}</span>
            <CaretDown size={12} />
          </button>
          {moreViewsOpen ? (
            <div className="lib-more-menu" role="menu">
              {moreViewItems.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="menuitem"
                  className={`lib-more-item${filter === item.value ? " active" : ""}`}
                  onClick={() => {
                    setParam({ filter: item.value, smart: null, stack: null });
                    setMoreViewsOpen(false);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {ratingMin > 0 ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ rating: null })}>
            {ratingMin}★+ ×
          </button>
        ) : null}
        {aspectBucket ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ aspect: null })}>
            {aspectBucket} ×
          </button>
        ) : null}
        {unwatchedOnly ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ unwatched: null })}>
            {t("Unwatched", "未看")} ×
          </button>
        ) : null}
        {playableOnly ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ playable: null })}>
            {t("Playable", "可在线播放")} ×
          </button>
        ) : null}
        {untaggedOnly ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ untagged: null })}>
            {t("Untagged", "无标签")} ×
          </button>
        ) : null}
        {smartFilterId ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ smart: null })}>
            ✦ {smartCollections.find((s) => s.id === smartFilterId)?.name || t("Smart View", "智能分组")} ×
          </button>
        ) : null}
        {seriesFilter ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ series: null })}>
            {t("Series", "系列")}: {seriesFilter} ×
          </button>
        ) : null}
        {batchFilter ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ batch: null })}>
            {t("Batch", "批次")}: {batchFilter.slice(0, 8)} ×
          </button>
        ) : null}
        {stackFilter ? (
          <button type="button" className="cinema-about-btn active" onClick={() => setParam({ stack: null })}>
            {t("Stack View", "多版本组")} ×
          </button>
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {filtersOpen && !isSpecialPanel && filter !== "duplicates" ? (
          <motion.div
            key="lib-filter-drawer"
            className="lib-filter-drawer"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: EASE }}
          >
            {collections.length > 0 ? (
              <CinemaSelect
                value={collectionFilter}
                options={[
                  { value: "", label: t("All Collections", "全部合集") },
                  ...collections.map((c) => ({
                    value: c.id,
                    label: `${c.name} (${c.item_count})`,
                  })),
                ]}
                onChange={(val) => setParam({ collection: val || null, smart: null })}
                ariaLabel={t("Filter by collection", "按合集筛选")}
              />
            ) : null}
            {pluginIds.length > 0 ? (
              <CinemaSelect
                value={pluginFilter}
                options={[
                  { value: "", label: t("All Sources", "全部来源") },
                  ...pluginIds.map((pid) => ({ value: pid, label: pid })),
                ]}
                onChange={(val) => setParam({ plugin: val || null })}
                ariaLabel={t("Filter by plugin", "按插件来源筛选")}
              />
            ) : null}
            <CinemaSelect
              value={String(ratingMin)}
              options={[
                { value: "0", label: t("Any ★", "不限评分") },
                { value: "3", label: "3★+" },
                { value: "4", label: "4★+" },
                { value: "5", label: "5★" },
              ]}
              onChange={(val) => setParam({ rating: val === "0" ? null : val })}
              ariaLabel={t("Rating", "评分")}
            />
            <CinemaSelect
              value={aspectBucket}
              options={[
                { value: "", label: t("Any Aspect", "不限画幅") },
                { value: "landscape", label: t("Landscape", "横屏") },
                { value: "portrait", label: t("Portrait", "竖屏") },
                { value: "square", label: t("Square", "方图") },
              ]}
              onChange={(val) => setParam({ aspect: val || null })}
              ariaLabel={t("Aspect", "画幅")}
            />
            <button
              type="button"
              className={`cinema-about-btn${unwatchedOnly ? " active" : ""}`}
              onClick={() => setParam({ unwatched: unwatchedOnly ? null : "1" })}
            >
              {t("Unwatched", "未看")}
            </button>
            <button
              type="button"
              className={`cinema-about-btn${playableOnly ? " active" : ""}`}
              onClick={() => setParam({ playable: playableOnly ? null : "1" })}
            >
              {t("Playable", "可在线播放")}
            </button>
            <button
              type="button"
              className={`cinema-about-btn${untaggedOnly ? " active" : ""}`}
              onClick={() => setParam({ untagged: untaggedOnly ? null : "1" })}
            >
              {t("Untagged", "无标签")}
            </button>
            <button
              type="button"
              className={`cinema-about-btn${collapseStacks ? " active" : ""}`}
              onClick={() => setParam({ collapse: collapseStacks ? "0" : null, stack: null })}
              title={t("Collapse variant stacks into single cards", "折叠多版本")}
            >
              <Stack size={13} /> {t("Collapse Stacks", "折叠多版本")}
            </button>
            <button
              type="button"
              className="cinema-about-btn"
              onClick={() => void handleSaveSmartView()}
              title={t("Save current filters as Smart Collection", "将当前筛选保存为智能分组")}
            >
              <Plus size={12} /> {t("Save Smart View", "保存为智能分组")}
            </button>
            {smartCollections.map((sc) => (
              <button
                key={sc.id}
                type="button"
                className={`cinema-about-btn${smartFilterId === sc.id ? " active" : ""}`}
                onClick={() => setParam({ smart: smartFilterId === sc.id ? null : sc.id, filter: null })}
              >
                ✦ {sc.name}
              </button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {error ? <Banner kind="danger" title={t("Error", "出错了")}>{error}</Banner> : null}
      {notice ? <Banner kind="info" title={t("Done", "完成")}>{notice}</Banner> : null}

      {filter === "clips" ? (
        <ClipsWallPanel
          onOpenClip={(aid, sec) => {
            void api.asset(aid).then((a) => openAsset(a, sec)).catch(() => undefined);
          }}
        />
      ) : filter === "tags" ? (
        <TagManagerPanel />
      ) : loading && assets.length === 0 && dupGroups.length === 0 ? (
        <div className="lib-loading">
          <SpinnerGap size={22} className="spin" />
          <span>{t("Loading archive...", "正在加载资料库...")}</span>
        </div>
      ) : filter === "duplicates" ? (
        dupGroups.length === 0 ? (
          <Empty title={t("No near-duplicates detected", "未发现重复文件")}>
            {t("Zero-model duplicate detection checks ETag hashes and visual frame signatures.", "零新增模型查重会自动比对文件指纹与画面特征。")}
          </Empty>
        ) : (
          <div className="dup-groups-list">
            {dupGroups.map((group, gi) => (
              <section key={gi} className="dup-group-card">
                <header className="dup-group-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <CopySimple size={15} />
                    <strong>
                      {group.reason === "exact_etag"
                        ? t("Exact File Match", "完全重复")
                        : t("Visual Near-Duplicate", "画面相似")}
                    </strong>
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {group.items.length >= 2 ? (
                      <>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={busy}
                          onClick={() => {
                            const ids = group.items.map((x) => x.id);
                            setBusy(true);
                            void api
                              .stackDuplicates(ids[0], ids)
                              .then(() => {
                                setDupGroups((prev) => prev.filter((_, idx) => idx !== gi));
                                setNotice(t("Stacked as variants", "已合并为多版本组"));
                              })
                              .finally(() => setBusy(false));
                          }}
                        >
                          <Stack size={13} /> {t("Stack Variants", "合并为多版本")}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={busy}
                          onClick={() => {
                            setBusy(true);
                            void api
                              .ignoreDuplicate(group.items[0].id, group.items[1].id)
                              .then(() => setDupGroups((prev) => prev.filter((_, idx) => idx !== gi)))
                              .finally(() => setBusy(false));
                          }}
                        >
                          {t("Ignore", "忽略")}
                        </button>
                      </>
                    ) : null}
                    <Pill status="warn">{Math.round(group.score * 100)}%</Pill>
                  </div>
                </header>
                <div className="dup-pair-grid">
                  {group.items.map((item) => (
                    <article key={item.id} className="dup-item-card">
                      <div className="dup-item-media" onClick={() => openAsset(item)}>
                        {item.cover_locator ? (
                          <img src={authorizedMediaUrl(item.cover_locator)} alt={titleOf(item)} />
                        ) : (
                          <div className="lib-thumb-empty">{item.kind === "video" ? <FilmStrip size={24} /> : <ImageSquare size={24} />}</div>
                        )}
                      </div>
                      <div className="dup-item-info">
                        <strong title={titleOf(item)}>{titleOf(item)}</strong>
                        <p className="hint">
                          {item.width && item.height ? `${item.width}×${item.height} · ` : ""}
                          {item.kind === "video" && item.duration_seconds ? `${Math.round(item.duration_seconds)}s · ` : ""}
                          {item.size ? `${(item.size / 1024 / 1024).toFixed(1)} MB · ` : ""}
                          {item.is_favorite ? "★ · " : ""}
                          {t(`${item.tags_count ?? 0} tags`, `${item.tags_count ?? 0} 标签`)}
                        </p>
                        <div className="dup-item-actions">
                          <button type="button" className="btn ghost" onClick={() => openAsset(item)}>
                            {t("Inspect", "查看")}
                          </button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={busy}
                            onClick={() => {
                              const others = group.items.filter((x) => x.id !== item.id).map((x) => x.id);
                              setBusy(true);
                              void api
                                .mergeDuplicates(item.id, others)
                                .then(() => {
                                  setDupGroups((prev) => prev.filter((_, idx) => idx !== gi));
                                  setNotice(t("Kept this item & merged all metadata", "已保留此项并合并双方标签、简介与书签"));
                                })
                                .finally(() => setBusy(false));
                            }}
                          >
                            {t("Keep & Merge", "保留此项并合并信息")}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : assets.length === 0 ? (
        <Empty
          title={t("No media in this view", "当前分类暂无内容")}
          action={
            <Link className="btn primary" to="/">
              {t("Back to Explore", "返回首页")}
            </Link>
          }
        >
          {t("Try switching filters or importing new media.", "切换上方分组或导入新的图片/视频。")}
        </Empty>
      ) : (
        <>
          {filter === "excluded" ? (
            <div className="recycle-bin-bar">
              <span>
                {t(
                  `Recycle Bin (${total} item(s)) — hidden from search. Restore or permanently delete below.`,
                  `回收站（共 ${total} 项）— 此处内容不会出现在搜索结果中，可还原或彻底删除。`,
                )}
              </span>
              <button
                type="button"
                className="btn danger"
                disabled={busy}
                onClick={() => void handleEmptyRecycleBin()}
              >
                <Trash size={13} /> {t("Empty Recycle Bin", "清空回收站")}
              </button>
            </div>
          ) : null}
          <div className="library-grid">
            {assets.map((asset) => (
              <LibraryTile
                key={asset.id}
                asset={asset}
                checked={selectedIds.includes(asset.id)}
                onToggleCheck={(shift) => toggleSelect(asset.id, shift)}
                onOpen={(fromBox) => openAsset(asset, null, fromBox)}
                onExpandStack={(sid) => setParam({ stack: sid, collapse: "0" })}
                onToggleFavorite={() => void toggleFavorite(asset)}
                onHoverChange={(a) => {
                  hoveredAssetRef.current = a;
                }}
              />
            ))}
          </div>
          {assets.length < total ? (
            <div style={{ display: "flex", justifyContent: "center", marginTop: 28 }}>
              <button
                type="button"
                className="btn"
                disabled={loading}
                onClick={() => void load(offset + PAGE, true)}
              >
                {loading ? t("Loading...", "加载中...") : t(`Load more (${assets.length}/${total})`, `加载更多 (${assets.length}/${total})`)}
              </button>
            </div>
          ) : null}
        </>
      )}

      <Portal>
        <AnimatePresence>
          {selectedIds.length > 0 ? (
            <motion.div
              className="batch-bar"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={spring}
            >
              <div className="batch-bar-row">
                <strong className="batch-count">
                  {t(`${selectedIds.length} selected`, `已选 ${selectedIds.length} 项`)}
                </strong>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    const allLoadedIds = assets.map((a) => a.id);
                    const allPicked = allLoadedIds.length > 0 && allLoadedIds.every((id) => selectedIds.includes(id));
                    setSelectedIds(allPicked ? [] : allLoadedIds);
                  }}
                >
                  {assets.length > 0 && assets.every((a) => selectedIds.includes(a.id))
                    ? t("Unselect All", "取消全选")
                    : t("Select All", "全选当前")}
                </button>
                {filter === "excluded" ? (
                  <>
                    <button type="button" className="btn primary" disabled={busy} onClick={() => void runBatch("restore")}>
                      <ArrowCounterClockwise size={13} /> {t("Restore", "批量还原")}
                    </button>
                    <button type="button" className="btn danger" disabled={busy} onClick={() => void runBatch("delete")}>
                      <Trash size={13} /> {t("Delete Forever", "彻底删除")}
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn danger" disabled={busy} onClick={() => void runBatch("exclude")}>
                    <Trash size={13} /> {t("Delete", "删除")}
                  </button>
                )}
                <button type="button" className="btn" disabled={busy} onClick={() => void runBatch("favorite")}>
                  <Star size={13} /> {t("Star", "收藏")}
                </button>
                {vaultUnlocked ? (
                  <button type="button" className="btn" disabled={busy} onClick={() => void runBatch("private")}>
                    <Lock size={13} /> {t("Protect", "私密")}
                  </button>
                ) : null}
                <button type="button" className="btn" disabled={busy} onClick={() => void runBatch("vectorize")}>
                  {t("Index", "重建索引")}
                </button>
                <button
                  type="button"
                  className={`btn ghost${batchMoreOpen ? " active" : ""}`}
                  onClick={() => setBatchMoreOpen((v) => !v)}
                >
                  <Tag size={13} /> {t("Tags & Organize", "标签 / 整理")}
                </button>
                <button type="button" className="btn ghost" onClick={() => setSelectedIds([])}>
                  <X size={13} /> {t("Cancel", "取消")}
                </button>
              </div>

              {batchMoreOpen ? (
                <div className="batch-bar-subrow">
                  <input
                    className="input"
                    style={{ width: 130, height: 32 }}
                    value={batchTag}
                    onChange={(e) => setBatchTag(e.target.value)}
                    placeholder={t("Tag...", "标签...")}
                  />
                  <button type="button" className="btn" disabled={busy || !batchTag.trim()} onClick={() => void runBatch("tag", { tag: batchTag.trim() })}>
                    {t("+Tag", "加标签")}
                  </button>
                  <button type="button" className="btn ghost" disabled={busy || !batchTag.trim()} onClick={() => void runBatch("remove_tag", { tag: batchTag.trim() })}>
                    {t("-Tag", "删标签")}
                  </button>
                  <input
                    className="input"
                    style={{ width: 120, height: 32 }}
                    value={batchSeries}
                    onChange={(e) => setBatchSeries(e.target.value)}
                    placeholder={t("Series...", "系列...")}
                  />
                  <button type="button" className="btn" disabled={busy || !batchSeries.trim()} onClick={() => void runBatch("set_series", { series: batchSeries.trim() })}>
                    {t("Series", "设系列")}
                  </button>
                  {collections.length > 0 ? (
                    <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <CinemaSelect
                        compact
                        value={batchColId}
                        options={[{ value: "", label: t("Collection...", "合集...") }, ...collections.map((c) => ({ value: c.id, label: c.name }))]}
                        onChange={(val) => setBatchColId(val)}
                      />
                      <button
                        type="button"
                        className="btn"
                        disabled={busy || !batchColId}
                        onClick={() => void runBatch("add_collection", { collection_id: batchColId })}
                      >
                        {t("+Col", "加入合集")}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </Portal>

      {/* Space 键轻量速览浮层 */}
      {quickPeekAsset ? (
        <div
          className="cinema-modal-backdrop"
          onClick={() => setQuickPeekAsset(null)}
        >
          <div className="cinema-modal-card" style={{ maxWidth: "min(94vw, 960px)", maxHeight: "82vh", padding: 14, borderRadius: 20, position: "relative" }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="dock-icon-btn"
              style={{ position: "absolute", top: 12, right: 12, zIndex: 4 }}
              onClick={() => setQuickPeekAsset(null)}
            >
              <X size={15} />
            </button>
            {quickPeekAsset.kind === "video" && quickPeekAsset.origin !== "plugin" && !quickPeekAsset.source_deleted ? (
              <video
                src={authorizedMediaUrl(`/api/assets/${quickPeekAsset.id}/media`)}
                autoPlay
                muted
                loop
                controls
                style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 12, display: "block" }}
              />
            ) : (
              <img
                src={authorizedMediaUrl(quickPeekAsset.cover_locator || `/api/assets/${quickPeekAsset.id}/media`)}
                alt={titleOf(quickPeekAsset)}
                style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 12, display: "block", objectFit: "contain" }}
              />
            )}
            <div style={{ marginTop: 8, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
              <span>{titleOf(quickPeekAsset)}</span>
              <span className="hint">{t("Space / Esc to close", "Space 或 Esc 关闭速览")}</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* F 键闪电归类浮层 */}
      {quickClassifyOpen ? (
        <div className="cinema-modal-backdrop" onClick={() => setQuickClassifyOpen(false)}>
          <form
            className="cinema-modal-card"
            style={{ width: "min(440px, 90vw)", padding: 20, borderRadius: 20, display: "grid", gap: 12 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const val = quickClassifyInput.trim();
              if (!val) return;
              setQuickClassifyOpen(false);
              if (val.startsWith("series:")) {
                void runBatch("set_series", { series: val.slice(7).trim() });
              } else {
                void runBatch("tag", { tag: val });
              }
            }}
          >
            <strong>{t(`Quick Classify (${selectedIds.length} items)`, `闪电归类（已选 ${selectedIds.length} 项）`)}</strong>
            <input
              className="input"
              value={quickClassifyInput}
              onChange={(e) => setQuickClassifyInput(e.target.value)}
              placeholder={t("Type tag or series:Name and press Enter...", "输入标签名，或 series:系列名，回车即归档...")}
              autoFocus
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn ghost" onClick={() => setQuickClassifyOpen(false)}>
                {t("Cancel", "取消")}
              </button>
              <button type="submit" className="btn primary" disabled={!quickClassifyInput.trim()}>
                {t("Apply", "立即归档")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <AnimatePresence>
        {screening ? (
          <ScreeningRoom
            key={screening.assetId}
            target={screening}
            items={assets.map((a) => assetToScreening(a))}
            activeIndex={Math.max(0, assets.findIndex((a) => a.id === screening.assetId))}
            onSelectIndex={(idx) => {
              const next = assets[idx];
              if (next) setScreening(assetToScreening(next));
            }}
            onClose={closeScreening}
            onAssetChanged={() => void handleAssetChangedInPlace(screening.assetId)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
