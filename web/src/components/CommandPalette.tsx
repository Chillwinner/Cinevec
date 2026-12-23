import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { MediaCollection, SmartCollectionItem } from "../types";

type PaletteAction = {
  id: string;
  label: string;
  hint: string;
  to: string;
};

export default function CommandPalette() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [collections, setCollections] = useState<MediaCollection[]>([]);
  const [smartCols, setSmartCols] = useState<SmartCollectionItem[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setActiveIdx(0);
    void Promise.all([
      api.collections().catch(() => ({ items: [] })),
      api.smartCollections().catch(() => ({ items: [] })),
    ]).then(([c, sc]) => {
      setCollections(c.items || []);
      setSmartCols(sc.items || []);
    });
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      { id: "nav-home", label: t("Explore & Search", "首页与搜索"), hint: "/", to: "/" },
      { id: "nav-lib", label: t("Media Library", "资料库"), hint: "/library", to: "/library" },
      { id: "nav-clips", label: t("Clips & Highlight Wall", "精彩片段"), hint: "Clips", to: "/library?filter=clips" },
      { id: "nav-dups", label: t("Duplicate & Stacks Review", "重复清理"), hint: "Duplicates", to: "/library?filter=duplicates" },
      { id: "nav-tags", label: t("Tag Manager (Rename / Merge)", "标签管理"), hint: "Tags", to: "/library?filter=tags" },
      { id: "nav-watch", label: t("Local Watched Folders", "本地文件夹同步"), hint: "Watch", to: "/settings?tab=watch" },
      { id: "nav-health", label: t("Archive Health & Backup", "数据维护与备份"), hint: "Health", to: "/settings?tab=maintenance" },
      { id: "nav-untagged", label: t("Untagged Inbox", "无标签文件"), hint: "Inbox", to: "/library?untagged=1" },
      { id: "nav-people", label: t("People & Faces", "人物相册"), hint: "/people", to: "/people" },
      { id: "nav-activity", label: t("Activity & Jobs", "任务中心"), hint: "/activity", to: "/activity" },
      { id: "nav-settings", label: t("Settings & Plugins", "设置与插件"), hint: "/settings", to: "/settings" },
    ];
    for (const sc of smartCols) {
      base.push({
        id: `sc-${sc.id}`,
        label: `${t("Smart", "智能分组")}: ${sc.name}`,
        hint: "Smart View",
        to: `/library?smart=${encodeURIComponent(sc.id)}`,
      });
    }
    for (const col of collections) {
      base.push({
        id: `col-${col.id}`,
        label: `${t("Collection", "合集")}: ${col.name} (${col.item_count})`,
        hint: "Collection",
        to: `/library?collection=${encodeURIComponent(col.id)}`,
      });
    }
    const cleaned = q.trim().toLowerCase();
    if (!cleaned) return base;
    return base.filter((a) => a.label.toLowerCase().includes(cleaned) || a.hint.toLowerCase().includes(cleaned));
  }, [t, collections, smartCols, q]);

  if (!open) return null;

  function pick(item: PaletteAction) {
    setOpen(false);
    navigate(item.to);
  }

  return (
    <div
      className="cinema-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("Command Palette", "快捷搜索")}
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="cinema-modal-card" style={{ width: "min(560px, 92vw)", borderRadius: 20, padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, borderBottom: "1px solid rgba(247,247,247,0.1)", paddingBottom: 10 }}>
          <MagnifyingGlass size={16} style={{ opacity: 0.7 }} />
          <input
            className="input"
            style={{ flex: 1, background: "transparent", border: "none", padding: "4px 0", fontSize: 14 }}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(actions.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && actions[activeIdx]) {
                e.preventDefault();
                pick(actions[activeIdx]);
              }
            }}
            placeholder={t("Jump to view, collection, smart view, watched folders...", "搜索页面、合集、智能分组或本地文件夹...")}
            autoFocus
          />
          <button type="button" className="dock-icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div style={{ maxHeight: 340, overflowY: "auto", marginTop: 10, display: "grid", gap: 4 }}>
          {actions.length === 0 ? (
            <p className="hint" style={{ padding: 12, textAlign: "center" }}>{t("No matching commands", "没有匹配项")}</p>
          ) : (
            actions.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => pick(item)}
                onMouseEnter={() => setActiveIdx(idx)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                  textAlign: "left",
                  padding: "9px 12px",
                  borderRadius: 12,
                  border: "1px solid transparent",
                  background: idx === activeIdx ? "rgba(229, 193, 123, 0.14)" : "transparent",
                  borderColor: idx === activeIdx ? "rgba(229, 193, 123, 0.35)" : "transparent",
                  color: "#f7f7f7",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                <span>{item.label}</span>
                <span style={{ fontSize: 11, opacity: 0.55 }}>{item.hint}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
