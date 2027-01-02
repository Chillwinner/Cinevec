import { memo, useEffect, useRef, useState } from "react";
import { Check, FilmStrip, ImageSquare } from "@phosphor-icons/react";
import { formatDuration } from "../../utils/formatDuration";
import { useCardTilt } from "../../motion";
import { fmtBytes } from "./cloudUtils";
import type { CloudMediaTileProps } from "./types";

export const CloudMediaTile = memo(function CloudMediaTile({
  item,
  idx,
  picked,
  resolvedThumb,
  broken,
  importedLabel,
  onToggle,
  onThumbError,
}: CloudMediaTileProps) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dur = item.kind === "video" ? formatDuration(item.duration_seconds) : null;
  const showImg = Boolean(resolvedThumb) && !broken;
  const isWaitingProxy = Boolean(item.thumb_is_proxy && item.thumb_url && !resolvedThumb && !broken);
  const sizeText = fmtBytes(item.size_bytes);
  const tilt = useCardTilt(5);

  useEffect(() => {
    const el = imgRef.current;
    if (resolvedThumb && el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else if (!resolvedThumb) {
      setLoaded(false);
    }
  }, [resolvedThumb]);

  return (
    <article
      role="checkbox"
      aria-checked={picked}
      aria-label={item.name}
      tabIndex={0}
      className={`lib-tile cloud-media-tile tilt-card rise${picked ? " is-checked checked" : ""}${item.already_imported ? " is-imported" : ""}`}
      style={{ ["--i" as string]: Math.min(idx, 18) }}
      onMouseMove={tilt.onMouseMove}
      onMouseLeave={tilt.onMouseLeave}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onToggle(item.ref_id, idx, e.shiftKey);
        }
      }}
      onClick={(e) => onToggle(item.ref_id, idx, e.shiftKey)}
    >
      <div className="lib-thumb-wrap">
        {showImg ? (
          <>
            {!loaded ? <div className="lib-thumb cloud-thumb-skeleton" aria-hidden="true" /> : null}
            <img
              ref={imgRef}
              className={`lib-thumb cloud-thumb-img${loaded ? " is-loaded" : ""}`}
              src={resolvedThumb!}
              alt={item.name}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              onLoad={() => setLoaded(true)}
              onError={() => onThumbError(item.ref_id)}
            />
          </>
        ) : isWaitingProxy ? (
          <div className="lib-thumb cloud-thumb-skeleton" aria-hidden="true" />
        ) : (
          <div className="lib-thumb lib-thumb-empty">
            {item.kind === "video" ? <FilmStrip size={26} /> : <ImageSquare size={26} />}
          </div>
        )}
        <span className={`lib-check${picked ? " on" : ""}`} aria-hidden="true">
          {picked ? <Check size={12} weight="bold" /> : null}
        </span>
        {dur ? <span className="duration-badge">{dur}</span> : null}
        {item.already_imported ? (
          <span className="plugin-imported-tag">{importedLabel}</span>
        ) : null}
        <div className="lib-cap cloud-media-cap">
          <span className="cloud-media-name" title={item.name}>
            {item.name}
          </span>
          {sizeText ? <span className="cloud-media-size">{sizeText}</span> : null}
        </div>
      </div>
    </article>
  );
});
