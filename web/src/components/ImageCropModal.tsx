import { useEffect, useRef, useState } from "react";
import { Crop, X } from "@phosphor-icons/react";
import { useI18n } from "../i18n";

type Rect = { x: number; y: number; w: number; h: number };

export default function ImageCropModal({
  file,
  onCancel,
  onConfirm,
}: {
  file: File;
  onCancel: () => void;
  onConfirm: (cropped: File) => void;
}) {
  const { t } = useI18n();
  const [srcUrl, setSrcUrl] = useState<string>("");
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrcUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function relativePos(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(box.width, e.clientX - box.left));
    const y = Math.max(0, Math.min(box.height, e.clientY - box.top));
    return { x, y, boxW: box.width, boxH: box.height };
  }

  function handleApply() {
    const img = imgRef.current;
    if (!img || !rect || rect.w < 12 || rect.h < 12) {
      onConfirm(file);
      return;
    }
    const dispW = img.clientWidth || 1;
    const dispH = img.clientHeight || 1;
    const scaleX = img.naturalWidth / dispW;
    const scaleY = img.naturalHeight / dispH;
    const sx = Math.max(0, Math.round(rect.x * scaleX));
    const sy = Math.max(0, Math.round(rect.y * scaleY));
    const sw = Math.max(16, Math.min(img.naturalWidth - sx, Math.round(rect.w * scaleX)));
    const sh = Math.max(16, Math.min(img.naturalHeight - sy, Math.round(rect.h * scaleY)));

    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      onConfirm(file);
      return;
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          onConfirm(file);
          return;
        }
        onConfirm(new File([blob], "cropped-query.jpg", { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.92,
    );
  }

  return (
    <div
      className="cinema-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("Crop reference region", "框选局部搜图")}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="cinema-modal-card" style={{ maxWidth: 680, width: "92vw", padding: 24, borderRadius: 20 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
            <Crop size={18} />
            <span>{t("Drag to select search region", "拖拽框选要检索的局部区域（避开黑边或水印）")}</span>
          </div>
          <button type="button" className="dock-icon-btn" onClick={onCancel} aria-label={t("Close", "关闭")}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            position: "relative",
            display: "inline-block",
            maxWidth: "100%",
            userSelect: "none",
            touchAction: "none",
            cursor: "crosshair",
            borderRadius: 12,
            overflow: "hidden",
            background: "#0b0a09",
          }}
          onPointerDown={(e) => {
            const p = relativePos(e);
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragStart({ x: p.x, y: p.y });
            setRect({ x: p.x, y: p.y, w: 0, h: 0 });
          }}
          onPointerMove={(e) => {
            if (!dragStart) return;
            const p = relativePos(e);
            setRect({
              x: Math.min(dragStart.x, p.x),
              y: Math.min(dragStart.y, p.y),
              w: Math.abs(p.x - dragStart.x),
              h: Math.abs(p.y - dragStart.y),
            });
          }}
          onPointerUp={() => setDragStart(null)}
        >
          {srcUrl ? (
            <img
              ref={imgRef}
              src={srcUrl}
              alt=""
              draggable={false}
              style={{ display: "block", maxWidth: "100%", maxHeight: "56vh", objectFit: "contain" }}
            />
          ) : null}
          {rect && rect.w > 4 && rect.h > 4 ? (
            <div
              style={{
                position: "absolute",
                left: rect.x,
                top: rect.y,
                width: rect.w,
                height: rect.h,
                border: "2px solid #e5c17b",
                boxShadow: "0 0 0 9999px rgba(10, 9, 8, 0.58)",
                pointerEvents: "none",
              }}
            />
          ) : null}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
          <button type="button" className="btn ghost" onClick={() => setRect(null)}>
            {t("Reset", "重置")}
          </button>
          <button type="button" className="btn ghost" onClick={onCancel}>
            {t("Cancel", "取消")}
          </button>
          <button type="button" className="btn primary" onClick={handleApply}>
            {t("Use Region", "使用框选区域")}
          </button>
        </div>
      </div>
    </div>
  );
}
