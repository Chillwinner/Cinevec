import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle,
  Compass,
  Desktop,
  Eye,
  EyeSlash,
  FilmStrip,
  Funnel,
  HardDrives,
  ImageSquare,
  LockKey,
  MagnifyingGlass,
  PaperPlaneTilt,
  Shuffle,
  SpinnerGap,
  Star,
  UserCircle,
  Users,
  X,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl, getApiBaseUrl, setApiBaseUrl } from "../api";
import { readToken, writeToken } from "../authStorage";
import { usePrivacy } from "../PrivacyContext";
import type { Asset, PersonSummary, SearchHit } from "../types";
import { formatDuration } from "../utils/formatDuration";
import {
  isCapacitorNative,
  isTelegramUrl,
  loadMobilePrefs,
  saveMobilePrefs,
  type MobilePrefs,
} from "./mobileConfig";
import MobilePreviewModal, { type MobilePreviewTarget } from "./MobilePreviewModal";
import "./mobile-md3.css";

type MobileTab = "explore" | "library" | "people" | "node";

type DisplayCard = {
  id: string;
  assetId: string;
  title: string;
  kind: string;
  coverUrl: string | null;
  durationSeconds?: number | null;
  hitTime?: number | null;
  score?: number | null;
  sourceUrl?: string | null;
  storeOriginal?: boolean;
  isFavorite?: boolean;
  description?: string | null;
  tags?: string[];
};

const RECENT_SEARCHES_KEY = "cinevec_mobile_recent_searches";

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    return raw ? (JSON.parse(raw) as string[]).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(q: string): string[] {
  const cleaned = q.trim();
  if (!cleaned) return loadRecentSearches();
  const next = [cleaned, ...loadRecentSearches().filter((x) => x !== cleaned)].slice(0, 8);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export default function MobileApp() {
  const navigate = useNavigate();
  const { vaultUnlocked, pinConfigured: vaultEnabled, unlockVault, lockVault } = usePrivacy();

  const [tab, setTab] = useState<MobileTab>("explore");
  const [prefs, setPrefs] = useState<MobilePrefs>(() => loadMobilePrefs());
  const [safeBlur, setSafeBlur] = useState<boolean>(() => loadMobilePrefs().safeBlurDefault);
  const [peekingId, setPeekingId] = useState<string | null>(null);
  const [privacyLockedCurtain, setPrivacyLockedCurtain] = useState(false);

  // Server connection state
  const [serverUrlDraft, setServerUrlDraft] = useState(() => getApiBaseUrl());
  const [tokenDraft, setTokenDraft] = useState(() => readToken()?.token || "");
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [pingMsg, setPingMsg] = useState<string>("");

  // Explore / Search state
  const [query, setQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [exploreCards, setExploreCards] = useState<DisplayCard[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreError, setExploreError] = useState<string | null>(null);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [selectedPeople, setSelectedPeople] = useState<string[]>([]);
  const [excludedPeople, setExcludedPeople] = useState<string[]>([]);
  const [personMode, setPersonMode] = useState<"or" | "and">("or");
  const [exploreKind, setExploreKind] = useState<"" | "video" | "image">("");
  const [playableOnly, setPlayableOnly] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  // Library state
  const [libFilter, setLibFilter] = useState<"all" | "video" | "image" | "favorite" | "private">("all");
  const [libCards, setLibCards] = useState<DisplayCard[]>([]);
  const [libLoading, setLibLoading] = useState(false);
  const [libTotal, setLibTotal] = useState(0);

  // People state
  const [people, setPeople] = useState<PersonSummary[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);

  // Preview modal
  const [previewTarget, setPreviewTarget] = useState<MobilePreviewTarget | null>(null);

  // Hidden vault unlock dialog
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [vaultPin, setVaultPin] = useState("");
  const [vaultErr, setVaultErr] = useState<string | null>(null);
  const nodeLongPressTimer = useRef<number | null>(null);

  const thumbWidth = prefs.dataSaverThumbs ? 360 : undefined;

  const updatePref = useCallback(<K extends keyof MobilePrefs>(key: K, val: MobilePrefs[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: val };
      saveMobilePrefs(next);
      return next;
    });
  }, []);

  // Auto-lock curtain on background / screen switch
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && prefs.autoLockOnBackground) {
        if (vaultUnlocked) lockVault();
        setPrivacyLockedCurtain(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [prefs.autoLockOnBackground, vaultUnlocked, lockVault]);

  const checkHealth = useCallback(async () => {
    try {
      await api.health();
      setServerOnline(true);
      setPingMsg("已连接至服务端");
      return true;
    } catch {
      // Try fallback server URL automatically if configured
      if (prefs.fallbackServerUrl && prefs.fallbackServerUrl !== getApiBaseUrl()) {
        const prevUrl = getApiBaseUrl();
        setApiBaseUrl(prefs.fallbackServerUrl);
        try {
          await api.health();
          setServerUrlDraft(prefs.fallbackServerUrl);
          setServerOnline(true);
          setPingMsg("已自动切换至备用节点");
          return true;
        } catch {
          setApiBaseUrl(prevUrl);
        }
      }
      setServerOnline(false);
      setPingMsg("无法连接服务端，请检查节点地址");
      return false;
    }
  }, [prefs.fallbackServerUrl]);

  const mapAssetToCard = useCallback((a: Asset): DisplayCard => {
    return {
      id: a.id,
      assetId: a.id,
      title: a.display_name || a.object_key?.split("/").pop() || "未命名",
      kind: a.kind,
      coverUrl: a.cover_locator || a.video_cover_locator || `/api/assets/${a.id}/cover`,
      durationSeconds: a.duration_seconds,
      sourceUrl: a.source_url,
      storeOriginal: a.store_original,
      isFavorite: a.is_favorite,
      description: a.description,
      tags: a.tags,
    };
  }, []);

  const mapHitToCard = useCallback((h: SearchHit, idx: number): DisplayCard => {
    const topPreview = h.previews?.[0];
    const isVideo = h.kind === "video";
    return {
      id: `${h.asset_id}-${idx}`,
      assetId: h.asset_id,
      title: h.display_name || h.object_key?.split("/").pop() || "未命名",
      kind: h.kind,
      coverUrl: topPreview?.locator || h.video_cover_locator || `/api/assets/${h.asset_id}/cover`,
      durationSeconds: h.duration_seconds,
      hitTime: isVideo ? (topPreview?.time_seconds ?? h.time_seconds ?? null) : null,
      score: h.score,
      sourceUrl: h.source_url,
      storeOriginal: h.store_original,
      isFavorite: h.is_favorite,
      description: h.description,
      tags: h.tags,
    };
  }, []);

  const loadExploreFeed = useCallback(
    async (sort: "recent" | "random" = "recent") => {
      setExploreLoading(true);
      setExploreError(null);
      try {
        const res = await api.assets({
          excluded: false,
          kind: exploreKind || undefined,
          playableOnly: playableOnly || undefined,
          sort,
          limit: 30,
        });
        setExploreCards(res.items.map(mapAssetToCard));
      } catch (err) {
        setExploreError(err instanceof Error ? err.message : "加载失败，请检查服务端连接");
      } finally {
        setExploreLoading(false);
      }
    },
    [exploreKind, playableOnly, mapAssetToCard],
  );

  const loadPeople = useCallback(async () => {
    setPeopleLoading(true);
    try {
      const res = await api.people({ limit: 100 });
      setPeople(res.items || []);
    } catch {
      // ignore if face recognition is off
    } finally {
      setPeopleLoading(false);
    }
  }, []);

  const loadLibrary = useCallback(
    async (append = false) => {
      setLibLoading(true);
      try {
        const offset = append ? libCards.length : 0;
        const res = await api.assets({
          excluded: false,
          kind: libFilter === "video" || libFilter === "image" ? libFilter : undefined,
          favoriteOnly: libFilter === "favorite" ? true : undefined,
          privateOnly: libFilter === "private" ? true : undefined,
          playableOnly: playableOnly || undefined,
          sort: "recent",
          limit: 30,
          offset,
        });
        const mapped = res.items.map(mapAssetToCard);
        setLibCards((prev) => (append ? [...prev, ...mapped] : mapped));
        setLibTotal(res.total);
      } catch {
        // ignore
      } finally {
        setLibLoading(false);
      }
    },
    [libFilter, playableOnly, libCards.length, mapAssetToCard],
  );

  // Initial load
  useEffect(() => {
    void checkHealth().then((ok) => {
      if (ok) {
        void loadExploreFeed("recent");
        void loadPeople();
      }
    });
  }, [checkHealth, loadExploreFeed, loadPeople]);

  useEffect(() => {
    if (tab === "library") {
      void loadLibrary(false);
    } else if (tab === "people" && people.length === 0) {
      void loadPeople();
    }
  }, [tab, libFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function runSearch(e?: FormEvent, overrideQuery?: string, overridePeople?: string[]) {
    if (e) e.preventDefault();
    const q = (overrideQuery !== undefined ? overrideQuery : query).trim();
    const pIds = overridePeople !== undefined ? overridePeople : selectedPeople;
    if (!q && pIds.length === 0 && excludedPeople.length === 0) {
      await loadExploreFeed("recent");
      return;
    }
    setExploreLoading(true);
    setExploreError(null);
    if (q && !vaultUnlocked) {
      setRecentSearches(saveRecentSearch(q));
    }
    try {
      const res = await api.search(q, {
        top_n: 30,
        kind: exploreKind || null,
        person_ids: pIds.length > 0 ? pIds : undefined,
        person_mode: personMode,
        exclude_person_ids: excludedPeople.length > 0 ? excludedPeople : undefined,
        playable_only: playableOnly || undefined,
      });
      setExploreCards((res.items || []).map(mapHitToCard));
    } catch (err) {
      setExploreError(err instanceof Error ? err.message : "搜索失败");
    } finally {
      setExploreLoading(false);
    }
  }

  async function handleImageSearch(file: File | undefined) {
    if (!file) return;
    setExploreLoading(true);
    setExploreError(null);
    try {
      const res = await api.searchImage(file, {
        query: query.trim() || undefined,
        top_n: 30,
        kind: exploreKind || null,
        person_ids: selectedPeople.length > 0 ? selectedPeople : undefined,
        person_mode: personMode,
        exclude_person_ids: excludedPeople.length > 0 ? excludedPeople : undefined,
      });
      setExploreCards((res.items || []).map(mapHitToCard));
    } catch (err) {
      setExploreError(err instanceof Error ? err.message : "以图搜库失败");
    } finally {
      setExploreLoading(false);
    }
  }

  async function handleSaveNodeConfig(e: FormEvent) {
    e.preventDefault();
    setApiBaseUrl(serverUrlDraft);
    const tok = tokenDraft.trim();
    if (tok) {
      writeToken({ token: tok, username: "mobile" });
    }
    const ok = await checkHealth();
    if (ok) {
      void loadExploreFeed("recent");
      void loadPeople();
    }
  }

  async function handleToggleCardFavorite(card: DisplayCard, e: React.MouseEvent) {
    e.stopPropagation();
    const next = !card.isFavorite;
    setExploreCards((prev) => prev.map((c) => (c.assetId === card.assetId ? { ...c, isFavorite: next } : c)));
    setLibCards((prev) => prev.map((c) => (c.assetId === card.assetId ? { ...c, isFavorite: next } : c)));
    try {
      await api.batchAssets([card.assetId], next ? "favorite" : "unfavorite");
    } catch {
      // revert on failure
      setExploreCards((prev) => prev.map((c) => (c.assetId === card.assetId ? { ...c, isFavorite: !next } : c)));
      setLibCards((prev) => prev.map((c) => (c.assetId === card.assetId ? { ...c, isFavorite: !next } : c)));
    }
  }

  function handlePersonTap(personId: string) {
    setExcludedPeople((prev) => prev.filter((x) => x !== personId));
    setSelectedPeople((prev) => (prev.includes(personId) ? prev.filter((x) => x !== personId) : [...prev, personId]));
  }

  function handlePersonExclude(personId: string) {
    setSelectedPeople((prev) => prev.filter((x) => x !== personId));
    setExcludedPeople((prev) => (prev.includes(personId) ? prev.filter((x) => x !== personId) : [...prev, personId]));
  }

  async function handleUnlockVaultSubmit(e: FormEvent) {
    e.preventDefault();
    setVaultErr(null);
    try {
      await unlockVault(vaultPin);
      setVaultPin("");
      setVaultModalOpen(false);
      void loadExploreFeed("recent");
    } catch (err) {
      setVaultErr(err instanceof Error ? err.message : "密码错误");
    }
  }

  const activeFilterCount = useMemo(
    () => selectedPeople.length + excludedPeople.length + (exploreKind ? 1 : 0) + (playableOnly ? 1 : 0),
    [selectedPeople.length, excludedPeople.length, exploreKind, playableOnly],
  );

  function renderCard(card: DisplayCard) {
    const isBlurred = safeBlur && peekingId !== card.id;
    const isTg = isTelegramUrl(card.sourceUrl);
    const thumbSrc = card.coverUrl ? authorizedMediaUrl(card.coverUrl, { width: thumbWidth }) : "";

    return (
      <article
        key={card.id}
        className="md3-media-card"
        onClick={() =>
          setPreviewTarget({
            assetId: card.assetId,
            title: card.title,
            kind: card.kind,
            startTime: card.hitTime,
            coverUrl: card.coverUrl,
            sourceUrl: card.sourceUrl,
            storeOriginal: card.storeOriginal,
            isFavorite: card.isFavorite,
            durationSeconds: card.durationSeconds,
            description: card.description,
            tags: card.tags,
          })
        }
        onPointerDown={() => {
          if (safeBlur) setPeekingId(card.id);
        }}
        onPointerUp={() => setPeekingId(null)}
        onPointerLeave={() => setPeekingId(null)}
        onPointerCancel={() => setPeekingId(null)}
      >
        <div className="md3-thumb-box">
          {thumbSrc ? (
            <img
              className={`md3-thumb-img${isBlurred ? " blurred" : ""}`}
              src={thumbSrc}
              alt={card.title}
              loading="lazy"
            />
          ) : null}

          {isTg ? (
            <span className="md3-badge-tl">
              <PaperPlaneTilt size={11} weight="fill" /> TG
            </span>
          ) : null}

          {card.kind === "video" && card.durationSeconds ? (
            <span className="md3-badge-tr">{formatDuration(card.durationSeconds)}</span>
          ) : null}

          {card.kind === "video" && card.hitTime != null && card.hitTime > 0 ? (
            <span className="md3-badge-bl">▶ {formatDuration(card.hitTime)}</span>
          ) : null}

          <button
            type="button"
            className={`md3-fav-btn${card.isFavorite ? " active" : ""}`}
            onClick={(e) => void handleToggleCardFavorite(card, e)}
            aria-label="收藏"
          >
            <Star size={16} weight={card.isFavorite ? "fill" : "regular"} />
          </button>
        </div>

        <div className="md3-card-meta">
          <div className="md3-card-title">{card.title}</div>
          <div className="md3-card-sub">
            <span>{card.kind === "video" ? "视频" : "图片"}</span>
            {card.score != null ? <span>{Math.round(card.score * 100)}%</span> : null}
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="md3-app">
      {/* MD3 Small Top App Bar */}
      <header className="md3-topbar">
        <div className="md3-topbar-brand">
          <span className={`md3-brand-dot${serverOnline === false ? " offline" : ""}`} />
          <h1 className="md3-topbar-title">
            {tab === "explore"
              ? "CineVec"
              : tab === "library"
                ? "媒体片库"
                : tab === "people"
                  ? "人物"
                  : "节点与设置"}
          </h1>
        </div>
        <div className="md3-topbar-actions">
          {tab === "explore" ? (
            <button
              type="button"
              className="md3-icon-btn"
              onClick={() => void loadExploreFeed("random")}
              title="随机漫步"
            >
              <Shuffle size={20} />
            </button>
          ) : null}
          <button
            type="button"
            className={`md3-icon-btn${safeBlur ? " active" : ""}`}
            onClick={() => setSafeBlur((v) => !v)}
            title={safeBlur ? "关闭防窥模糊" : "开启防窥模糊（长按卡片可单张偷窥）"}
          >
            {safeBlur ? <EyeSlash size={20} /> : <Eye size={20} />}
          </button>
          {vaultUnlocked ? (
            <button
              type="button"
              className="md3-icon-btn active"
              onClick={() => lockVault()}
              title="立即锁定隐私空间"
            >
              <LockKey size={20} weight="fill" />
            </button>
          ) : null}
        </div>
      </header>

      {/* Main Scrollable Stage */}
      <main className={`md3-body${tab === "explore" ? " with-searchbar" : ""}`}>
        {/* TAB 1: EXPLORE */}
        {tab === "explore" ? (
          <>
            {(selectedPeople.length > 0 || excludedPeople.length > 0 || exploreKind || playableOnly) ? (
              <div className="md3-chips-row">
                {exploreKind ? (
                  <button type="button" className="md3-chip active" onClick={() => setExploreKind("")}>
                    {exploreKind === "video" ? "仅视频" : "仅图片"} <X size={13} />
                  </button>
                ) : null}
                {playableOnly ? (
                  <button type="button" className="md3-chip active" onClick={() => setPlayableOnly(false)}>
                    仅本地可播 <X size={13} />
                  </button>
                ) : null}
                {selectedPeople.map((pid) => {
                  const p = people.find((x) => x.id === pid);
                  return (
                    <button key={pid} type="button" className="md3-chip active" onClick={() => handlePersonTap(pid)}>
                      {p?.name || "人物"} <X size={13} />
                    </button>
                  );
                })}
                {excludedPeople.map((pid) => {
                  const p = people.find((x) => x.id === pid);
                  return (
                    <button key={pid} type="button" className="md3-chip danger" onClick={() => handlePersonExclude(pid)}>
                      排除: {p?.name || "人物"} <X size={13} />
                    </button>
                  );
                })}
              </div>
            ) : null}

            {exploreError ? (
              <div className="md3-card-group" style={{ padding: 14, color: "var(--md-danger)", fontSize: 13 }}>
                {exploreError}
              </div>
            ) : null}

            {exploreLoading ? (
              <div className="md3-empty">
                <SpinnerGap size={28} className="md3-spin" style={{ color: "var(--md-primary)" }} />
                <div style={{ marginTop: 10 }}>服务端运算检索中...</div>
              </div>
            ) : exploreCards.length === 0 ? (
              <div className="md3-empty">
                <div style={{ fontSize: 15, fontWeight: 500, color: "var(--md-on-surface)" }}>暂无匹配结果</div>
                <div style={{ marginTop: 6 }}>在下方输入画面描述，或前往「节点」确认服务器连接</div>
              </div>
            ) : (
              <div className="md3-grid">{exploreCards.map(renderCard)}</div>
            )}
          </>
        ) : null}

        {/* TAB 2: LIBRARY */}
        {tab === "library" ? (
          <>
            <div className="md3-chips-row">
              {(
                [
                  ["all", "全部"],
                  ["video", "视频"],
                  ["image", "图片"],
                  ["favorite", "收藏"],
                  ...(vaultUnlocked ? [["private", "隐私空间"]] : []),
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`md3-chip${libFilter === k ? " active" : ""}`}
                  onClick={() => setLibFilter(k as typeof libFilter)}
                >
                  {label}
                </button>
              ))}
            </div>

            {libLoading && libCards.length === 0 ? (
              <div className="md3-empty">
                <SpinnerGap size={28} className="md3-spin" style={{ color: "var(--md-primary)" }} />
              </div>
            ) : libCards.length === 0 ? (
              <div className="md3-empty">当前分类下暂无媒体</div>
            ) : (
              <>
                <div className="md3-grid">{libCards.map(renderCard)}</div>
                {libCards.length < libTotal ? (
                  <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
                    <button
                      type="button"
                      className="md3-btn tonal"
                      disabled={libLoading}
                      onClick={() => void loadLibrary(true)}
                    >
                      {libLoading ? "加载中..." : `加载更多 (${libCards.length}/${libTotal})`}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {/* TAB 3: PEOPLE */}
        {tab === "people" ? (
          peopleLoading ? (
            <div className="md3-empty">
              <SpinnerGap size={28} className="md3-spin" style={{ color: "var(--md-primary)" }} />
            </div>
          ) : people.length === 0 ? (
            <div className="md3-empty">暂未聚类出人物</div>
          ) : (
            <div className="md3-people-grid">
              {people.map((p) => (
                <div
                  key={p.id}
                  className="md3-person-card"
                  onClick={() => {
                    setSelectedPeople([p.id]);
                    setExcludedPeople([]);
                    setTab("explore");
                    void runSearch(undefined, query, [p.id]);
                  }}
                >
                  {p.avatar_url ? (
                    <img
                      className={`md3-person-avatar${safeBlur ? " blurred" : ""}`}
                      src={authorizedMediaUrl(p.avatar_url)}
                      alt={p.name || p.display_name || "人物"}
                    />
                  ) : (
                    <UserCircle size={64} weight="duotone" color="#94a3b8" />
                  )}
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 500,
                      textAlign: "center",
                      width: "100%",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {p.name || `人物 ${p.id.slice(0, 4)}`}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--md-on-surface-var)" }}>{p.asset_count} 项</div>
                </div>
              ))}
            </div>
          )
        ) : null}

        {/* TAB 4: NODE & SETTINGS (Clash Meta MD3 Grouped Cards) */}
        {tab === "node" ? (
          <>
            <div className="md3-section-label">服务端节点（零本地运算）</div>
            <form className="md3-card-group" style={{ padding: 16 }} onSubmit={(e) => void handleSaveNodeConfig(e)}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                <CheckCircle
                  size={18}
                  weight="fill"
                  color={serverOnline ? "var(--md-success)" : "var(--md-danger)"}
                />
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  {pingMsg || (serverOnline ? "节点在线" : "未连接")}
                </span>
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={{ display: "block", fontSize: 12, color: "var(--md-on-surface-var)", marginBottom: 4 }}>
                  主服务器地址（局域网留空则连当前域名，APK 填如 http://192.168.1.10:8008）
                </label>
                <input
                  className="md3-input"
                  value={serverUrlDraft}
                  onChange={(e) => setServerUrlDraft(e.target.value)}
                  placeholder="http://192.168.1.10:8008"
                />
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={{ display: "block", fontSize: 12, color: "var(--md-on-surface-var)", marginBottom: 4 }}>
                  备用外网 / Tailscale 地址（可选，断连自动切换）
                </label>
                <input
                  className="md3-input"
                  value={prefs.fallbackServerUrl}
                  onChange={(e) => updatePref("fallbackServerUrl", e.target.value)}
                  placeholder="http://100.x.y.z:8008"
                />
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: 12, color: "var(--md-on-surface-var)", marginBottom: 4 }}>
                  API Token（在 PC 端设置页生成，留空则沿用当前登录态）
                </label>
                <input
                  className="md3-input"
                  type="password"
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                  placeholder="cv_..."
                />
              </div>

              <button type="submit" className="md3-btn filled" style={{ width: "100%" }}>
                保存并测试连接
              </button>
            </form>

            <div className="md3-section-label">隐私与播放习惯</div>
            <div className="md3-card-group">
              <div className="md3-list-row">
                <div className="md3-list-row-text">
                  <div className="md3-list-row-title">切后台自动遮罩上锁</div>
                  <div className="md3-list-row-sub">切回微信或锁屏瞬间模糊屏幕并锁定隐私空间</div>
                </div>
                <button
                  type="button"
                  className={`md3-switch${prefs.autoLockOnBackground ? " on" : ""}`}
                  onClick={() => updatePref("autoLockOnBackground", !prefs.autoLockOnBackground)}
                  aria-label="切后台自动上锁"
                />
              </div>

              <div className="md3-list-row">
                <div className="md3-list-row-text">
                  <div className="md3-list-row-title">视频点播默认静音</div>
                  <div className="md3-list-row-sub">公共场合打开视频防外放社死</div>
                </div>
                <button
                  type="button"
                  className={`md3-switch${prefs.defaultMuted ? " on" : ""}`}
                  onClick={() => updatePref("defaultMuted", !prefs.defaultMuted)}
                  aria-label="视频默认静音"
                />
              </div>

              <div className="md3-list-row">
                <div className="md3-list-row-text">
                  <div className="md3-list-row-title">启动默认开启防窥模糊</div>
                  <div className="md3-list-row-sub">列表图全部高斯模糊，长按单张卡片可临时清晰偷窥</div>
                </div>
                <button
                  type="button"
                  className={`md3-switch${prefs.safeBlurDefault ? " on" : ""}`}
                  onClick={() => {
                    const next = !prefs.safeBlurDefault;
                    updatePref("safeBlurDefault", next);
                    setSafeBlur(next);
                  }}
                  aria-label="默认防窥模糊"
                />
              </div>

              <div className="md3-list-row">
                <div className="md3-list-row-text">
                  <div className="md3-list-row-title">移动省流缩略图（360px WebP）</div>
                  <div className="md3-list-row-sub">服务端按需压缩封面，节省 60% 以上移动流量</div>
                </div>
                <button
                  type="button"
                  className={`md3-switch${prefs.dataSaverThumbs ? " on" : ""}`}
                  onClick={() => updatePref("dataSaverThumbs", !prefs.dataSaverThumbs)}
                  aria-label="省流缩略图"
                />
              </div>
            </div>

            {!isCapacitorNative() ? (
              <div className="md3-card-group">
                <button
                  type="button"
                  className="md3-list-row"
                  style={{ width: "100%", background: "transparent", border: "none", textAlign: "left", cursor: "pointer" }}
                  onClick={() => navigate("/")}
                >
                  <div className="md3-list-row-text">
                    <div className="md3-list-row-title">切换到 PC 桌面版影院界面</div>
                    <div className="md3-list-row-sub">仅在浏览器预览模式下显示</div>
                  </div>
                  <Desktop size={20} color="var(--md-on-surface-var)" />
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </main>

      {/* Bottom Floating MD3 Search Pill (Explore Tab only) */}
      {tab === "explore" ? (
        <div className="md3-search-dock">
          <form className="md3-search-pill" onSubmit={(e) => void runSearch(e)}>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                void handleImageSearch(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <button
              type="button"
              className="md3-icon-btn"
              style={{ width: 34, height: 34 }}
              onClick={() => imageInputRef.current?.click()}
              title="以图搜库"
            >
              <ImageSquare size={19} />
            </button>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="描述脑海里的画面或动作..."
            />
            {query ? (
              <button
                type="button"
                className="md3-icon-btn"
                style={{ width: 30, height: 30 }}
                onClick={() => {
                  setQuery("");
                  void loadExploreFeed("recent");
                }}
              >
                <X size={16} />
              </button>
            ) : null}
            <button
              type="button"
              className={`md3-icon-btn${activeFilterCount > 0 ? " active" : ""}`}
              style={{ width: 36, height: 36, position: "relative" }}
              onClick={() => setFilterSheetOpen(true)}
              title="人物与筛选"
            >
              <Funnel size={18} />
            </button>
            <button type="submit" className="md3-search-send" aria-label="搜索">
              <MagnifyingGlass size={18} weight="bold" />
            </button>
          </form>
        </div>
      ) : null}

      {/* MD3 Bottom Navigation Bar */}
      <nav className="md3-navbar">
        {(
          [
            ["explore", "探索", Compass],
            ["library", "片库", FilmStrip],
            ["people", "人物", Users],
            ["node", "节点", HardDrives],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              className={`md3-nav-item${active ? " active" : ""}`}
              onClick={() => setTab(id)}
              onPointerDown={() => {
                if (id === "node" && vaultEnabled && !vaultUnlocked) {
                  nodeLongPressTimer.current = window.setTimeout(() => {
                    setVaultModalOpen(true);
                  }, 650);
                }
              }}
              onPointerUp={() => {
                if (nodeLongPressTimer.current) {
                  window.clearTimeout(nodeLongPressTimer.current);
                  nodeLongPressTimer.current = null;
                }
              }}
              onPointerLeave={() => {
                if (nodeLongPressTimer.current) {
                  window.clearTimeout(nodeLongPressTimer.current);
                  nodeLongPressTimer.current = null;
                }
              }}
            >
              <span className="md3-nav-indicator">
                <Icon size={21} weight={active ? "fill" : "regular"} />
              </span>
              <span className="md3-nav-label">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Filter & People Bottom Sheet */}
      {filterSheetOpen ? (
        <div className="md3-sheet-backdrop" onClick={() => setFilterSheetOpen(false)}>
          <div className="md3-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="md3-sheet-handle" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <strong style={{ fontSize: 16 }}>筛选与人物</strong>
              <button
                type="button"
                className="md3-btn tonal"
                style={{ height: 32, padding: "0 14px", fontSize: 13 }}
                onClick={() => {
                  setFilterSheetOpen(false);
                  void runSearch();
                }}
              >
                应用筛选
              </button>
            </div>

            {recentSearches.length > 0 ? (
              <>
                <div className="md3-section-label">最近搜索</div>
                <div className="md3-chips-row">
                  {recentSearches.map((rs) => (
                    <button
                      key={rs}
                      type="button"
                      className="md3-chip"
                      onClick={() => {
                        setQuery(rs);
                        setFilterSheetOpen(false);
                        void runSearch(undefined, rs);
                      }}
                    >
                      {rs}
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            <div className="md3-section-label">媒体类型与播放</div>
            <div className="md3-chips-row">
              {(
                [
                  ["", "全部"],
                  ["video", "仅视频"],
                  ["image", "仅图片"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`md3-chip${exploreKind === k ? " active" : ""}`}
                  onClick={() => setExploreKind(k)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className={`md3-chip${playableOnly ? " active" : ""}`}
                onClick={() => setPlayableOnly((v) => !v)}
              >
                仅本地可播
              </button>
            </div>

            {people.length > 0 ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                  <div className="md3-section-label">人物（点击选中 · 右键/长按排除）</div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      className={`md3-chip${personMode === "or" ? " active" : ""}`}
                      style={{ height: 26, fontSize: 11, padding: "0 10px" }}
                      onClick={() => setPersonMode("or")}
                    >
                      任意 OR
                    </button>
                    <button
                      type="button"
                      className={`md3-chip${personMode === "and" ? " active" : ""}`}
                      style={{ height: 26, fontSize: 11, padding: "0 10px" }}
                      onClick={() => setPersonMode("and")}
                    >
                      同框 AND
                    </button>
                  </div>
                </div>
                <div className="md3-people-grid" style={{ marginTop: 8 }}>
                  {people.slice(0, 18).map((p) => {
                    const isSel = selectedPeople.includes(p.id);
                    const isEx = excludedPeople.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`md3-person-card${isSel ? " selected" : isEx ? " excluded" : ""}`}
                        onClick={() => handlePersonTap(p.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          handlePersonExclude(p.id);
                        }}
                      >
                        {p.avatar_url ? (
                          <img
                            className="md3-person-avatar"
                            style={{ width: 46, height: 46 }}
                            src={authorizedMediaUrl(p.avatar_url)}
                            alt={p.name || p.display_name || "人物"}
                          />
                        ) : (
                          <UserCircle size={46} weight="duotone" color="#94a3b8" />
                        )}
                        <div style={{ fontSize: 12, textAlign: "center" }}>{p.name || p.id.slice(0, 4)}</div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Hidden Vault Unlock Sheet */}
      {vaultModalOpen ? (
        <div className="md3-sheet-backdrop" onClick={() => setVaultModalOpen(false)}>
          <form className="md3-sheet" onClick={(e) => e.stopPropagation()} onSubmit={(e) => void handleUnlockVaultSubmit(e)}>
            <div className="md3-sheet-handle" />
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>解锁受保护空间</div>
            <input
              className="md3-input"
              type="password"
              value={vaultPin}
              onChange={(e) => setVaultPin(e.target.value)}
              placeholder="输入隐私空间密码..."
              autoFocus
            />
            {vaultErr ? <div style={{ color: "var(--md-danger)", fontSize: 12, marginTop: 6 }}>{vaultErr}</div> : null}
            <button type="submit" className="md3-btn filled" style={{ width: "100%", marginTop: 14 }}>
              解锁
            </button>
          </form>
        </div>
      ) : null}

      {/* Online Preview & Telegram Deep-Link Modal */}
      {previewTarget ? (
        <MobilePreviewModal
          target={previewTarget}
          defaultMuted={prefs.defaultMuted}
          onClose={() => setPreviewTarget(null)}
          onToggleFavorite={(assetId, next) => {
            setExploreCards((prev) => prev.map((c) => (c.assetId === assetId ? { ...c, isFavorite: next } : c)));
            setLibCards((prev) => prev.map((c) => (c.assetId === assetId ? { ...c, isFavorite: next } : c)));
          }}
        />
      ) : null}

      {/* Auto-Lock Privacy Curtain */}
      {privacyLockedCurtain ? (
        <div className="md3-privacy-curtain">
          <LockKey size={44} weight="duotone" color="var(--md-primary)" />
          <div style={{ fontSize: 18, fontWeight: 600 }}>CineVec 已自动保护画面</div>
          <div style={{ fontSize: 13, color: "var(--md-on-surface-var)" }}>检测到切换后台，点击下方恢复浏览</div>
          <button
            type="button"
            className="md3-btn filled"
            style={{ marginTop: 8, minWidth: 160 }}
            onClick={() => setPrivacyLockedCurtain(false)}
          >
            继续浏览
          </button>
        </div>
      ) : null}
    </div>
  );
}
