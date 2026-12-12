import { useCallback, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { api, authorizedMediaUrl } from "../api";

type ScrubFrame = {
  index: number;
  timeSeconds: number;
  url: string;
};

type StoryboardMeta = {
  url: string;
  cols: number;
  rows: number;
  frames: number;
  times: number[];
};

const MAX_SCRUB_FRAMES = 12;
const frameCache = new Map<string, ScrubFrame[]>();
const sbCache = new Map<string, StoryboardMeta | null>();
const inflight = new Map<string, Promise<ScrubFrame[]>>();
const sbInflight = new Map<string, Promise<StoryboardMeta | null>>();

function sampleUniform<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const out: T[] = [];
  for (let i = 0; i < limit; i += 1) {
    const idx = Math.round((i * (items.length - 1)) / (limit - 1));
    out.push(items[idx]);
  }
  return out;
}

async function loadStoryboard(assetId: string, durationSeconds?: number | null): Promise<StoryboardMeta | null> {
  if (sbCache.has(assetId)) return sbCache.get(assetId) ?? null;
  const existing = sbInflight.get(assetId);
  if (existing) return existing;

  const url = authorizedMediaUrl(`/api/assets/${assetId}/storyboard`);
  const task = fetch(url)
    .then(async (resp) => {
      if (!resp.ok) {
        sbCache.set(assetId, null);
        return null;
      }
      const cols = Math.max(1, Number(resp.headers.get("X-Storyboard-Cols") || 4));
      const rows = Math.max(1, Number(resp.headers.get("X-Storyboard-Rows") || 3));
      const frames = Math.max(1, Number(resp.headers.get("X-Storyboard-Frames") || cols * rows));
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const dur = durationSeconds && durationSeconds > 0 ? durationSeconds : frames * 5;
      const times = Array.from({ length: frames }, (_, i) => (frames > 1 ? (i * dur) / (frames - 1) : 0));
      const meta: StoryboardMeta = { url: objUrl, cols, rows, frames, times };
      sbCache.set(assetId, meta);
      return meta;
    })
    .catch(() => {
      sbCache.set(assetId, null);
      return null;
    })
    .finally(() => {
      sbInflight.delete(assetId);
    });

  sbInflight.set(assetId, task);
  return task;
}

async function loadScrubFrames(assetId: string): Promise<ScrubFrame[]> {
  const cached = frameCache.get(assetId);
  if (cached) return cached;
  const existing = inflight.get(assetId);
  if (existing) return existing;

  const task = api
    .frames(assetId)
    .then((res) => {
      const kept = (res.items || []).filter((f) => f.kept && f.preview_key);
      const picked = sampleUniform(kept, MAX_SCRUB_FRAMES).map((f) => ({
        index: f.index,
        timeSeconds: Number(f.time_seconds || 0),
        url: authorizedMediaUrl(`/api/previews/${assetId}/frames/${f.index}`),
      }));
      frameCache.set(assetId, picked);
      return picked;
    })
    .catch(() => [])
    .finally(() => {
      inflight.delete(assetId);
    });

  inflight.set(assetId, task);
  return task;
}

export function formatScrubTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function useVideoScrub(assetId: string, isVideo: boolean, durationSeconds?: number | null) {
  const [sb, setSb] = useState<StoryboardMeta | null>(() => (isVideo ? sbCache.get(assetId) ?? null : null));
  const [frames, setFrames] = useState<ScrubFrame[]>(() => (isVideo ? frameCache.get(assetId) ?? [] : []));
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [ratio, setRatio] = useState<number>(0);
  const hoveringRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);

  const ensureLoaded = useCallback(() => {
    if (!isVideo) return;
    if (sbCache.has(assetId)) {
      const cached = sbCache.get(assetId) ?? null;
      setSb(cached);
      if (cached) return;
    }
    void loadStoryboard(assetId, durationSeconds).then((loaded) => {
      if (loaded) {
        if (hoveringRef.current) setSb(loaded);
        return;
      }
      void loadScrubFrames(assetId).then((flist) => {
        if (hoveringRef.current && flist.length > 1) {
          setFrames(flist);
        }
      });
    });
  }, [assetId, durationSeconds, isVideo]);

  const updateAtClientX = useCallback(
    (clientX: number, rect: DOMRect) => {
      const total = sb ? sb.frames : frames.length;
      if (!isVideo || total <= 1 || rect.width <= 0) return;
      const r = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setRatio(r);
      const idx = Math.min(total - 1, Math.floor(r * total));
      setActiveIdx(idx);
    },
    [frames.length, isVideo, sb],
  );

  const onMouseEnter = useCallback(() => {
    if (!isVideo) return;
    hoveringRef.current = true;
    ensureLoaded();
  }, [ensureLoaded, isVideo]);

  const onMouseMove = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      updateAtClientX(e.clientX, e.currentTarget.getBoundingClientRect());
    },
    [updateAtClientX],
  );

  const onMouseLeave = useCallback(() => {
    hoveringRef.current = false;
    setActiveIdx(null);
    setRatio(0);
  }, []);

  // Mobile horizontal touch scrub (with pan-y vertical scroll protection)
  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (!isVideo || e.pointerType !== "touch") return;
      hoveringRef.current = true;
      ensureLoaded();
      touchStartRef.current = { x: e.clientX, y: e.clientY, active: false };
    },
    [ensureLoaded, isVideo],
  );

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (!isVideo || e.pointerType !== "touch" || !touchStartRef.current) return;
      const dx = Math.abs(e.clientX - touchStartRef.current.x);
      const dy = Math.abs(e.clientY - touchStartRef.current.y);
      if (!touchStartRef.current.active && dx > 8 && dx > dy) {
        touchStartRef.current.active = true;
      }
      if (touchStartRef.current.active) {
        updateAtClientX(e.clientX, e.currentTarget.getBoundingClientRect());
      }
    },
    [isVideo, updateAtClientX],
  );

  const onPointerUp = useCallback((e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "touch") return;
    touchStartRef.current = null;
    hoveringRef.current = false;
    setActiveIdx(null);
    setRatio(0);
  }, []);

  const usingStoryboard = Boolean(sb && activeIdx !== null && activeIdx < sb.frames);
  const activeFrame = !usingStoryboard && activeIdx !== null && frames[activeIdx] ? frames[activeIdx] : null;
  const storyboardStyle = usingStoryboard && sb && activeIdx !== null
    ? {
        backgroundImage: `url(${sb.url})`,
        backgroundSize: `${sb.cols * 100}% ${sb.rows * 100}%`,
        backgroundPosition: `${sb.cols > 1 ? ((activeIdx % sb.cols) / (sb.cols - 1)) * 100 : 0}% ${
          sb.rows > 1 ? (Math.floor(activeIdx / sb.cols) / (sb.rows - 1)) * 100 : 0
        }%`,
      }
    : null;

  const activeTime =
    usingStoryboard && sb && activeIdx !== null
      ? sb.times[activeIdx] ?? null
      : activeFrame?.timeSeconds ?? null;

  return {
    scrubbing: usingStoryboard || activeFrame !== null,
    storyboardStyle,
    activeSrc: activeFrame?.url ?? null,
    activeTime,
    progressPct: Math.round(ratio * 100),
    onMouseEnter,
    onMouseMove,
    onMouseLeave,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };
}
