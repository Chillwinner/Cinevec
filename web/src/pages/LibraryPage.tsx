import { AnimatePresence, motion } from "motion/react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Check,
  CopySimple,
  FilmStrip,
  ImageSquare,
  Lock,
  MagnifyingGlass,
  SpinnerGap,
  Star,
  Trash,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../api";
import ScreeningRoom, { type ScreeningTarget } from "../cinema/ScreeningRoom";
import { usePrivacy } from "../PrivacyContext";
import { useI18n } from "../i18n";
import { Banner, Empty, PageHead, Pill, Segmented } from "../components/ui";
import { formatScrubTime, useVideoScrub } from "../components/useVideoScrub";
import { EASE, spring } from "../motion";
import { formatDuration } from "../utils/formatDuration";
import type { Asset, DuplicateGroup, MediaCollection } from "../types";

type Filter = "all" | "image" | "video" | "favorites" | "recent" | "pending" | "duplicates" | "excluded" | "private";
type SortMode = "recent" | "duration_desc" | "duration_asc" | "last_viewed" | "random";

function titleOf(asset: Asset) {
  return asset.display_name || asset.object_key.split("/").pop() || asset.object_key;
}

function assetToScreening(asset: Asset): ScreeningTarget {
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
    objectKey: asset.object_key,
    tags: asset.tags ?? [],
    isFavorite: asset.is_favorite,
    isPrivate: asset.is_private,
    excluded: asset.excluded,
    vectorize: asset.vectorize,
    indexState: asset.index_state,
    durationSeconds: asset.duration_seconds ?? null,
    lastPositionSeconds: asset.last_position_seconds ?? null,
  };
}

function LibraryTile({
  asset,
  checked,
  onToggleCheck,
  onOpen,
  onToggleFavorite,
}: {
  asset: Asset;
  checked: boolean;
  onToggleCheck: () => void;
  onOpen: () => void;
  onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const isVideo = asset.kind === "video";
  const durLabel = isVideo ? formatDuration(asset.duration_seconds) : null;
  const scrub = useVideoScrub(asset.id, isVideo, asset.duration_seconds);
  const baseCover = asset.cover_locator ? authorizedMediaUrl(asset.cover_locator) : null;
  const shownCover = scrub.activeSrc || baseCover;

  return (
    <motion.article
      layout
      className={`lib-tile${checked ? " checked" : ""}`}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      <div
        className="lib-thumb-wrap"
        onClick={onOpen}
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
            onToggleCheck();
          }}
          aria-label={t("Select", "选择")}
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
  const [assets, setAssets] = useState<Asset[]>([]);
  const [dupGroups, setDupGroups] = useState<DuplicateGroup[]>([]);
  const [pluginIds, setPluginIds] = useState<string[]>([]);
  const [pluginFilter, setPluginFilter] = useState<string>("");
  const [collections, setCollections] = useState<MediaCollection[]>([]);
  const [collectionFilter, setCollectionFilter] = useState<string>("");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [playableOnly, setPlayableOnly] = useState(false);
  const [untaggedOnly, setUntaggedOnly] = useState(false);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [batchTag, setBatchTag] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [screening, setScreening] = useState<ScreeningTarget | null>(null);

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
      playableOnly: playableOnly || undefined,
      untagged: untaggedOnly || undefined,
      sort: filter === "recent" ? ("last_viewed" as SortMode) : sortMode,
      q: query.trim() || undefined,
      limit: PAGE,
      offset: nextOffset,
    };
  }

  async function load(nextOffset = 0, append = false) {
    setLoading(true);
    try {
      if (filter === "duplicates") {
        const res = await api.duplicates(0.95);
        setDupGroups(res.groups || []);
        setTotal(res.total_groups || 0);
        setError(null);
      } else {
        const [assetData, pids, cols] = await Promise.all([
          api.assets(filterOpts(nextOffset)),
          api.pluginIds().catch(() => ({ items: [] })),
          api.collections().catch(() => ({ items: [] })),
        ]);
        setAssets((prev) => (append ? [...prev, ...assetData.items] : assetData.items));
        setTotal(assetData.total);
        setOffset(nextOffset);
        setPluginIds(pids.items || []);
        setCollections(cols.items || []);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Failed to load library", "资料库读不出来"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (filter === "private" && !vaultUnlocked) {
      setFilter("all");
      return;
    }
    setSelectedIds([]);
    void load(0, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, pluginFilter, collectionFilter, sortMode, playableOnly, untaggedOnly, vaultUnlocked]);

  useEffect(() => {
    if (!selectedId) return;
    const hit = assets.find((a) => a.id === selectedId);
    if (hit) {
      setScreening(assetToScreening(hit));
    }
  }, [selectedId, assets]);

  function openAsset(asset: Asset) {
    setScreening(assetToScreening(asset));
  }

  function closeScreening() {
    setScreening(null);
    if (selectedId) {
      const next = new URLSearchParams(params);
      next.delete("id");
      setParams(next, { replace: true });
    }
  }

  function toggleSelect(id: string) {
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

  async function runBatch(action: "tag" | "exclude" | "vectorize" | "favorite" | "private") {
    if (selectedIds.length === 0 || busy) return;
    if (action === "tag" && !batchTag.trim()) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await api.batchAssets(selectedIds, action, action === "tag" ? batchTag.trim() : undefined);
      setNotice(t(`Updated ${selectedIds.length} items.`, `已批量处理 ${selectedIds.length} 条资产。`));
      setSelectedIds([]);
      setBatchTag("");
      await load(0, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Batch action failed", "批量操作失败"));
    } finally {
      setBusy(false);
    }
  }

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void load(0, false);
  }

  const filterItems = useMemo(() => {
    const base: { value: Filter; label: string }[] = [
      { value: "all", label: t("All", "全部") },
      { value: "video", label: t("Videos", "视频") },
      { value: "image", label: t("Images", "图片") },
      { value: "favorites", label: t("Starred", "收藏") },
      { value: "recent", label: t("Recent", "最近看过") },
      { value: "pending", label: t("Pending", "待建索引") },
      { value: "duplicates", label: t("Duplicates", "近似重复") },
      { value: "excluded", label: t("Excluded", "已排除") },
    ];
    if (vaultUnlocked) {
      base.push({ value: "private", label: t("Protected", "受保护") });
    }
    return base;
  }, [t, vaultUnlocked]);

  return (
    <div className="library-page">
      <PageHead
        eyebrow="ARCHIVE CATALOG"
        title={t("Media Library", "资料库")}
        desc={
          filter === "duplicates"
            ? t(`${total} near-duplicate groups found`, `共发现 ${total} 组近似重复资产`)
            : t(
                `${total} registered media items · click any card to open Screening Room`,
                `共 ${total} 条已登记资产 · 点击任意卡片直接进入放映室`,
              )
        }
        actions={
          <form className="lib-toolbar-controls" onSubmit={onSearchSubmit}>
            {filter !== "duplicates" ? (
              <>
                <select
                  className="cinema-select"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  aria-label={t("Sort order", "排序方式")}
                >
                  <option value="recent">{t("Newest", "最新入库")}</option>
                  <option value="duration_desc">{t("Longest first", "时长从长到短")}</option>
                  <option value="duration_asc">{t("Shortest first", "时长从短到长")}</option>
                  <option value="last_viewed">{t("Recently watched", "最近看过")}</option>
                  <option value="random">{t("Shuffle", "随机排序")}</option>
                </select>
                {collections.length > 0 ? (
                  <select
                    className="cinema-select"
                    value={collectionFilter}
                    onChange={(e) => setCollectionFilter(e.target.value)}
                    aria-label={t("Filter by collection", "按合集筛选")}
                  >
                    <option value="">{t("All Collections", "全部合集")}</option>
                    {collections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.item_count})
                      </option>
                    ))}
                  </select>
                ) : null}
                {pluginIds.length > 0 ? (
                  <select
                    className="cinema-select"
                    value={pluginFilter}
                    onChange={(e) => setPluginFilter(e.target.value)}
                    aria-label={t("Filter by plugin", "按插件来源筛选")}
                  >
                    <option value="">{t("All Sources", "全部来源")}</option>
                    {pluginIds.map((pid) => (
                      <option key={pid} value={pid}>
                        {pid}
                      </option>
                    ))}
                  </select>
                ) : null}
                <button
                  type="button"
                  className={`cinema-about-btn${playableOnly ? " active" : ""}`}
                  onClick={() => setPlayableOnly((v) => !v)}
                  title={t("Show only locally playable media", "仅看本地可直接播放（跳过无原片外链）")}
                >
                  {t("Playable", "本地可播")}
                </button>
                <button
                  type="button"
                  className={`cinema-about-btn${untaggedOnly ? " active" : ""}`}
                  onClick={() => setUntaggedOnly((v) => !v)}
                  title={t("Show only untagged assets", "仅看未打标签的资产")}
                >
                  {t("Untagged", "未打标")}
                </button>
              </>
            ) : null}
            <div className="lib-search-box">
              <MagnifyingGlass size={14} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Filter by name, tag, caption...", "按名称、标签或描述过滤...")}
              />
            </div>
          </form>
        }
      />

      <div className="lib-filter-row">
        <Segmented
          id="library-filter"
          ariaLabel={t("Library filter", "资料库分组")}
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          options={filterItems}
        />
      </div>

      {error ? <Banner kind="danger" title={t("Error", "出错了")}>{error}</Banner> : null}
      {notice ? <Banner kind="info" title={t("Done", "完成")}>{notice}</Banner> : null}

      {loading && assets.length === 0 && dupGroups.length === 0 ? (
        <div className="lib-loading">
          <SpinnerGap size={22} className="spin" />
          <span>{t("Loading archive...", "正在加载资料库...")}</span>
        </div>
      ) : filter === "duplicates" ? (
        dupGroups.length === 0 ? (
          <Empty title={t("No near-duplicates detected", "未发现近似重复资产")}>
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
                        ? t("Exact File Match", "完全相同文件")
                        : t("Visual Near-Duplicate", "画面高度近似")}
                    </strong>
                  </span>
                  <Pill status="warn">{Math.round(group.score * 100)}%</Pill>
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
                          {item.kind === "video" && item.duration_seconds ? `${Math.round(item.duration_seconds)}s · ` : ""}
                          {item.size ? `${(item.size / 1024 / 1024).toFixed(1)} MB · ` : ""}
                          {item.plugin_id ? `plugin: ${item.plugin_id} · ` : ""}
                          {item.is_favorite ? "★ · " : ""}
                          {t(`${item.tags_count ?? 0} tags`, `${item.tags_count ?? 0} 标签`)}
                        </p>
                        <div className="dup-item-actions">
                          <button type="button" className="btn ghost" onClick={() => openAsset(item)}>
                            {t("Inspect", "查看")}
                          </button>
                          <button
                            type="button"
                            className="btn danger ghost"
                            disabled={busy}
                            onClick={() => {
                              setBusy(true);
                              void api
                                .excludeAsset(item.id)
                                .then(() => load(0, false))
                                .finally(() => setBusy(false));
                            }}
                          >
                            <Trash size={13} />
                            <span>{t("Exclude", "排除副本")}</span>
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
          title={t("No media in this view", "当前分类下还没有资产")}
          action={
            <Link className="btn primary" to="/">
              {t("Back to Explore", "返回探索")}
            </Link>
          }
        >
          {t("Try switching filters or importing new media.", "切换上方分组或导入新的图片/视频。")}
        </Empty>
      ) : (
        <>
          <div className="library-grid">
            {assets.map((asset) => (
              <LibraryTile
                key={asset.id}
                asset={asset}
                checked={selectedIds.includes(asset.id)}
                onToggleCheck={() => toggleSelect(asset.id)}
                onOpen={() => openAsset(asset)}
                onToggleFavorite={() => void toggleFavorite(asset)}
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

      <AnimatePresence>
        {selectedIds.length > 0 ? (
          <motion.div
            className="batch-bar"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={spring}
          >
            <strong>{t(`${selectedIds.length} selected`, `已选 ${selectedIds.length} 项`)}</strong>
            <input
              className="input"
              style={{ width: 150, height: 32 }}
              value={batchTag}
              onChange={(e) => setBatchTag(e.target.value)}
              placeholder={t("Batch tag...", "批量标签...")}
            />
            <button type="button" className="btn" disabled={busy || !batchTag.trim()} onClick={() => void runBatch("tag")}>
              {t("Add Tag", "打标")}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void runBatch("favorite")}>
              <Star size={13} /> {t("Star", "收藏")}
            </button>
            {vaultUnlocked ? (
              <button type="button" className="btn" disabled={busy} onClick={() => void runBatch("private")}>
                <Lock size={13} /> {t("Protect", "移入保护")}
              </button>
            ) : null}
            <button type="button" className="btn" disabled={busy} onClick={() => void runBatch("vectorize")}>
              {t("Index", "建索引")}
            </button>
            <button type="button" className="btn danger ghost" disabled={busy} onClick={() => void runBatch("exclude")}>
              {t("Exclude", "排除")}
            </button>
            <button type="button" className="btn ghost" onClick={() => setSelectedIds([])}>
              {t("Cancel", "取消")}
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {screening ? (
          <ScreeningRoom
            key={screening.assetId}
            target={screening}
            items={assets.map(assetToScreening)}
            activeIndex={Math.max(0, assets.findIndex((a) => a.id === screening.assetId))}
            onSelectIndex={(idx) => {
              const next = assets[idx];
              if (next) setScreening(assetToScreening(next));
            }}
            onClose={closeScreening}
            onAssetChanged={() => void load(0, false)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
