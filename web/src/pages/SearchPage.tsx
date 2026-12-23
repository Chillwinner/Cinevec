import { AnimatePresence, motion } from "motion/react";
import {
  type ChangeEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import {
  ArrowCounterClockwise,
  ArrowRight,
  ArrowUpRight,
  ClockCounterClockwise,
  Crop,
  Cube,
  FilmStrip,
  ImageSquare,
  MagnifyingGlass,
  Plus,
  SlidersHorizontal,
  Sparkle,
  SpinnerGap,
  SquaresFour,
  Star,
  User,
  X,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../api";
import { usePrivacy } from "../PrivacyContext";
import { translate, useI18n, type Lang } from "../i18n";
import { SEARCH_EXAMPLES } from "../i18nDict";
import CinemaSelect from "../components/CinemaSelect";
import ImageCropModal from "../components/ImageCropModal";
import ArcIndicator from "../cinema/ArcIndicator";
import CinemaCarousel, { type CinemaCarouselHandle, type CinemaSlideItem } from "../cinema/CinemaCarousel";
import SemanticGalaxy from "../cinema/SemanticGalaxy";
import ScreeningRoom, { type ScreeningTarget } from "../cinema/ScreeningRoom";
import AddFlow from "../components/AddFlow";
import { AnimatedNumber, Banner, Empty, Segmented } from "../components/ui";
import { formatScrubTime, useVideoScrub } from "../components/useVideoScrub";
import { EASE, spring } from "../motion";
import { formatDuration } from "../utils/formatDuration";
import type { Asset, DetectedFaceChoice, GalaxyNode, GalaxyResponse, LexicalHit, PersonSummary, PopularTag, SearchHit, SearchResponse, SystemStatus } from "../types";

type Mode = "semantic" | "face" | "lexical";
type SearchScope = "all" | "visual" | "plot";
type HitFilter = "all" | "image" | "video";
type ViewMode = "cinema" | "galaxy" | "grid";

function getSourceLabel(lang: Lang, key: string) {
  const map: Record<string, [string, string]> = {
    visual: ["Visual Match", "画面命中"],
    plot: ["Plot Match", "剧情命中"],
    subtitle: ["Subtitle", "字幕"],
    face: ["Face Match", "人脸匹配"],
    mixed: ["Visual + Plot", "画面 + 剧情"],
    visual_only: ["Visual only", "仅画面"],
    plot_only: ["Plot only", "仅剧情"],
    visual_and_plot: ["Visual + Plot", "画面 + 剧情"],
    exact_code: ["Exact Code", "编号精确命中"],
    subtitle_only: ["Subtitle only", "仅字幕"],
    visual_and_subtitle: ["Visual + Subtitle", "画面 + 字幕"],
  };
  const pair = map[key];
  return pair ? translate(lang, pair[0], pair[1]) : key;
}

function fileName(item: { display_name?: string; object_key: string }) {
  return item.display_name || item.object_key.split("/").pop() || item.object_key;
}

function hitToTarget(hit: SearchHit): ScreeningTarget {
  const cover = hit.previews[0]?.locator || `/api/previews/${hit.asset_id}/frames/0`;
  const rawSource = hit.hit_source || hit.hit_method;
  return {
    assetId: hit.asset_id,
    kind: hit.kind,
    title: fileName(hit),
    coverLocator: cover,
    videoCoverLocator: hit.video_cover_locator ?? cover,
    description: hit.description ?? "",
    sourceUrl: hit.source_url ?? null,
    storeOriginal: hit.store_original ?? (hit.origin ? hit.origin === "hosted" : undefined),
    startSeconds: rawSource === "plot" ? null : hit.time_seconds,
    sourceMissing: hit.source_available === false,
    score: hit.score,
    hitSource: rawSource,
    subtitleExcerpt: hit.subtitle_excerpt,
    plotExcerpt: hit.plot_excerpt ?? null,
    plotScore: hit.plot_score ?? null,
    visualScore: hit.visual_score ?? null,
    series: hit.series ?? null,
    attributes: hit.attributes ?? null,
    objectKey: hit.object_key,
    collection: hit.collection,
    dim: hit.dim,
    modelId: hit.model_id,
    tags: hit.tags ?? [],
    isFavorite: hit.is_favorite,
    isPrivate: hit.is_private,
    durationSeconds: hit.duration_seconds ?? null,
    lastPositionSeconds: hit.last_position_seconds ?? null,
    previews: hit.previews,
  };
}

function assetToTarget(item: LexicalHit | Asset): ScreeningTarget {
  const cover = item.cover_locator || `/api/previews/${item.id}/frames/0`;
  return {
    assetId: item.id,
    kind: item.kind,
    title: fileName(item),
    coverLocator: cover,
    videoCoverLocator: item.video_cover_locator || item.cover_locator || cover,
    description: item.description ?? "",
    sourceUrl: item.source_url ?? null,
    storeOriginal: item.store_original ?? (item.origin ? item.origin === "hosted" : undefined),
    sourceMissing: item.source_deleted === true,
    objectKey: item.object_key,
    tags: item.tags ?? [],
    isFavorite: item.is_favorite,
    isPrivate: item.is_private,
    excluded: item.excluded,
    durationSeconds: item.duration_seconds ?? null,
    lastPositionSeconds: item.last_position_seconds ?? null,
    series: item.series ?? null,
    attributes: item.attributes ?? null,
  };
}

function scoreFill(score: number) {
  return Math.max(0, Math.min(1, score));
}

function RotatingPlaceholder({ examples }: { examples: string[] }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % examples.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [examples.length]);

  return (
    <span className="ghost-placeholder" aria-hidden="true">
      <AnimatePresence mode="wait">
        <motion.span
          key={examples[index]}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.32, ease: EASE }}
        >
          {t(`e.g. ${examples[index]}`, `例如：${examples[index]}`)}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const VIEW_MODE_STORAGE_KEY = "cinevec_view_mode";
const DENSE_GRID_STORAGE_KEY = "cinevec_grid_dense";
const HISTORY_STORAGE_KEY = "cinevec_search_history";

export default function SearchPage() {
  const { lang, t } = useI18n();
  const { incognito, vaultUnlocked } = usePrivacy();
  const carouselRef = useRef<CinemaCarouselHandle | null>(null);
  const [denseGrid, setDenseGrid] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DENSE_GRID_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [popularTags, setPopularTags] = useState<PopularTag[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string").slice(0, 8) : [];
    } catch {
      return [];
    }
  });
  const [historyOpen, setHistoryOpen] = useState(false);

  const [viewMode, setViewModeState] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (saved === "grid" || saved === "cinema") return saved;
    } catch {
      // ignore storage errors
    }
    return "cinema";
  });
  const setViewMode = useCallback((next: ViewMode) => {
    setViewModeState(next);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [mode, setMode] = useState<Mode>("semantic");
  const [searchScope, setSearchScope] = useState<SearchScope>("all");
  const [query, setQuery] = useState("");
  const [topN, setTopN] = useState(20);
  const [threshold, setThreshold] = useState<string>("0");
  const [tuneOpen, setTuneOpen] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [lexicalItems, setLexicalItems] = useState<LexicalHit[] | null>(null);
  const [lexicalNote, setLexicalNote] = useState<string | null>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [detectedFaces, setDetectedFaces] = useState<DetectedFaceChoice[]>([]);
  const [selectedFaceIndex, setSelectedFaceIndex] = useState<number | null>(null);
  const [faceMessage, setFaceMessage] = useState<string | null>(null);
  const [peopleList, setPeopleList] = useState<PersonSummary[]>([]);
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [excludePersonIds, setExcludePersonIds] = useState<string[]>([]);
  const [personMode, setPersonMode] = useState<"or" | "and">("or");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [pluginIds, setPluginIds] = useState<string[]>([]);
  const [pluginFilter, setPluginFilter] = useState<string>("");
  const [durationBucket, setDurationBucket] = useState<"all" | "short" | "medium" | "long">("all");
  const [ratingMin, setRatingMin] = useState<number>(0);
  const [aspectBucket, setAspectBucket] = useState<string>("");
  const [unwatchedOnly, setUnwatchedOnly] = useState(false);
  const [playableOnly, setPlayableOnly] = useState(false);
  const [excludeTagsInput, setExcludeTagsInput] = useState("");
  const [cropOpen, setCropOpen] = useState(false);
  const [personPickerOpen, setPersonPickerOpen] = useState(false);
  const [personFilterQuery, setPersonFilterQuery] = useState("");

  const [libraryTotal, setLibraryTotal] = useState<number | null>(null);
  const [indexedTotal, setIndexedTotal] = useState<number | null>(null);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [showcaseAssets, setShowcaseAssets] = useState<Asset[]>([]);

  const [hitFilter, setHitFilter] = useState<HitFilter>("all");
  const [screening, setScreening] = useState<ScreeningTarget | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const internalDragRef = useRef(false);
  const dragDepthRef = useRef(0);

  const [activeIndex, setActiveIndex] = useState(0);
  const [scrollFloat, setScrollFloat] = useState(0);
  const [galaxyData, setGalaxyData] = useState<GalaxyResponse | null>(null);
  const [galaxyLoading, setGalaxyLoading] = useState(false);

  useEffect(() => {
    if (viewMode !== "galaxy") return;
    if (galaxyData !== null) return;
    let cancelled = false;
    setGalaxyLoading(true);
    void api
      .galaxy({ limit: 120 })
      .then((res) => {
        if (!cancelled) setGalaxyData(res);
      })
      .catch(() => {
        if (!cancelled) setGalaxyData({ nodes: [], links: [], semantic_ready: false, node_count: 0, vector_count: 0 });
      })
      .finally(() => {
        if (!cancelled) setGalaxyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, galaxyData]);

  const loadBootstrap = useCallback(() => {
    void api.status().then(setStatus).catch(() => setStatus(null));
    void api
      .getSettings()
      .then((s) => {
        if (s.search?.top_n) setTopN(s.search.top_n);
      })
      .catch(() => undefined);
    void api
      .people({ limit: 100 })
      .then((data) => setPeopleList(data.items || []))
      .catch(() => setPeopleList([]));
    void api
      .pluginIds()
      .then((data) => setPluginIds(data.items || []))
      .catch(() => setPluginIds([]));
    void api
      .popularTags(undefined, 30)
      .then((data) => setPopularTags(data.items || []))
      .catch(() => setPopularTags([]));
    void api.assets({ limit: 1 }).then((data) => setLibraryTotal(data.total)).catch(() => setLibraryTotal(null));
    void api.assets({ limit: 1, indexed: true }).then((data) => setIndexedTotal(data.total)).catch(() => setIndexedTotal(null));
    void api.assets({ limit: 1, pending: true }).then((data) => setPendingTotal(data.total)).catch(() => setPendingTotal(0));
    void api
      .assets({ limit: 24, excluded: false })
      .then((data) => {
        const visual = (data.items || []).filter((item) => item.kind === "image" || item.kind === "video");
        visual.sort((a, b) => Number(Boolean(b.vectorize)) - Number(Boolean(a.vectorize)));
        setShowcaseAssets(visual);
      })
      .catch(() => setShowcaseAssets([]));
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // 全局 Ctrl+V 粘贴图片直接搜画面或切人脸搜
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          event.preventDefault();
          const ext = blob.type.split("/")[1] || "png";
          const file = new File([blob], `clipboard-${Date.now()}.${ext}`, { type: blob.type });
          setPickedImage(file);
          setMode((cur) => (cur === "lexical" ? "semantic" : cur));
          setError(null);
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const milvusReady = ["ok", "configured"].includes(status?.milvus.status || "");
  const modelReady =
    ["ok", "ready"].includes(status?.embedding_model.status || "") ||
    Boolean(status?.embedding_model.inference_ready);
  const connected = Boolean(milvusReady && modelReady);

  function resetResults() {
    setError(null);
    setResult(null);
    setLexicalItems(null);
    setLexicalNote(null);
    setDetectedFaces([]);
    setSelectedFaceIndex(null);
    setFaceMessage(null);
    setHitFilter("all");
    setActiveIndex(0);
    setScrollFloat(0);
  }

  function setPickedImage(file: File | null) {
    setImageFile(file);
    setDetectedFaces([]);
    setSelectedFaceIndex(null);
    setFaceMessage(null);
    setImagePreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  function onPickImage(event: ChangeEvent<HTMLInputElement>) {
    setPickedImage(event.target.files?.[0] ?? null);
  }

  const selectedPeople = useMemo(() => {
    const idSet = new Set(selectedPersonIds);
    return peopleList.filter((p) => idSet.has(p.id));
  }, [peopleList, selectedPersonIds]);

  const excludedPeople = useMemo(() => {
    const idSet = new Set(excludePersonIds);
    return peopleList.filter((p) => idSet.has(p.id));
  }, [peopleList, excludePersonIds]);

  const parsedExcludeTags = useMemo(
    () => excludeTagsInput.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
    [excludeTagsInput],
  );

  function togglePersonSelection(pid: string) {
    setExcludePersonIds((prev) => prev.filter((id) => id !== pid));
    setSelectedPersonIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid],
    );
  }

  function toggleExcludePerson(pid: string) {
    setSelectedPersonIds((prev) => prev.filter((id) => id !== pid));
    setExcludePersonIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid],
    );
  }

  async function shuffleShowcase() {
    try {
      const data = await api.shuffleAssets({
        favoriteOnly: favoriteOnly || undefined,
        pluginId: pluginFilter || undefined,
        minDuration: durationBucket === "medium" ? 60 : durationBucket === "long" ? 300 : undefined,
        maxDuration: durationBucket === "short" ? 60 : durationBucket === "medium" ? 300 : undefined,
        ratingMin: ratingMin || undefined,
        aspectBucket: aspectBucket || undefined,
        unwatched: unwatchedOnly || undefined,
        playableOnly: playableOnly || undefined,
        limit: 24,
      });
      setShowcaseAssets(data.items || []);
      setActiveIndex(0);
      setScrollFloat(0);
    } catch {
      // ignore
    }
  }

  const filteredPeople = useMemo(() => {
    const q = personFilterQuery.trim().toLowerCase();
    if (!q) return peopleList;
    return peopleList.filter(
      (p) => (p.name || "").toLowerCase().includes(q) || p.display_name.toLowerCase().includes(q),
    );
  }, [peopleList, personFilterQuery]);

  const durationRange =
    durationBucket === "short"
      ? { min_duration: 0, max_duration: 60 }
      : durationBucket === "medium"
        ? { min_duration: 60, max_duration: 300 }
        : durationBucket === "long"
          ? { min_duration: 300, max_duration: null }
          : {};

  const extra = {
    top_n: topN,
    score_threshold: (() => {
      const n = Number(threshold);
      if (threshold.trim() === "" || Number.isNaN(n) || n <= 0) return null;
      return n;
    })(),
    ...(selectedPersonIds.length > 0 ? { person_ids: selectedPersonIds, person_mode: personMode } : {}),
    ...(excludePersonIds.length > 0 ? { exclude_person_ids: excludePersonIds } : {}),
    ...(favoriteOnly ? { favorite_only: true } : {}),
    ...(pluginFilter ? { plugin_id: pluginFilter } : {}),
    ...(ratingMin > 0 ? { rating_min: ratingMin } : {}),
    ...(aspectBucket ? { aspect_bucket: aspectBucket } : {}),
    ...(unwatchedOnly ? { unwatched: true } : {}),
    ...(playableOnly ? { playable_only: true } : {}),
    ...(parsedExcludeTags.length > 0 ? { exclude_tags: parsedExcludeTags } : {}),
    ...(mode === "semantic" && !imageFile ? { search_scope: searchScope } : {}),
    ...durationRange,
  };

  const canSubmit =
    mode === "face"
      ? Boolean(imageFile)
      : mode === "semantic"
        ? Boolean(imageFile || query.trim())
        : Boolean(query.trim());

  const runActiveSearch = useCallback(async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "semantic") {
        if (imageFile) {
          setResult(await api.searchImage(imageFile, { ...extra, query: query.trim() || undefined }));
        } else {
          setResult(await api.search(query, extra));
        }
      } else if (mode === "face") {
        if (!imageFile) return;
        const data = await api.searchFace(imageFile, { ...extra, face_index: selectedFaceIndex });
        setResult(data);
        setDetectedFaces(data.detected_faces || []);
        setSelectedFaceIndex(data.selected_face_index ?? (data.detected_faces?.length ? 0 : null));
        setFaceMessage(data.message || null);
      } else {
        const data = await api.lexicalSearch(query);
        setLexicalNote((data.notes || []).join(" "));
        setLexicalItems(data.items as LexicalHit[]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No results, or search is not connected yet", "未找到匹配结果，或搜索服务未就绪"));
    } finally {
      setBusy(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode, query, imageFile, selectedFaceIndex, topN, threshold, personMode,
    selectedPersonIds, excludePersonIds, favoriteOnly, pluginFilter, durationBucket,
    ratingMin, aspectBucket, unwatchedOnly, playableOnly, parsedExcludeTags, searchScope,
  ]);

  const filterKey = `${favoriteOnly}-${pluginFilter}-${durationBucket}-${ratingMin}-${aspectBucket}-${unwatchedOnly}-${playableOnly}-${excludePersonIds.join(",")}-${selectedPersonIds.join(",")}-${personMode}-${parsedExcludeTags.join(",")}-${searchScope}`;
  const prevFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterKeyRef.current === filterKey) return;
    prevFilterKeyRef.current = filterKey;
    if (!result || !canSubmit || busy) return;
    const timer = window.setTimeout(() => {
      void runActiveSearch();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [filterKey, result, canSubmit, busy, runActiveSearch]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setTuneOpen(false);
    setPersonPickerOpen(false);
    setHistoryOpen(false);
    const trimmed = query.trim();
    if (trimmed && !incognito && !vaultUnlocked) {
      setSearchHistory((prev) => {
        const next = [trimmed, ...prev.filter((x) => x !== trimmed)].slice(0, 8);
        try {
          window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
    resetResults();
    try {
      if (mode === "semantic") {
        if (imageFile) {
          setResult(await api.searchImage(imageFile, { ...extra, query: query.trim() || undefined }));
        } else {
          setResult(await api.search(query, extra));
        }
      } else if (mode === "face") {
        if (!imageFile) return;
        const data = await api.searchFace(imageFile, { ...extra, face_index: selectedFaceIndex });
        setResult(data);
        setDetectedFaces(data.detected_faces || []);
        setSelectedFaceIndex(data.selected_face_index ?? (data.detected_faces?.length ? 0 : null));
        setFaceMessage(data.message || null);
      } else {
        const data = await api.lexicalSearch(query);
        setLexicalNote((data.notes || []).join(" "));
        setLexicalItems(data.items as LexicalHit[]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No results, or search is not connected yet", "未找到匹配结果，或搜索服务未就绪"));
    } finally {
      setBusy(false);
    }
  }

  async function selectDetectedFace(idx: number) {
    if (!imageFile || busy) return;
    setSelectedFaceIndex(idx);
    setBusy(true);
    setError(null);
    try {
      const data = await api.searchFace(imageFile, { ...extra, face_index: idx });
      setResult(data);
      setDetectedFaces(data.detected_faces || []);
      setSelectedFaceIndex(data.selected_face_index ?? idx);
      setFaceMessage(data.message || null);
      setActiveIndex(0);
      setScrollFloat(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Face search failed", "人脸搜索失败"));
    } finally {
      setBusy(false);
    }
  }

  async function searchSimilar(file: File) {
    setMode("semantic");
    setPickedImage(file);
    setScreening(null);
    setBusy(true);
    resetResults();
    try {
      setResult(await api.searchImage(file, extra));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No results, or search is not connected yet", "未找到匹配结果，或搜索服务未就绪"));
    } finally {
      setBusy(false);
    }
  }

  function spotlight(event: ReactPointerEvent<HTMLFormElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
  }

  const searched = Boolean(result || lexicalItems);
  const canVisual = Boolean(connected && (indexedTotal ?? 0) > 0);

  const visibleHits = useMemo(() => {
    const items = result?.items || [];
    if (hitFilter === "all") return items;
    return items.filter((item) => item.kind === hitFilter);
  }, [result, hitFilter]);

  // 将当前视图数据（语义检索结果 / 词法匹配 / 馆藏展映）统一映射为 3D 轮播与放映室靶点
  const { slides, screeningMap } = useMemo(() => {
    const nextSlides: CinemaSlideItem[] = [];
    const map = new Map<string, ScreeningTarget>();

    if (result) {
      for (const hit of visibleHits) {
        const target = hitToTarget(hit);
        const rawHitSrc = hit.hit_source || hit.hit_method;
        nextSlides.push({
          id: hit.asset_id,
          assetId: hit.asset_id,
          title: target.title,
          kind: hit.kind,
          coverUrl: target.coverLocator || `/api/previews/${hit.asset_id}/frames/0`,
          score: hit.score,
          timeSeconds: hit.kind === "video" && rawHitSrc !== "plot" ? hit.time_seconds : null,
          hitSource: getSourceLabel(lang, rawHitSrc || "visual"),
          hitRaw: rawHitSrc,
          series: hit.series ?? null,
          subtitleExcerpt: hit.plot_excerpt || hit.subtitle_excerpt,
          sourceMissing: hit.source_available === false,
        });
        map.set(hit.asset_id, target);
      }
    } else if (lexicalItems) {
      for (const item of lexicalItems) {
        const target = assetToTarget(item);
        nextSlides.push({
          id: item.id,
          assetId: item.id,
          title: target.title,
          kind: item.kind,
          coverUrl: target.coverLocator || `/api/previews/${item.id}/frames/0`,
          hitSource: item.vectorize ? t("Indexed", "已建索引") : t("Catalog only", "未建索引"),
          sourceMissing: item.source_deleted === true,
        });
        map.set(item.id, target);
      }
    } else {
      for (const item of showcaseAssets) {
        const target = assetToTarget(item);
        nextSlides.push({
          id: item.id,
          assetId: item.id,
          title: target.title,
          kind: item.kind,
          coverUrl: target.coverLocator || `/api/previews/${item.id}/frames/0`,
          hitSource: item.vectorize ? t("Archive Reel", "全部推荐") : t("Pending index", "待建立索引"),
          sourceMissing: item.source_deleted === true,
        });
        map.set(item.id, target);
      }
    }

    return { slides: nextSlides, screeningMap: map };
  }, [result, visibleHits, lexicalItems, showcaseAssets, lang, t]);

  const openSlideById = useCallback(
    (assetId: string) => {
      const target = screeningMap.get(assetId);
      if (target) setScreening(target);
    },
    [screeningMap],
  );

  const openActiveSlide = useCallback(() => {
    if (!slides.length) return;
    const item = slides[((activeIndex % slides.length) + slides.length) % slides.length];
    if (item) openSlideById(item.assetId);
  }, [slides, activeIndex, openSlideById]);

  const galaxyHighlightIds = useMemo(() => {
    if (result) {
      return new Set(visibleHits.map((h) => h.asset_id));
    }
    if (lexicalItems) {
      return new Set(lexicalItems.map((it) => it.id));
    }
    return null;
  }, [result, visibleHits, lexicalItems]);

  const openGalaxyNode = useCallback(
    (node: GalaxyNode) => {
      const existing = screeningMap.get(node.id);
      if (existing) {
        setScreening(existing);
        return;
      }
      setScreening({
        assetId: node.id,
        kind: node.kind,
        title: node.title,
        coverLocator: node.cover_locator ?? null,
        videoCoverLocator: node.video_cover_locator ?? node.cover_locator ?? null,
        series: node.series ?? null,
        tags: node.tags ?? [],
        rating: node.rating ?? 0,
        isFavorite: node.is_favorite ?? false,
        durationSeconds: node.duration_seconds ?? null,
      });
      void api
        .asset(node.id)
        .then((full) => {
          setScreening((cur) => (cur && cur.assetId === node.id ? assetToTarget(full) : cur));
        })
        .catch(() => undefined);
    },
    [screeningMap],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (viewMode !== "cinema" || screening || addOpen) return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        carouselRef.current?.step(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        carouselRef.current?.step(1);
      } else if (event.key === "Enter" && slides.length > 0) {
        event.preventDefault();
        openActiveSlide();
      } else if ((event.key === "s" || event.key === "S") && slides.length > 0) {
        event.preventDefault();
        const current = slides[((activeIndex % slides.length) + slides.length) % slides.length];
        if (current) {
          const target = screeningMap.get(current.assetId);
          if (target) {
            const nextFav = !target.isFavorite;
            target.isFavorite = nextFav;
            void api.updateAsset(current.assetId, { is_favorite: nextFav }).catch(() => undefined);
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode, screening, addOpen, slides.length, openActiveSlide]);

  let idleEmpty: { title: string; body: string; action?: { to: string; label: string } } | null = null;
  if (!searched && !error && !busy && slides.length === 0) {
    if ((libraryTotal ?? 0) === 0) {
      idleEmpty = {
        title: t("Library is empty", "资料库还是空的"),
        body: t(
          "Click Import below to index a MinIO bucket or upload local videos and images.",
          "点击下方「添加」引入 MinIO 桶或上传本地影片图片。",
        ),
      };
    } else if (!canVisual) {
      idleEmpty = {
        title: t("Visual search is not ready yet", "暂不支持按画面搜索"),
        body: connected
          ? pendingTotal > 0
            ? t("Files are still extracting frames or embeddings. You can search by filename or tags in the meantime.", "有文件还在抽帧或编码。可以先用「文件名 / 标签」。")
            : t("Only catalog-only assets are in the library. Search them by filename/tags, or click Index in Library for visual search.", "库里有仅登记的文件。文件名或标签能搜到它们；要按画面搜，到资料库点「加入检索」。")
          : t("Text and image search require both the embedding model and Milvus to be ready. You can use Lexical search meanwhile.", "文字和图片搜索需要模型和索引都接通。可以先用「文件名 / 标签」。"),
        action: connected
          ? pendingTotal > 0
            ? { to: "/activity", label: t("Go to Activity", "去任务中心") }
            : { to: "/library", label: t("Go to Library", "去资料库") }
          : { to: "/settings", label: t("Go to Settings", "去设置") },
      };
    }
  }

  // Track internal page drags & always clear drop overlay on dragend/drop/blur
  useEffect(() => {
    const onDragStart = () => {
      internalDragRef.current = true;
    };
    const resetDrag = () => {
      internalDragRef.current = false;
      dragDepthRef.current = 0;
      setDragOver(false);
    };
    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("dragend", resetDrag, true);
    window.addEventListener("drop", resetDrag, true);
    window.addEventListener("blur", resetDrag);
    return () => {
      window.removeEventListener("dragstart", onDragStart, true);
      window.removeEventListener("dragend", resetDrag, true);
      window.removeEventListener("drop", resetDrag, true);
      window.removeEventListener("blur", resetDrag);
    };
  }, []);

  function isExternalFileDrag(dt: DataTransfer | null): boolean {
    if (!dt || internalDragRef.current) return false;
    const types = Array.from(dt.types || []);
    if (!types.includes("Files")) return false;
    if (dt.items && dt.items.length > 0) {
      return Array.from(dt.items).some((it) => it.kind === "file");
    }
    return true;
  }

  return (
    <div
      className={`cinema-explore-root${viewMode === "cinema" ? " mode-cinema" : " mode-grid"}${dragOver ? " dragging-file" : ""}`}
      onDragEnter={(event) => {
        if (!isExternalFileDrag(event.dataTransfer)) return;
        event.preventDefault();
        dragDepthRef.current += 1;
        setDragOver(true);
      }}
      onDragOver={(event) => {
        if (!isExternalFileDrag(event.dataTransfer)) return;
        event.preventDefault();
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={() => {
        if (dragDepthRef.current > 0) {
          dragDepthRef.current -= 1;
        }
        if (dragDepthRef.current <= 0) {
          dragDepthRef.current = 0;
          setDragOver(false);
        }
      }}
      onDrop={(event) => {
        dragDepthRef.current = 0;
        setDragOver(false);
        if (internalDragRef.current) {
          internalDragRef.current = false;
          return;
        }
        const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/"));
        if (!file) return;
        event.preventDefault();
        if (mode !== "face") setMode("semantic");
        setPickedImage(file);
        resetResults();
      }}
    >
      {/* 顶部影院状态与视图切换条 */}
      <div className="cinema-stage-hud">
        <div className="stage-hud-left">
          {result ? (
            <div className="stage-status-chip">
              <span className="status-tag">{result.kind === "face" ? "FACE MATCH" : "SEMANTIC CUT"}</span>
              <strong>{visibleHits.length}</strong>
              <span>{t("matching frames", "个相近画面")}</span>
            </div>
          ) : lexicalItems ? (
            <div className="stage-status-chip">
              <span className="status-tag">LEXICAL MATCH</span>
              <strong>{lexicalItems.length}</strong>
              <span>{t("matching assets", "条结果")}</span>
            </div>
          ) : (
            <div className="stage-status-chip">
              <span className="status-tag">ARCHIVE REEL</span>
              <span>
                {libraryTotal != null ? <AnimatedNumber value={libraryTotal} /> : "—"} {t("in library", "在库")} ·{" "}
                {indexedTotal != null ? <AnimatedNumber value={indexedTotal} /> : "—"} {t("searchable", "可搜")}
              </span>
              {pendingTotal > 0 ? <span className="stage-pending-dot">{pendingTotal} {t("processing", "处理中")}</span> : null}
            </div>
          )}

          {result ? (
            <div className="stage-filter-row">
              <Segmented
                id="hit-filter"
                ariaLabel={t("Filter results", "结果筛选")}
                value={hitFilter}
                onChange={setHitFilter}
                options={[
                  { value: "all", label: t("All", "全部") },
                  { value: "image", label: t("Images", "图片") },
                  { value: "video", label: t("Videos", "视频") },
                ]}
              />
            </div>
          ) : null}

          {searched ? (
            <button type="button" className="stage-reset-btn" onClick={resetResults}>
              <ArrowCounterClockwise size={13} />
              <span>{t("Back to Reel", "返回首页")}</span>
            </button>
          ) : null}
        </div>

        <div className="stage-hud-right">
          {viewMode === "grid" ? (
            <button
              type="button"
              className={`stage-reset-btn${denseGrid ? " active" : ""}`}
              onClick={() => {
                setDenseGrid((cur) => {
                  const next = !cur;
                  try {
                    window.localStorage.setItem(DENSE_GRID_STORAGE_KEY, next ? "1" : "0");
                  } catch {
                    // ignore
                  }
                  return next;
                });
              }}
              title={t("Toggle 4-col / 6-col compact grid", "切换 4 列 / 6 列紧凑网格")}
            >
              <span>{denseGrid ? t("6 Cols", "6 列紧凑") : t("4 Cols", "4 列标准")}</span>
            </button>
          ) : null}
          {!searched && showcaseAssets.length > 1 ? (
            <button
              type="button"
              className="stage-reset-btn"
              onClick={() => void shuffleShowcase()}
              title={t("Shuffle archive reel", "随机换一批")}
            >
              <ArrowCounterClockwise size={13} />
              <span>{t("Shuffle", "换一批")}</span>
            </button>
          ) : null}
          <div className="view-mode-switch" data-tour="view-toggle" role="group" aria-label={t("View mode", "视图切换")}>
            <button
              type="button"
              className={viewMode === "cinema" ? "active" : ""}
              onClick={() => setViewMode("cinema")}
            >
              <Cube size={14} weight={viewMode === "cinema" ? "fill" : "regular"} />
              <span>{t("3D Cinema", "3D 影院")}</span>
            </button>
            <button
              type="button"
              className={viewMode === "galaxy" ? "active" : ""}
              onClick={() => setViewMode("galaxy")}
            >
              <Sparkle size={14} weight={viewMode === "galaxy" ? "fill" : "regular"} />
              <span>{t("Galaxy", "星海")}</span>
            </button>
            <button
              type="button"
              className={viewMode === "grid" ? "active" : ""}
              onClick={() => setViewMode("grid")}
            >
              <SquaresFour size={14} weight={viewMode === "grid" ? "fill" : "regular"} />
              <span>{t("Film Grid", "网格视图")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 错误提示浮条 */}
      <AnimatePresence>
        {error ? (
          <motion.div
            key="error"
            className="stage-error-float"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
          >
            <Banner kind="warn" title={t("Search incomplete", "检索未完成")}>{error}</Banner>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* 主舞台：3D WebGL 曲面柱面影院 OR 胶片暗室网格 */}
      {viewMode === "cinema" ? (
        <section className="cinema-webgl-stage" aria-label={t("3D Cinema Film Corridor", "3D 电影胶片走廊")}>
          {busy ? (
            <div className="stage-center-state">
              <SpinnerGap size={28} className="spin" />
              <p>{t("Traversing semantic vector space...", "正在搜索...")}</p>
            </div>
          ) : slides.length > 0 ? (
            <>
              <CinemaCarousel
                ref={carouselRef}
                items={slides}
                paused={Boolean(screening || addOpen)}
                onActiveChange={(idx, flt) => {
                  setActiveIndex(idx);
                  setScrollFloat(flt);
                }}
                onSelect={(item) => openSlideById(item.assetId)}
              />
              <div className="stage-arc-slot">
                <ArcIndicator
                  items={slides}
                  activeIndex={activeIndex}
                  scrollFloat={scrollFloat}
                  onPrev={() => carouselRef.current?.step(-1)}
                  onNext={() => carouselRef.current?.step(1)}
                  onSelectActive={openActiveSlide}
                />
              </div>
            </>
          ) : idleEmpty ? (
            <div className="stage-center-state">
              <Empty
                title={idleEmpty.title}
                action={
                  idleEmpty.action ? (
                    <Link className="btn" to={idleEmpty.action.to}>{idleEmpty.action.label}</Link>
                  ) : (
                    <button type="button" className="btn primary" onClick={() => setAddOpen(true)}>
                      {t("Import Media", "添加资源")}
                    </button>
                  )
                }
              >
                {idleEmpty.body}
              </Empty>
            </div>
          ) : (
            <div className="stage-center-state">
              <Empty title={t("No frames match this filter", "当前筛选条件没有匹配画面")}>
                <button type="button" className="btn" onClick={resetResults}>{t("Show Full Reel", "显示全部")}</button>
              </Empty>
            </div>
          )}
        </section>
      ) : viewMode === "galaxy" ? (
        <section className="cinema-webgl-stage" aria-label={t("3D Semantic Galaxy", "3D 语义星海")}>
          {galaxyLoading && !galaxyData ? (
            <div className="stage-center-state">
              <SpinnerGap size={28} className="spin" />
              <p>{t("Projecting semantic constellation...", "正在构建语义星海...")}</p>
            </div>
          ) : galaxyData && galaxyData.nodes.length > 0 ? (
            <SemanticGalaxy
              nodes={galaxyData.nodes}
              links={galaxyData.links}
              semanticReady={galaxyData.semantic_ready}
              highlightIds={galaxyHighlightIds}
              paused={Boolean(screening || addOpen)}
              onSelect={openGalaxyNode}
            />
          ) : (
            <div className="stage-center-state">
              <Empty
                title={t("No stars in the galaxy yet", "星海暂时还是空的")}
                action={
                  <button type="button" className="btn primary" onClick={() => setAddOpen(true)}>
                    {t("Import Media", "添加资源")}
                  </button>
                }
              >
                {t("Import images or videos to illuminate your semantic constellation.", "导入图片或视频后，即可在这里漫游你的语义星海。")}
              </Empty>
            </div>
          )}
        </section>
      ) : (
        <section className="cinema-grid-stage">
          {busy ? (
            <SearchSkeleton />
          ) : result ? (
            <div className="results">
              {result.items.length === 0 ? (
                <Empty title={t("No similar frames or subtitles found", "没有找到相近的画面或字幕")} action={<Link className="btn" to="/library">{t("Go to Library", "去资料库")}</Link>}>
                  {t(
                    "Low-confidence results are never padded in. For catalog-only assets, try Lexical search by filename or tags.",
                    "不会为了凑满数量硬塞不相近的内容。库里若有仅登记的文件，用「文件名或标签」找。",
                  )}
                </Empty>
              ) : (
                <>
                  {visibleHits.length > 0 ? (
                    <div className="result-block">
                      <div className="result-block-head">
                        <span className="eyebrow">
                          {hitFilter === "image"
                            ? t("Image Frames", "图片")
                            : hitFilter === "video"
                              ? t("Video Reels", "视频")
                              : t("Ranked Matches", "相关度排序")}
                        </span>
                        <span className="result-count">{visibleHits.length}</span>
                      </div>
                      <div className={`hit-grid${denseGrid ? " dense" : ""}`}>
                        {visibleHits.map((item, index) => (
                          <SearchHitCard key={item.asset_id} item={item} index={index} onOpen={setScreening} />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="hint">{t("No hits in this category.", "这一类里没有结果。")}</p>
                  )}
                </>
              )}
            </div>
          ) : lexicalItems ? (
            <div className="results">
              {lexicalNote ? <p className="hint" style={{ marginBottom: 16 }}>{lexicalNote}</p> : null}
              {lexicalItems.length === 0 ? (
                <Empty title={t("No matching filename or tag", "没有这个名字或标签")} action={<Link className="btn" to="/library">{t("Go to Library", "去资料库")}</Link>}>
                  {t("Lexical search uses substring matching and does not auto-correct typos.", "这是包含匹配，不会理解错别字。")}
                </Empty>
              ) : (
                <div className={`hit-grid${denseGrid ? " dense" : ""}`}>
                  {lexicalItems.map((item, index) => (
                    <LexicalHitCard key={item.id} item={item} index={index} onOpen={setScreening} />
                  ))}
                </div>
              )}
            </div>
          ) : slides.length > 0 ? (
            <div className="results">
              <div className="result-block-head" style={{ marginBottom: 18 }}>
                <span className="eyebrow">{t("ARCHIVE SHOWCASE · RECENT MEDIA", "最近添加")}</span>
                <span className="result-count">{slides.length}</span>
              </div>
              <div className={`hit-grid${denseGrid ? " dense" : ""}`}>
                {showcaseAssets.map((item, index) => (
                  <LexicalHitCard key={item.id} item={item as LexicalHit} index={index} onOpen={setScreening} />
                ))}
              </div>
            </div>
          ) : idleEmpty ? (
            <Empty
              title={idleEmpty.title}
              action={
                idleEmpty.action ? (
                  <Link className="btn" to={idleEmpty.action.to}>{idleEmpty.action.label}</Link>
                ) : (
                  <button type="button" className="btn primary" onClick={() => setAddOpen(true)}>{t("Import Media", "添加资源")}</button>
                )
              }
            >
              {idleEmpty.body}
            </Empty>
          ) : null}
        </section>
      )}

      {/* 底部悬浮导演控制台（Director Search Dock） */}
      <div className="director-dock-wrap">
        {mode === "face" && (detectedFaces.length > 0 || faceMessage) ? (
          <div className="face-picker-bar" role="region" aria-label={t("Detected faces", "检测到的人脸")}>
            {detectedFaces.length > 0 ? (
              <>
                <span className="face-picker-label">
                  {t("Detected faces", "检测到的人脸")} ({detectedFaces.length}):
                </span>
                {detectedFaces.map((df) => (
                  <button
                    key={df.index}
                    type="button"
                    className={`face-choice-btn${selectedFaceIndex === df.index ? " active" : ""}`}
                    onClick={() => void selectDetectedFace(df.index)}
                    disabled={busy}
                  >
                    <img src={df.crop_data_url} alt="" />
                    <span>#{df.index + 1}</span>
                  </button>
                ))}
              </>
            ) : (
              <span className="face-picker-label">{faceMessage}</span>
            )}
          </div>
        ) : null}

        <AnimatePresence>
          {personPickerOpen && mode === "semantic" ? (
            <motion.div
              className="person-picker-popover"
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: EASE }}
            >
              <div className="person-picker-head">
                <label className="person-picker-search">
                  <MagnifyingGlass size={14} />
                  <input
                    autoFocus
                    value={personFilterQuery}
                    onChange={(e) => setPersonFilterQuery(e.target.value)}
                    placeholder={t("Search person by name...", "输入人物名字模糊查找...")}
                  />
                  {personFilterQuery ? (
                    <button
                      type="button"
                      className="dock-icon-btn"
                      onClick={() => setPersonFilterQuery("")}
                      aria-label={t("Clear filter", "清空筛选")}
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </label>
                {selectedPersonIds.length > 1 ? (
                  <div className="person-mode-switch" role="group" aria-label={t("Match mode", "匹配逻辑")}>
                    <button
                      type="button"
                      className={personMode === "or" ? "active" : ""}
                      onClick={() => setPersonMode("or")}
                      title={t("Union: match any selected person", "包含任一：匹配任意选中人物")}
                    >
                      {t("OR", "包含任一")}
                    </button>
                    <button
                      type="button"
                      className={personMode === "and" ? "active" : ""}
                      onClick={() => setPersonMode("and")}
                      title={t("Intersection: co-appearance of all selected", "同时出现：所有选中人物同框")}
                    >
                      {t("AND", "同时出现")}
                    </button>
                  </div>
                ) : null}
                {selectedPersonIds.length > 0 || excludePersonIds.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="btn ghost"
                      style={{ height: 34, padding: "0 10px", fontSize: 12 }}
                      onClick={() => {
                        setSelectedPersonIds([]);
                        setExcludePersonIds([]);
                      }}
                    >
                      {t(`Clear (${selectedPersonIds.length + excludePersonIds.length})`, `清空 (${selectedPersonIds.length + excludePersonIds.length})`)}
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      style={{ height: 34, padding: "0 12px", fontSize: 12 }}
                      onClick={() => setPersonPickerOpen(false)}
                    >
                      {t("Done", "完成")}
                    </button>
                  </>
                ) : null}
              </div>
              <div className="person-picker-list">
                {filteredPeople.length === 0 ? (
                  <span className="dock-tune-hint" style={{ gridColumn: "1 / -1", padding: "6px 2px" }}>
                    {peopleList.length === 0
                      ? t("No clustered people yet. Import photos or videos with faces first.", "暂无已聚类人物，导入含人脸的图片或视频后即可在此按头像选择。")
                      : t("No matching people found.", "没有匹配的人物。")}
                  </span>
                ) : (
                  filteredPeople.map((p) => {
                    const isSelected = selectedPersonIds.includes(p.id);
                    const isExcluded = excludePersonIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`person-picker-item${isSelected ? " active" : ""}${isExcluded ? " excluded" : ""}`}
                        onClick={() => togglePersonSelection(p.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            togglePersonSelection(p.id);
                          }
                        }}
                      >
                        {p.avatar_url ? (
                          <img className="person-picker-avatar" src={authorizedMediaUrl(p.avatar_url)} alt={p.display_name} />
                        ) : (
                          <span className="person-picker-avatar">
                            <User size={16} />
                          </span>
                        )}
                        <span className="person-picker-meta">
                          <span className="person-picker-name">{p.display_name}</span>
                          <span className="person-picker-count">
                            {isExcluded ? t("Excluded", "已排除") : `${p.asset_count} ${t("items", "条素材")}`}
                          </span>
                        </span>
                        <button
                          type="button"
                          className={`person-exclude-btn${isExcluded ? " active" : ""}`}
                          title={isExcluded ? t("Undo exclude", "取消排除") : t("Exclude this person", "排除此人")}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExcludePerson(p.id);
                          }}
                        >
                          −
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {tuneOpen && mode !== "lexical" ? (
            <motion.div
              className="director-tune-popover"
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.2, ease: EASE }}
            >
              <label className="dock-tune-field">
                <span>{t("Top N", "返回数量")}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={topN}
                  onChange={(e) => setTopN(Number(e.target.value) || 20)}
                />
              </label>
              <div className="dock-tune-pills">
                <span>{t("Strictness", "匹配精度")}</span>
                <div className="person-mode-switch">
                  {[
                    { val: "0", label: t("Loose", "宽松") },
                    { val: "0.22", label: t("Balanced", "适中") },
                    { val: "0.32", label: t("Strict", "严格") },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      className={threshold === opt.val ? "active" : ""}
                      onClick={() => setThreshold(opt.val)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className={`dock-filter-pill${favoriteOnly ? " active" : ""}`}
                onClick={() => setFavoriteOnly((v) => !v)}
              >
                ★ {t("Starred", "仅收藏")}
              </button>
              <CinemaSelect
                compact
                value={durationBucket}
                options={[
                  { value: "all", label: t("Any duration", "不限时长") },
                  { value: "short", label: t("Short (<1m)", "短视频 <1分") },
                  { value: "medium", label: t("Medium (1-5m)", "中视频 1-5分") },
                  { value: "long", label: t("Long (>5m)", "长视频 >5分") },
                ]}
                onChange={(val) => setDurationBucket(val as "all" | "short" | "medium" | "long")}
                ariaLabel={t("Duration", "时长")}
              />
              {pluginIds.length > 0 ? (
                <CinemaSelect
                  compact
                  value={pluginFilter}
                  options={[
                    { value: "", label: t("All sources", "全部来源") },
                    ...pluginIds.map((pid) => ({ value: pid, label: pid })),
                  ]}
                  onChange={(val) => setPluginFilter(val)}
                  ariaLabel={t("Source plugin", "来源插件")}
                />
              ) : null}
              <CinemaSelect
                compact
                value={String(ratingMin)}
                options={[
                  { value: "0", label: t("Any rating", "不限评分") },
                  { value: "3", label: "3★+" },
                  { value: "4", label: "4★+" },
                  { value: "5", label: "5★" },
                ]}
                onChange={(val) => setRatingMin(Number(val) || 0)}
                ariaLabel={t("Minimum rating", "最低评分")}
              />
              <CinemaSelect
                compact
                value={aspectBucket}
                options={[
                  { value: "", label: t("Any aspect", "不限画幅") },
                  { value: "landscape", label: t("Landscape 16:9", "横屏") },
                  { value: "portrait", label: t("Portrait 9:16", "竖屏") },
                  { value: "square", label: t("Square", "方图") },
                ]}
                onChange={(val) => setAspectBucket(val)}
                ariaLabel={t("Aspect ratio", "画幅比例")}
              />
              <button
                type="button"
                className={`dock-filter-pill${unwatchedOnly ? " active" : ""}`}
                onClick={() => setUnwatchedOnly((v) => !v)}
              >
                {t("Unwatched", "未观看")}
              </button>
              <button
                type="button"
                className={`dock-filter-pill${playableOnly ? " active" : ""}`}
                onClick={() => setPlayableOnly((v) => !v)}
              >
                {t("Playable only", "仅可在线播放")}
              </button>
              <input
                type="text"
                className="input"
                style={{ width: 150, height: 32, fontSize: 12, padding: "0 10px" }}
                value={excludeTagsInput}
                onChange={(e) => setExcludeTagsInput(e.target.value)}
                placeholder={t("Exclude tags (-tag1,tag2)", "排除标签（逗号分隔）")}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>

        {mode === "semantic" &&
        (selectedPeople.length > 0 ||
          excludedPeople.length > 0 ||
          ratingMin > 0 ||
          Boolean(aspectBucket) ||
          unwatchedOnly ||
          playableOnly ||
          parsedExcludeTags.length > 0) &&
        !personPickerOpen ? (
          <div className="selected-people-bar" role="region" aria-label={t("Active filters", "已选过滤条件")}>
            {selectedPeople.map((p) => (
              <span key={p.id} className="person-filter-chip">
                {p.avatar_url ? (
                  <img src={authorizedMediaUrl(p.avatar_url)} alt="" />
                ) : (
                  <User size={13} />
                )}
                <span>{p.display_name}</span>
                <button
                  type="button"
                  onClick={() => togglePersonSelection(p.id)}
                  aria-label={t("Remove person filter", "移除人物过滤")}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            {excludedPeople.map((p) => (
              <span key={`ex-${p.id}`} className="person-filter-chip is-exclude">
                <span>− {p.display_name}</span>
                <button
                  type="button"
                  onClick={() => toggleExcludePerson(p.id)}
                  aria-label={t("Remove excluded person", "取消排除人物")}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            {parsedExcludeTags.map((tg) => (
              <span key={`extag-${tg}`} className="person-filter-chip is-exclude">
                <span>− #{tg}</span>
              </span>
            ))}
            {ratingMin > 0 ? (
              <span className="person-filter-chip">
                <span>{ratingMin}★+</span>
                <button type="button" onClick={() => setRatingMin(0)} aria-label="Clear rating">
                  <X size={12} />
                </button>
              </span>
            ) : null}
            {aspectBucket ? (
              <span className="person-filter-chip">
                <span>{aspectBucket}</span>
                <button type="button" onClick={() => setAspectBucket("")} aria-label="Clear aspect">
                  <X size={12} />
                </button>
              </span>
            ) : null}
            {unwatchedOnly ? (
              <span className="person-filter-chip">
                <span>{t("Unwatched", "未看")}</span>
                <button type="button" onClick={() => setUnwatchedOnly(false)} aria-label="Clear unwatched">
                  <X size={12} />
                </button>
              </span>
            ) : null}
            {playableOnly ? (
              <span className="person-filter-chip">
                <span>{t("Playable", "可播放")}</span>
                <button type="button" onClick={() => setPlayableOnly(false)} aria-label="Clear playable">
                  <X size={12} />
                </button>
              </span>
            ) : null}
            <button
              type="button"
              className="person-filter-chip"
              onClick={() => {
                setSelectedPersonIds([]);
                setExcludePersonIds([]);
                setRatingMin(0);
                setAspectBucket("");
                setUnwatchedOnly(false);
                setPlayableOnly(false);
                setExcludeTagsInput("");
              }}
              style={{ cursor: "pointer", opacity: 0.78 }}
            >
              <span>{t("Clear all", "清空")}</span>
            </button>
          </div>
        ) : null}

        <form className="director-dock" onSubmit={onSubmit} onPointerMove={spotlight}>
          {historyOpen && !incognito && !vaultUnlocked && searchHistory.length > 0 ? (
            <div className="search-history-popover">
              <span className="search-history-label">{t("Recent", "最近")}</span>
              <div className="search-history-chips">
                {searchHistory.map((h) => (
                  <button
                    type="button"
                    key={h}
                    className="search-history-chip"
                    onClick={() => {
                      setQuery(h);
                      setHistoryOpen(false);
                    }}
                  >
                    {h}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="search-history-clear"
                title={t("Clear recent searches", "清空最近搜索")}
                onClick={() => {
                  setSearchHistory([]);
                  setHistoryOpen(false);
                  try {
                    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                }}
              >
                <X size={12} />
              </button>
            </div>
          ) : null}
          <div className="dock-mode-tabs" data-tour="search-modes" role="tablist" aria-label={t("Search mode", "检索模式")}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "semantic"}
              className={mode === "semantic" ? "active" : ""}
              onClick={() => {
                setMode("semantic");
                setError(null);
              }}
            >
              {t("Semantic", "智能搜索")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "face"}
              className={mode === "face" ? "active" : ""}
              onClick={() => {
                setMode("face");
                setError(null);
              }}
            >
              {t("Face", "按脸搜人")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "lexical"}
              className={mode === "lexical" ? "active" : ""}
              onClick={() => {
                setMode("lexical");
                setError(null);
              }}
            >
              {t("Name / Tag", "关键词")}
            </button>
          </div>

          <div className="dock-divider" />

          {mode === "face" ? (
            <div className="dock-input-area" data-tour="search-input">
              {imagePreview ? (
                <img className="dock-query-thumb" src={imagePreview} alt="" />
              ) : (
                <span className="dock-query-icon">
                  <User size={17} />
                </span>
              )}
              <label className="dock-file-label">
                <span>
                  {imageFile
                    ? imageFile.name
                    : t("Choose or drop a portrait to search by face...", "选择或拖入一张包含人脸的照片...")}
                </span>
                <input type="file" accept="image/*" hidden disabled={busy} onChange={onPickImage} />
              </label>
              {imageFile ? (
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setPickedImage(null)}
                  aria-label={t("Clear image", "清除图片")}
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>
          ) : mode === "semantic" ? (
            <div className="dock-input-area" data-tour="search-input">
              {imagePreview ? (
                <img className="dock-query-thumb" src={imagePreview} alt="" />
              ) : (
                <span className="dock-query-icon">
                  <MagnifyingGlass size={17} />
                </span>
              )}
              <div className="dock-text-slot">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    imageFile
                      ? t("Optional: add text to refine...", "可选：补充文字描述...")
                      : selectedPeople.length === 1
                        ? t(`What is ${selectedPeople[0].display_name} doing?`, `输入「${selectedPeople[0].display_name}」在做什么...`)
                        : selectedPeople.length > 1
                          ? t(`Searching across ${selectedPeople.length} selected people...`, `已选 ${selectedPeople.length} 个人物（并集），输入画面描述...`)
                          : undefined
                  }
                  aria-label={t("Visual or plot description", "画面或剧情语义描述")}
                />
                {!query && !imageFile && selectedPeople.length === 0 ? (
                  <RotatingPlaceholder
                    examples={searchScope === "plot" ? SEARCH_EXAMPLES[lang].plot : SEARCH_EXAMPLES[lang].text}
                  />
                ) : null}
              </div>
              {!imageFile ? (
                <div className="dock-scope-switch" role="group" aria-label={t("Search scope", "搜索范围")}>
                  {(
                    [
                      { key: "all", label: t("All", "综合") },
                      { key: "visual", label: t("Visual", "画面") },
                      { key: "plot", label: t("Plot", "剧情") },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={searchScope === opt.key ? "active" : ""}
                      onClick={() => setSearchScope(opt.key)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {query ? (
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setQuery("")}
                  aria-label={t("Clear input", "清空输入")}
                >
                  <X size={14} />
                </button>
              ) : null}
              {imageFile ? (
                <>
                  <button
                    type="button"
                    className="dock-icon-btn"
                    onClick={() => setCropOpen(true)}
                    title={t("Crop search region", "框选搜图")}
                    aria-label={t("Crop search region", "框选搜图")}
                  >
                    <Crop size={14} />
                  </button>
                  <button
                    type="button"
                    className="dock-icon-btn"
                    onClick={() => setPickedImage(null)}
                    title={t("Clear image", "清除图片")}
                    aria-label={t("Clear image", "清除图片")}
                  >
                    <X size={14} />
                  </button>
                </>
              ) : null}
              <label
                className="dock-icon-btn dock-attach-btn"
                title={t("Attach reference image", "以图搜图")}
                aria-label={t("Attach reference image", "以图搜图")}
              >
                <ImageSquare size={16} />
                <input type="file" accept="image/*" hidden disabled={busy} onChange={onPickImage} />
              </label>
            </div>
          ) : (
            <div className="dock-input-area" data-tour="search-input">
              <span className="dock-query-icon">
                <MagnifyingGlass size={17} />
              </span>
              <input
                list="cinevec-search-tags"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={t("Filename or tags", "文件名或标签")}
              />
              <datalist id="cinevec-search-tags">
                {popularTags.map((pt) => (
                  <option key={pt.tag} value={pt.tag} />
                ))}
              </datalist>
              {!query ? (
                <RotatingPlaceholder examples={SEARCH_EXAMPLES[lang].lexical} />
              ) : (
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setQuery("")}
                  aria-label={t("Clear input", "清空输入")}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}

          <div className="dock-actions">
            {!incognito && !vaultUnlocked && searchHistory.length > 0 ? (
              <button
                type="button"
                className={`dock-icon-btn${historyOpen ? " active" : ""}`}
                onClick={() => {
                  setTuneOpen(false);
                  setPersonPickerOpen(false);
                  setHistoryOpen((v) => !v);
                }}
                title={t("Recent searches", "最近搜索")}
                aria-label={t("Recent searches", "最近搜索")}
              >
                <ClockCounterClockwise size={15} />
              </button>
            ) : null}
            {mode === "semantic" ? (
              <button
                type="button"
                className={`dock-icon-btn${selectedPersonIds.length > 0 || excludePersonIds.length > 0 || personPickerOpen ? " active" : ""}`}
                onClick={() => {
                  setTuneOpen(false);
                  setHistoryOpen(false);
                  const next = !personPickerOpen;
                  setPersonPickerOpen(next);
                  if (next) {
                    void api.people({ limit: 100 }).then((data) => setPeopleList(data.items || [])).catch(() => undefined);
                  }
                }}
                title={t("Filter by people (multi-select union)", "按人物筛选（多选）")}
                aria-label={t("Filter by people", "按人物筛选")}
              >
                <User size={16} />
              </button>
            ) : null}
            {mode !== "lexical" ? (
              <button
                type="button"
                className={`dock-icon-btn${tuneOpen ? " active" : ""}`}
                onClick={() => {
                  setPersonPickerOpen(false);
                  setHistoryOpen(false);
                  setTuneOpen((v) => !v);
                }}
                title={t("Search tuning (Top N / Threshold)", "搜索设置（条数 / 精度）")}
                aria-label={t("Search tuning", "搜索设置")}
              >
                <SlidersHorizontal size={16} />
              </button>
            ) : null}

            <button
              type="button"
              className="dock-add-btn"
              data-tour="import-btn"
              onClick={() => setAddOpen(true)}
              title={t("Import from MinIO or upload new media", "导入 MinIO 资源或上传新媒体")}
            >
              <Plus size={14} weight="bold" />
              <span>{t("Import", "导入")}</span>
            </button>

            <button type="submit" className="dock-submit-btn" disabled={busy || !canSubmit}>
              {busy ? <SpinnerGap size={16} className="spin" /> : <ArrowRight size={16} weight="bold" />}
              <span>{busy ? t("Searching", "检索中") : t("Search", "搜索")}</span>
            </button>
          </div>
        </form>
      </div>

      {/* 拖入图片全屏光晕提示 */}
      <AnimatePresence>
        {dragOver ? (
          <motion.div
            className="cinema-drop-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="drop-card">
              <ImageSquare size={36} weight="light" />
              <p>{t("Drop image to search visually similar frames in 3D Cinema", "松开图片，立即在 3D 影院空间中搜寻相似构图")}</p>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* 沉浸式放映室详情 */}
      <AnimatePresence>
        {screening ? (
          <ScreeningRoom
            key={screening.assetId}
            target={screening}
            items={slides.map((s) => screeningMap.get(s.assetId)).filter((x): x is ScreeningTarget => Boolean(x))}
            activeIndex={Math.max(
              0,
              slides.findIndex((s) => s.assetId === screening.assetId),
            )}
            onSelectIndex={(idx) => {
              const s = slides[idx];
              if (s) openSlideById(s.assetId);
            }}
            onClose={() => setScreening(null)}
            onSearchSimilar={(file) => void searchSimilar(file)}
          />
        ) : null}
      </AnimatePresence>

      {/* 导入/上传抽屉 */}
      <AddFlow
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          loadBootstrap();
        }}
      />
      {cropOpen && imageFile ? (
        <ImageCropModal
          file={imageFile}
          onCancel={() => setCropOpen(false)}
          onConfirm={(cropped) => {
            setPickedImage(cropped);
            setCropOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function LexicalHitCard({
  item,
  index,
  onOpen,
}: {
  item: LexicalHit;
  index: number;
  onOpen: (target: ScreeningTarget) => void;
}) {
  const { t } = useI18n();
  const [coverFailed, setCoverFailed] = useState(false);
  const cover = item.cover_locator || `/api/previews/${item.id}/frames/0`;
  const tags = item.tags ?? [];
  const durLabel = item.kind === "video" ? formatDuration(item.duration_seconds) : null;
  const scrub = useVideoScrub(item.id, item.kind === "video", item.duration_seconds);

  return (
    <motion.article
      layout
      className="hit-card"
      initial={{ opacity: 0, y: 18 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { delay: Math.min(index * 0.035, 0.35), duration: 0.48, ease: EASE },
      }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.16 } }}
      transition={{ layout: spring }}
    >
      <button
        type="button"
        className="hit-media"
        onClick={() => onOpen(assetToTarget(item))}
        onMouseEnter={scrub.onMouseEnter}
        onMouseMove={scrub.onMouseMove}
        onMouseLeave={scrub.onMouseLeave}
        onPointerDown={scrub.onPointerDown}
        onPointerMove={scrub.onPointerMove}
        onPointerUp={scrub.onPointerUp}
      >
        {scrub.storyboardStyle ? (
          <div className="scrub-storyboard" style={scrub.storyboardStyle} />
        ) : coverFailed ? (
          <span className="hit-fallback">
            {item.kind === "video" ? <FilmStrip size={22} /> : <ImageSquare size={22} />}
            {item.cover_status === "pending" ? t("Processing", "还在处理") : t("No preview", "无预览")}
          </span>
        ) : (
          <img src={scrub.activeSrc || authorizedMediaUrl(cover)} alt="" loading="lazy" onError={() => setCoverFailed(true)} />
        )}
        {scrub.scrubbing && scrub.activeTime !== null ? (
          <>
            <span className="scrub-time-pill">{formatScrubTime(scrub.activeTime)}</span>
            <span className="scrub-progress">
              <span className="scrub-progress-fill" style={{ width: `${scrub.progressPct}%` }} />
            </span>
          </>
        ) : null}
        <span className="hit-kind">
          {item.kind === "video" ? <FilmStrip size={13} /> : <ImageSquare size={13} />}
          {item.kind === "video" ? t("Video", "视频") : t("Image", "图片")}
        </span>
        {durLabel ? <span className="duration-badge">{durLabel}</span> : null}
        <span className="hit-open">
          <ArrowUpRight size={15} />
        </span>
      </button>

      <div className="hit-body">
        <strong className="hit-name">{fileName(item)}</strong>
        <p className="hit-meta">
          <span>{item.lifecycle_label || item.status}</span>
          <span className="meta-dot" />
          <span>{item.vectorize ? t("Indexed", "已建索引") : t("Catalog only", "未建索引")}</span>
        </p>

        <div className="hit-tags">
          {tags.length ? (
            tags.map((tag) => (
              <span className="tag-chip" key={tag}>{tag}</span>
            ))
          ) : (
            <span className="tag-chip muted">{t("No tags yet", "还没有标签")}</span>
          )}
        </div>
      </div>
    </motion.article>
  );
}

function SearchHitCard({
  item,
  index,
  onOpen,
}: {
  item: SearchHit;
  index: number;
  onOpen: (target: ScreeningTarget) => void;
}) {
  const { lang, t } = useI18n();
  const rawSource = item.hit_source || item.hit_method || "visual";
  const isPlotOnly = rawSource === "plot";
  const isMixed = rawSource === "mixed";
  const method = getSourceLabel(lang, rawSource);
  const cover = item.previews[0]?.locator;
  const fill = scoreFill(item.score);
  const durLabel = item.kind === "video" ? formatDuration(item.duration_seconds) : null;
  const [starred, setStarred] = useState(Boolean(item.is_favorite));
  const [hoveredTick, setHoveredTick] = useState<{ locator: string; timeSeconds: number } | null>(null);
  const scrub = useVideoScrub(item.asset_id, item.kind === "video", item.duration_seconds);
  const excerptText = item.plot_excerpt || item.subtitle_excerpt;
  const maxPreviewSec = useMemo(
    () => Math.max(...item.previews.map((p) => Number(p.time_seconds ?? 0)), 1),
    [item.previews],
  );
  const railDenom = Math.max(Number(item.duration_seconds || 0), maxPreviewSec, 1);
  const topTimePills = useMemo(() => {
    if (isPlotOnly || item.kind !== "video") return [];
    const seen = new Set<number>();
    const out: number[] = [];
    for (const p of item.previews) {
      if (p.time_seconds == null) continue;
      const sec = Math.max(0, Math.round(Number(p.time_seconds)));
      if (!seen.has(sec)) {
        seen.add(sec);
        out.push(Number(p.time_seconds));
      }
      if (out.length >= 3) break;
    }
    return out;
  }, [item.previews, item.kind, isPlotOnly]);

  return (
    <motion.article
      layout
      className="hit-card"
      initial={{ opacity: 0, y: 18 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { delay: Math.min(index * 0.035, 0.35), duration: 0.48, ease: EASE },
      }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.16 } }}
      transition={{ layout: spring }}
    >
      <button
        type="button"
        className="hit-media"
        onClick={() => onOpen(hitToTarget(item))}
        onMouseEnter={scrub.onMouseEnter}
        onMouseMove={scrub.onMouseMove}
        onMouseLeave={scrub.onMouseLeave}
        onPointerDown={scrub.onPointerDown}
        onPointerMove={scrub.onPointerMove}
        onPointerUp={scrub.onPointerUp}
      >
        {scrub.storyboardStyle && !hoveredTick ? (
          <div className="scrub-storyboard" style={scrub.storyboardStyle} />
        ) : hoveredTick?.locator ? (
          <img src={authorizedMediaUrl(hoveredTick.locator)} alt="" />
        ) : cover ? (
          <img src={scrub.activeSrc || authorizedMediaUrl(cover)} alt="" loading="lazy" />
        ) : (
          <span className="hit-fallback">
            <ImageSquare size={22} />
            {t("No preview", "无预览")}
          </span>
        )}
        {!isPlotOnly && item.kind === "video" && item.previews.length > 0 ? (
          <span
            className="aurora-hit-rail"
            onClick={(e) => e.stopPropagation()}
            onMouseMove={(e) => e.stopPropagation()}
            onMouseLeave={() => setHoveredTick(null)}
          >
            {item.previews.map((fr, fi) => {
              const tSec = Number(fr.time_seconds ?? 0);
              const pct = Math.min(97, Math.max(3, (tSec / railDenom) * 100));
              return (
                <span
                  key={`${item.asset_id}-tk-${fi}`}
                  role="button"
                  tabIndex={0}
                  className="aurora-hit-tick"
                  style={{ left: `${pct}%` }}
                  title={formatScrubTime(tSec)}
                  onMouseEnter={() => {
                    if (fr.locator) setHoveredTick({ locator: fr.locator, timeSeconds: tSec });
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen({ ...hitToTarget(item), startSeconds: tSec });
                  }}
                />
              );
            })}
          </span>
        ) : null}
        {hoveredTick ? (
          <span className="scrub-time-pill">{formatScrubTime(hoveredTick.timeSeconds)}</span>
        ) : null}
        {scrub.scrubbing && scrub.activeTime !== null ? (
          <>
            <span className="scrub-time-pill">{formatScrubTime(scrub.activeTime)}</span>
            <span className="scrub-progress">
              <span className="scrub-progress-fill" style={{ width: `${scrub.progressPct}%` }} />
            </span>
          </>
        ) : null}
        <span className="hit-kind">
          {item.kind === "video" ? <FilmStrip size={13} /> : <ImageSquare size={13} />}
          {item.kind === "video" ? t("Video", "视频") : t("Image", "图片")}
        </span>
        {durLabel ? <span className="duration-badge">{durLabel}</span> : null}
        {!isPlotOnly && item.kind === "video" && item.time_seconds != null ? (
          <span className="hit-time">{item.time_seconds.toFixed(1)}s</span>
        ) : null}
        <span
          role="button"
          tabIndex={0}
          className={`hit-fav-btn${starred ? " on" : ""}`}
          title={t("Favorite", "收藏")}
          onClick={(e) => {
            e.stopPropagation();
            const next = !starred;
            setStarred(next);
            void api.updateAsset(item.asset_id, { is_favorite: next }).catch(() => setStarred(!next));
          }}
        >
          <Star size={13} weight={starred ? "fill" : "regular"} />
        </span>
        <span className="hit-open">
          <ArrowUpRight size={15} />
        </span>
      </button>

      <div className="hit-body">
        {item.person_name || item.matched_face_crop_locator ? (
          item.person_id ? (
            <Link className="hit-person-badge" to={`/people?id=${item.person_id}`}>
              {item.matched_face_crop_locator ? (
                <img src={authorizedMediaUrl(item.matched_face_crop_locator)} alt="" />
              ) : null}
              <span>{item.person_name || t("Unnamed person", "未命名人物")}</span>
            </Link>
          ) : (
            <span className="hit-person-badge">
              {item.matched_face_crop_locator ? (
                <img src={authorizedMediaUrl(item.matched_face_crop_locator)} alt="" />
              ) : null}
              <span>{item.person_name || t("Unnamed person", "未命名人物")}</span>
            </span>
          )
        ) : null}
        {item.series ? <span className="hit-series-chip">{item.series}</span> : null}
        <strong className="hit-name">{fileName(item)}</strong>
        <p className="hit-meta">
          <span className={`hit-source-pill${isPlotOnly ? " is-plot" : isMixed ? " is-mixed" : ""}`}>{method}</span>
          {item.match_reason === "exact_code" ? (
            <span className="hit-source-pill" style={{ borderColor: "rgba(229,193,123,0.6)", color: "#e5c17b" }}>
              {t("Exact Code", "编号精准匹配")}
            </span>
          ) : null}
          <span className="meta-dot" />
          <span>{item.source_available ? t("Source available", "源文件可用") : t("Source unavailable", "源文件不可用")}</span>
        </p>

        {topTimePills.length > 0 ? (
          <div className="hit-time-pills">
            {topTimePills.map((sec, idx) => (
              <button
                key={`${item.asset_id}-tp-${idx}`}
                type="button"
                className="hit-time-pill"
                onClick={() => onOpen({ ...hitToTarget(item), startSeconds: sec })}
              >
                ▶ {formatScrubTime(sec)}
              </button>
            ))}
          </div>
        ) : null}

        <div className="score-line" title={t("Relevance score is for ranking only, not accuracy", "匹配度仅用于结果排序，不代表绝对准确率")}>
          <span className="score-value">{item.score.toFixed(4)}</span>
          <span className="score-track">
            <motion.span
              className="score-fill"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: fill }}
              transition={{ duration: 0.9, ease: EASE, delay: 0.2 }}
            />
          </span>
        </div>

        {excerptText ? (
          <p className={`hit-excerpt${isPlotOnly || isMixed || item.plot_excerpt ? " is-plot" : ""}`}>{excerptText}</p>
        ) : null}
      </div>
    </motion.article>
  );
}

function SearchSkeleton() {
  return (
    <motion.section className="results" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="hit-grid">
        {Array.from({ length: 6 }).map((_, index) => (
          <div className="hit-card skeleton-card" key={index}>
            <div className="skeleton skeleton-media" />
            <div className="hit-body">
              <div className="skeleton skeleton-line" style={{ width: "72%" }} />
              <div className="skeleton skeleton-line" style={{ width: "44%" }} />
            </div>
          </div>
        ))}
      </div>
    </motion.section>
  );
}
