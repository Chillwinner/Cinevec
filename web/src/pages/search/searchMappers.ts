import { translate, type Lang } from "../../i18n";
import type { ScreeningTarget } from "../../cinema/ScreeningRoom";
import type { Asset, LexicalHit, SearchHit } from "../../types";

export type Mode = "semantic" | "face" | "lexical";
export type SearchScope = "all" | "visual" | "plot";
export type HitFilter = "all" | "image" | "video";
export type ViewMode = "cinema" | "galaxy" | "grid";

export const VIEW_MODE_STORAGE_KEY = "cinevec_view_mode";
export const DENSE_GRID_STORAGE_KEY = "cinevec_grid_dense";
export const HISTORY_STORAGE_KEY = "cinevec_search_history";

export function getSourceLabel(lang: Lang, key: string) {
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

export function fileName(item: { display_name?: string; object_key: string }) {
  return item.display_name || item.object_key.split("/").pop() || item.object_key;
}

export function hitToTarget(hit: SearchHit): ScreeningTarget {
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

export function assetToTarget(item: LexicalHit | Asset): ScreeningTarget {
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

export function scoreFill(score: number) {
  return Math.max(0, Math.min(1, score));
}
