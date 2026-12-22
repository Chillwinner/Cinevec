import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowSquareOut,
  FastForward,
  PaperPlaneTilt,
  Play,
  Rewind,
  SpeakerHigh,
  SpeakerSlash,
  SpinnerGap,
  Star,
} from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../api";
import { formatDuration } from "../utils/formatDuration";
import { isTelegramUrl, openExternalOrTelegram } from "./mobileConfig";

export type MobilePreviewTarget = {
  assetId: string;
  title: string;
  kind: string;
  startTime?: number | null;
  coverUrl?: string | null;
  sourceUrl?: string | null;
  storeOriginal?: boolean;
  isFavorite?: boolean;
  durationSeconds?: number | null;
  description?: string | null;
  tags?: string[];
};

type Props = {
  target: MobilePreviewTarget;
  defaultMuted: boolean;
  onClose: () => void;
  onToggleFavorite?: (assetId: string, next: boolean) => void;
};

export default function MobilePreviewModal({ target, defaultMuted, onClose, onToggleFavorite }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(defaultMuted);
  const [rate, setRate] = useState(1);
  const [isFav, setIsFav] = useState(Boolean(target.isFavorite));
  const [resolving, setResolving] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [resolveErr, setResolveErr] = useState<string | null>(null);

  useEffect(() => {
    setIsFav(Boolean(target.isFavorite));
    setResolvedUrl(null);
    setResolveErr(null);
  }, [target.assetId, target.isFavorite]);

  const effectiveKind = target.kind || "image";
  const isVideo = effectiveKind === "video";
  const effectiveSourceUrl = target.sourceUrl || "";
  const isTg = isTelegramUrl(effectiveSourceUrl);
  const hasOriginal = target.storeOriginal !== false;

  const mediaUrl = resolvedUrl
    ? authorizedMediaUrl(resolvedUrl)
    : hasOriginal
      ? authorizedMediaUrl(`/api/assets/${target.assetId}/media`)
      : null;

  const posterUrl = target.coverUrl ? authorizedMediaUrl(target.coverUrl) : undefined;

  const jumpSec = typeof target.startTime === "number" && target.startTime > 0 ? target.startTime : 0;

  function handleLoadedMetadata() {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
    v.playbackRate = rate;
    if (jumpSec > 0 && Number.isFinite(v.duration) && jumpSec < v.duration) {
      v.currentTime = jumpSec;
    }
  }

  function seekBy(delta: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
  }

  function cycleRate() {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) videoRef.current.muted = next;
  }

  async function handleToggleFav() {
    const next = !isFav;
    setIsFav(next);
    try {
      await api.batchAssets([target.assetId], next ? "favorite" : "unfavorite");
      onToggleFavorite?.(target.assetId, next);
    } catch {
      setIsFav(!next);
    }
  }

  async function handleResolvePlay() {
    if (resolving) return;
    setResolving(true);
    setResolveErr(null);
    try {
      const res = await api.resolvePlay(target.assetId);
      if (res.play_url) {
        setResolvedUrl(res.play_url);
      } else if (res.external_url) {
        openExternalOrTelegram(res.external_url);
      } else {
        setResolveErr(res.error || "插件未返回可播放地址，建议直接打开 Telegram 查看。");
      }
    } catch (err) {
      setResolveErr(err instanceof Error ? err.message : "临时拉取播放失败，可直接点上方按钮在 Telegram 中打开。");
    } finally {
      setResolving(false);
    }
  }

  const displayTitle = target.title || "未命名媒体";
  const displayDesc = target.description || "";
  const displayTags = target.tags || [];

  return (
    <div className="md3-viewer">
      <div className="md3-topbar">
        <div className="md3-topbar-brand">
          <button type="button" className="md3-icon-btn" onClick={onClose} aria-label="返回">
            <ArrowLeft size={22} />
          </button>
          <h2 className="md3-topbar-title" style={{ fontSize: 17 }}>
            {displayTitle}
          </h2>
        </div>
        <div className="md3-topbar-actions">
          <button
            type="button"
            className={`md3-icon-btn${isFav ? " active" : ""}`}
            onClick={() => void handleToggleFav()}
            aria-label="收藏"
          >
            <Star size={20} weight={isFav ? "fill" : "regular"} />
          </button>
        </div>
      </div>

      <div className="md3-viewer-stage">
        {mediaUrl && isVideo ? (
          <video
            ref={videoRef}
            src={mediaUrl}
            poster={posterUrl}
            controls
            playsInline
            autoPlay
            muted={muted}
            onLoadedMetadata={handleLoadedMetadata}
          />
        ) : mediaUrl && !isVideo ? (
          <img src={mediaUrl} alt={displayTitle} />
        ) : posterUrl ? (
          <img src={posterUrl} alt={displayTitle} />
        ) : (
          <div style={{ color: "#94a3b8", padding: 32, fontSize: 14 }}>暂无预览封面</div>
        )}

        {jumpSec > 0 && isVideo ? (
          <div
            style={{
              position: "absolute",
              top: 12,
              left: 12,
              padding: "4px 10px",
              borderRadius: 999,
              background: "rgba(26, 115, 232, 0.92)",
              color: "#fff",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            已精准定位至 {formatDuration(jumpSec)}
          </div>
        ) : null}
      </div>

      <div className="md3-viewer-info">
        {/* Video quick MD3 controls */}
        {mediaUrl && isVideo ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            <button type="button" className="md3-chip" onClick={() => seekBy(-10)}>
              <Rewind size={15} /> -10s
            </button>
            <button type="button" className="md3-chip" onClick={() => seekBy(10)}>
              <FastForward size={15} /> +10s
            </button>
            <button type="button" className="md3-chip active" onClick={cycleRate}>
              {rate}x 倍速
            </button>
            <button type="button" className={`md3-chip${muted ? " danger" : ""}`} onClick={toggleMute}>
              {muted ? <SpeakerSlash size={15} /> : <SpeakerHigh size={15} />}
              {muted ? "已静音" : "有声"}
            </button>
          </div>
        ) : null}

        {/* Telegram / External Link Direct Jump Actions */}
        {effectiveSourceUrl ? (
          <div className="md3-card-group" style={{ padding: 14, marginBottom: 14 }}>
            <div style={{ fontSize: 13, color: "var(--md-on-surface-var)", marginBottom: 10 }}>
              {hasOriginal
                ? "此媒体附带原始来源链接："
                : "此媒体为「零留存外链」模式，本体未保存原片，可直接唤起原 App 跳转查看："}
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`md3-btn ${isTg ? "telegram" : "filled"}`}
                style={{ flex: 1 }}
                onClick={() => openExternalOrTelegram(effectiveSourceUrl)}
              >
                {isTg ? <PaperPlaneTilt size={18} weight="fill" /> : <ArrowSquareOut size={18} />}
                <span>{isTg ? "直接打开 Telegram 跳转" : "打开原始链接"}</span>
              </button>
              {!hasOriginal && !resolvedUrl ? (
                <button
                  type="button"
                  className="md3-btn tonal"
                  disabled={resolving}
                  onClick={() => void handleResolvePlay()}
                >
                  {resolving ? <SpinnerGap size={16} className="md3-spin" /> : <Play size={16} weight="fill" />}
                  <span>{resolving ? "拉取中..." : "在线临时播放"}</span>
                </button>
              ) : null}
            </div>
            {resolveErr ? (
              <div style={{ marginTop: 8, fontSize: 12, color: "var(--md-danger)" }}>{resolveErr}</div>
            ) : null}
          </div>
        ) : null}

        {/* Metadata & Tags */}
        <div className="md3-card-group">
          <div className="md3-list-row">
            <div className="md3-list-row-text">
              <div className="md3-list-row-title">{displayTitle}</div>
              <div className="md3-list-row-sub">
                {isVideo ? "视频" : "图片"}
                {target.durationSeconds ? ` · ${formatDuration(target.durationSeconds)}` : ""}
              </div>
            </div>
          </div>
          {displayDesc ? (
            <div className="md3-list-row">
              <div className="md3-list-row-text">
                <div className="md3-list-row-sub" style={{ fontSize: 13, color: "var(--md-on-surface)", whiteSpace: "pre-wrap" }}>
                  {displayDesc}
                </div>
              </div>
            </div>
          ) : null}
          {displayTags.length > 0 ? (
            <div className="md3-list-row">
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {displayTags.map((tag) => (
                  <span key={tag} className="md3-chip" style={{ height: 28, fontSize: 12, padding: "0 10px" }}>
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
