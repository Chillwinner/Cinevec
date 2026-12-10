import { useCallback, useRef, useState, type MouseEvent } from "react";
import { api, authorizedMediaUrl } from "../api";

type ScrubFrame = {
  index: number;
  timeSeconds: number;
  url: string;
};

const MAX_SCRUB_FRAMES = 10;
const frameCache = new Map<string, ScrubFrame[]>();
const inflight = new Map<string, Promise<ScrubFrame[]>>();

function sampleUniform<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const out: T[] = [];
  for (let i = 0; i < limit; i += 1) {
    const idx = Math.round((i * (items.length - 1)) / (limit - 1));
    out.push(items[idx]);
  }
  return out;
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

export function useVideoScrub(assetId: string, isVideo: boolean) {
  const [frames, setFrames] = useState<ScrubFrame[]>(() => (isVideo ? frameCache.get(assetId) ?? [] : []));
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [ratio, setRatio] = useState<number>(0);
  const hoveringRef = useRef(false);

  const onMouseEnter = useCallback(() => {
    if (!isVideo) return;
    hoveringRef.current = true;
    if (frameCache.has(assetId)) {
      const cached = frameCache.get(assetId) ?? [];
      setFrames(cached);
      return;
    }
    void loadScrubFrames(assetId).then((loaded) => {
      if (hoveringRef.current && loaded.length > 1) {
        setFrames(loaded);
      }
    });
  }, [assetId, isVideo]);

  const onMouseMove = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      if (!isVideo || frames.length <= 1) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setRatio(r);
      const idx = Math.min(frames.length - 1, Math.floor(r * frames.length));
      setActiveIdx(idx);
    },
    [frames.length, isVideo],
  );

  const onMouseLeave = useCallback(() => {
    hoveringRef.current = false;
    setActiveIdx(null);
    setRatio(0);
  }, []);

  const activeFrame = activeIdx !== null && frames[activeIdx] ? frames[activeIdx] : null;
  return {
    scrubbing: activeFrame !== null,
    activeSrc: activeFrame?.url ?? null,
    activeTime: activeFrame?.timeSeconds ?? null,
    progressPct: Math.round(ratio * 100),
    onMouseEnter,
    onMouseMove,
    onMouseLeave,
  };
}
