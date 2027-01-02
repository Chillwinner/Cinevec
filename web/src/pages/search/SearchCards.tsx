import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, FilmStrip, ImageSquare, Star } from "@phosphor-icons/react";
import { api, authorizedMediaUrl } from "../../api";
import { useI18n } from "../../i18n";
import type { ScreeningTarget } from "../../cinema/ScreeningRoom";
import { formatScrubTime, useVideoScrub } from "../../components/useVideoScrub";
import { boxOf, EASE, spring, useCardTilt } from "../../motion";
import { formatDuration } from "../../utils/formatDuration";
import type { LexicalHit, SearchHit } from "../../types";
import { assetToTarget, fileName, getSourceLabel, hitToTarget, scoreFill } from "./searchMappers";

export function RotatingPlaceholder({ examples }: { examples: string[] }) {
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

export function LexicalHitCard({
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
  const tilt = useCardTilt(5);

  return (
    <motion.article
      layout
      className="hit-card tilt-card"
      onMouseMove={tilt.onMouseMove}
      onMouseLeave={tilt.onMouseLeave}
      initial={{ opacity: 0, y: 14 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { delay: Math.min(index * 0.028, 0.32), duration: 0.48, ease: EASE },
      }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.16 } }}
      transition={{ layout: spring }}
    >
      <button
        type="button"
        data-morph={item.id}
        className="hit-media state"
        onClick={(e) => onOpen({ ...assetToTarget(item), fromBox: boxOf(e.currentTarget) })}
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

      <div className="hit-body" onClick={() => onOpen(assetToTarget(item))} style={{ cursor: "pointer" }}>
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

export function SearchHitCard({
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
  const tilt = useCardTilt(5);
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
      className="hit-card tilt-card"
      onMouseMove={tilt.onMouseMove}
      onMouseLeave={tilt.onMouseLeave}
      initial={{ opacity: 0, y: 14 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: { delay: Math.min(index * 0.028, 0.32), duration: 0.48, ease: EASE },
      }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.16 } }}
      transition={{ layout: spring }}
    >
      <button
        type="button"
        data-morph={item.asset_id}
        className="hit-media state"
        onClick={(e) => onOpen({ ...hitToTarget(item), fromBox: boxOf(e.currentTarget) })}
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

      <div className="hit-body" onClick={() => onOpen(hitToTarget(item))} style={{ cursor: "pointer" }}>
        {item.person_name || item.matched_face_crop_locator ? (
          item.person_id ? (
            <Link className="hit-person-badge" to={`/people?id=${item.person_id}`} onClick={(e) => e.stopPropagation()}>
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
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen({ ...hitToTarget(item), startSeconds: sec });
                }}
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

export function SearchSkeleton() {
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
