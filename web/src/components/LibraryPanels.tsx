import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowsClockwise,
  BookmarkSimple,
  DownloadSimple,
  FolderOpen,
  Play,
  Plus,
  Shuffle,
  Tag,
  Trash,
  Wrench,
} from "@phosphor-icons/react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { formatDuration } from "../utils/formatDuration";
import type { ArchiveHealthSummary, ClipItem, TagSummaryItem, WatchedFolderItem } from "../types";

export function ClipsWallPanel({
  onOpenClip,
}: {
  onOpenClip: (assetId: string, startSeconds: number) => void;
}) {
  const { t } = useI18n();
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [total, setTotal] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (isShuffle = shuffle) => {
    setLoading(true);
    try {
      const res = await api.clips({ shuffle: isShuffle, limit: 100 });
      setClips(res.items || []);
      setTotal(res.total || 0);
    } catch {
      setClips([]);
    } finally {
      setLoading(false);
    }
  }, [shuffle]);

  useEffect(() => {
    void load(shuffle);
  }, [load, shuffle]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <span className="hint">{t(`${total} saved highlight clips`, `共 ${total} 个高光片段书签`)}</span>
        <button
          type="button"
          className={`cinema-about-btn${shuffle ? " active" : ""}`}
          onClick={() => setShuffle((v) => !v)}
        >
          <Shuffle size={13} /> {t("Randomize", "随机换一批")}
        </button>
      </div>
      {loading ? (
        <p className="hint">{t("Loading clips...", "加载片段中...")}</p>
      ) : clips.length === 0 ? (
        <p className="hint">{t("No clips bookmarked yet. Press M inside Screening Room to save moments.", "还没有标记的片段，在播放页按 M 即可随时标记精彩时刻。")}</p>
      ) : (
        <div className="library-grid">
          {clips.map((c) => (
            <article
              key={c.id}
              className="lib-tile"
              style={{ cursor: "pointer", padding: 14, display: "grid", gap: 8 }}
              onClick={() => onOpenClip(c.asset_id, c.start_seconds)}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "#e5c17b" }}>
                  <BookmarkSimple size={13} weight="fill" />
                  {formatDuration(c.start_seconds) || "0:00"}
                  {c.end_seconds != null ? ` → ${formatDuration(c.end_seconds)}` : ""}
                </span>
                <Play size={14} weight="fill" style={{ color: "#e5c17b" }} />
              </div>
              <strong style={{ fontSize: 14 }}>{c.title || c.label}</strong>
              <span className="hint" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {c.asset_display_name}
              </span>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function TagManagerPanel() {
  const { t } = useI18n();
  const [items, setItems] = useState<TagSummaryItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [mergeTarget, setMergeTarget] = useState("");
  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.tagsSummary();
      setItems(res.items || []);
    } catch (ex) {
      setMsg(ex instanceof Error ? ex.message : "Failed to load tags");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRename(oldName: string) {
    const next = renameVal.trim();
    setRenamingTag(null);
    if (!next || next === oldName) return;
    try {
      await api.renameTag(oldName, next);
      setMsg(t(`Renamed ${oldName} -> ${next}`, `已重命名 ${oldName} → ${next}`));
      await load();
    } catch (ex) {
      setMsg(ex instanceof Error ? ex.message : "Rename failed");
    }
  }

  async function handleMerge(e: FormEvent) {
    e.preventDefault();
    const target = mergeTarget.trim();
    if (!target || selected.length === 0) return;
    try {
      await api.mergeTags(selected, target);
      setMsg(t(`Merged ${selected.length} tags into ${target}`, `已将 ${selected.length} 个标签合并至 ${target}`));
      setSelected([]);
      setMergeTarget("");
      await load();
    } catch (ex) {
      setMsg(ex instanceof Error ? ex.message : "Merge failed");
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <form onSubmit={(e) => void handleMerge(e)} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="hint">{t(`${selected.length} selected for merge`, `已勾选 ${selected.length} 个待合并`)}</span>
          <input
            className="input"
            style={{ width: 170, height: 32 }}
            value={mergeTarget}
            onChange={(e) => setMergeTarget(e.target.value)}
            placeholder={t("Target canonical tag...", "合并为目标标签...")}
          />
          <button type="submit" className="btn primary" disabled={selected.length === 0 || !mergeTarget.trim()}>
            {t("Merge Tags", "合并标签")}
          </button>
        </form>
        <button
          type="button"
          className="btn ghost"
          onClick={() =>
            void api
              .cleanupOrphanTags()
              .then((r) => {
                setMsg(t(`Cleaned ${r.removed} orphan tag definitions`, `已清理 ${r.removed} 条孤儿标签定义`));
                void load();
              })
              .catch((ex) => setMsg(ex instanceof Error ? ex.message : "Cleanup failed"))
          }
        >
          {t("Cleanup Orphans", "清理空标签")}
        </button>
      </div>
      {msg ? <p className="hint" style={{ color: "#e5c17b" }}>{msg}</p> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 10 }}>
        {items.map((item) => {
          const isSel = selected.includes(item.tag);
          return (
            <div
              key={item.tag}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "10px 12px",
                borderRadius: 12,
                border: isSel ? "1px solid rgba(229,193,123,0.55)" : "1px solid rgba(247,247,247,0.1)",
                background: isSel ? "rgba(229,193,123,0.1)" : "rgba(24,23,22,0.7)",
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={isSel}
                  onChange={() => setSelected((prev) => (isSel ? prev.filter((x) => x !== item.tag) : [...prev, item.tag]))}
                />
                {renamingTag === item.tag ? (
                  <input
                    className="input"
                    style={{ height: 26, fontSize: 12, width: "100%" }}
                    value={renameVal}
                    onChange={(e) => setRenameVal(e.target.value)}
                    onBlur={() => void handleRename(item.tag)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleRename(item.tag);
                      } else if (e.key === "Escape") {
                        setRenamingTag(null);
                      }
                    }}
                    autoFocus
                  />
                ) : (
                  <span
                    style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    onDoubleClick={() => {
                      setRenamingTag(item.tag);
                      setRenameVal(item.tag);
                    }}
                    title={t("Double click to rename", "双击重命名")}
                  >
                    <Tag size={12} style={{ marginRight: 5, verticalAlign: "-1px", color: "#e5c17b" }} />
                    {item.tag}
                  </span>
                )}
              </label>
              <span style={{ fontSize: 11, opacity: 0.65 }}>{item.count}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ArchiveHealthSummaryPanel() {
  const { t } = useI18n();
  const [health, setHealth] = useState<ArchiveHealthSummary | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const h = await api.archiveHealth().catch(() => null);
    if (h) setHealth(h);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleDownloadBackup() {
    try {
      const data = await api.exportMetadataSnapshot();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cinevec-metadata-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Backup export failed");
    }
  }

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 15 }}>
          <Wrench size={16} /> {t("Archive Health & Backup", "数据维护与备份")}
        </strong>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn"
            onClick={() =>
              void api
                .retryFailedJobs()
                .then((r) => {
                  setMsg(t(`Queued ${r.retried} failed jobs for retry`, `已将 ${r.retried} 个失败任务重新入队`));
                  void load();
                })
                .catch((ex) => setErr(ex instanceof Error ? ex.message : "Retry failed"))
            }
          >
            <ArrowsClockwise size={14} /> {t("Retry Failed Jobs", "一键重试失败任务")}
          </button>
          <button type="button" className="btn primary" onClick={() => void handleDownloadBackup()}>
            <DownloadSimple size={14} /> {t("Export Metadata JSON", "导出数据备份")}
          </button>
        </div>
      </div>
      {err ? <p className="hint" style={{ color: "#fda4af" }}>{err}</p> : null}
      {msg ? <p className="hint" style={{ color: "#e5c17b" }}>{msg}</p> : null}
      {health ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
          {[
            { k: t("Active Assets", "正常文件"), v: health.total_assets },
            { k: t("Untagged", "无标签"), v: health.untagged_count },
            { k: t("No Synopsis", "缺少剧情"), v: health.no_description_count },
            { k: t("No Cover", "缺少封面"), v: health.no_cover_count },
            { k: t("Source Invalid", "原文件丢失"), v: health.source_invalid_count },
            { k: t("Failed Jobs", "失败任务"), v: health.failed_jobs_count },
          ].map((s) => (
            <div
              key={s.k}
              style={{
                padding: "12px 14px",
                borderRadius: 14,
                border: "1px solid rgba(247,247,247,0.1)",
                background: "rgba(22,21,20,0.75)",
              }}
            >
              <div className="hint" style={{ fontSize: 11 }}>{s.k}</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: "#e5c17b", marginTop: 4 }}>{s.v}</div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function WatchedFoldersPanel() {
  const { t } = useI18n();
  const [folders, setFolders] = useState<WatchedFolderItem[]>([]);
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [intervalSec, setIntervalSec] = useState(60);
  const [defaultSeries, setDefaultSeries] = useState("");
  const [defaultTags, setDefaultTags] = useState("");
  const [recursive, setRecursive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const wf = await api.watchFolders().catch(() => ({ items: [] }));
    setFolders(wf.items || []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAddFolder(e: FormEvent) {
    e.preventDefault();
    if (!path.trim() || busy) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await api.createWatchFolder({
        name: name.trim() || undefined,
        path: path.trim(),
        recursive,
        interval_seconds: intervalSec,
        default_series: defaultSeries.trim() || null,
        default_tags: defaultTags.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        scan_now: true,
      });
      setName("");
      setPath("");
      setDefaultSeries("");
      setDefaultTags("");
      setMsg(t("Watched folder added and synced.", "本地文件夹已添加并完成首次同步。"));
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : t("Failed to add folder", "添加文件夹失败"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 15 }}>
        <FolderOpen size={16} /> {t("Local Watched Folders (Auto Add & Remove)", "本地文件夹自动同步")}
      </strong>
      <p className="hint" style={{ margin: 0 }}>
        {t(
          "Zero-copy streaming from local paths. Added or deleted files are synced automatically; original files are never modified.",
          "零拷贝直连播放本地文件，自动感知目录新增与删除；绝不修改或删除磁盘原文件。",
        )}
      </p>
      <form onSubmit={(e) => void handleAddFolder(e)} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <input className="input" style={{ width: 140, height: 34 }} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Alias", "别名")} />
        <input className="input" style={{ width: 260, height: 34 }} value={path} onChange={(e) => setPath(e.target.value)} placeholder={t("Local folder path (e.g. D:\\Videos)", "本地目录路径（如 D:\\Videos）")} required />
        <input className="input" style={{ width: 120, height: 34 }} value={defaultSeries} onChange={(e) => setDefaultSeries(e.target.value)} placeholder={t("Default series", "默认系列")} />
        <input className="input" style={{ width: 140, height: 34 }} value={defaultTags} onChange={(e) => setDefaultTags(e.target.value)} placeholder={t("Default tags (a,b)", "默认标签(逗号)")} />
        <input className="input" type="number" min={10} style={{ width: 80, height: 34 }} value={intervalSec} onChange={(e) => setIntervalSec(Number(e.target.value) || 60)} title={t("Scan interval (s)", "扫描间隔(秒)")} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
          <input type="checkbox" checked={recursive} onChange={(e) => setRecursive(e.target.checked)} />
          {t("Recursive", "包含子文件夹")}
        </label>
        <button type="submit" className="btn primary" disabled={busy || !path.trim()}>
          <Plus size={14} /> {t("Add & Watch", "添加文件夹")}
        </button>
      </form>
      {err ? <p className="hint" style={{ color: "#fda4af" }}>{err}</p> : null}
      {msg ? <p className="hint" style={{ color: "#e5c17b" }}>{msg}</p> : null}

      <div style={{ display: "grid", gap: 8 }}>
        {folders.length === 0 ? (
          <p className="hint">{t("No watched folders yet. Add a local directory to auto-sync added and deleted files.", "暂未添加本地文件夹。添加后，磁盘文件的新增与删除会自动同步到资料库。")}</p>
        ) : (
          folders.map((wf) => (
            <div
              key={wf.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
                padding: "12px 14px",
                borderRadius: 14,
                border: "1px solid rgba(247,247,247,0.1)",
                background: "rgba(22,21,20,0.75)",
              }}
            >
              <div style={{ display: "grid", gap: 3 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong>{wf.name}</strong>
                  <span className="hint" style={{ fontSize: 11 }}>{wf.path}</span>
                  <span style={{ fontSize: 11, color: wf.last_status === "unavailable" ? "#fda4af" : "#34d399" }}>
                    [{wf.last_status}]
                  </span>
                </div>
                <span className="hint" style={{ fontSize: 12 }}>
                  {wf.last_message || t("Waiting for scan", "等待首次扫描")} · {t(`Every ${wf.interval_seconds}s`, `每 ${wf.interval_seconds} 秒`)}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    void api
                      .scanWatchFolder(wf.id)
                      .then((r) => {
                        setMsg(r.message || t("Scan finished", "扫描完成"));
                        void load();
                      })
                      .catch((ex) => setErr(ex instanceof Error ? ex.message : "Scan failed"))
                  }
                >
                  <ArrowsClockwise size={13} /> {t("Scan Now", "立即扫描")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    void api
                      .patchWatchFolder(wf.id, { enabled: !wf.enabled })
                      .then(() => void load())
                      .catch((ex) => setErr(ex instanceof Error ? ex.message : "Update failed"))
                  }
                >
                  {wf.enabled ? t("Pause", "暂停") : t("Resume", "启用")}
                </button>
                <button
                  type="button"
                  className="btn danger ghost"
                  onClick={() =>
                    void api
                      .deleteWatchFolder(wf.id, false)
                      .then(() => void load())
                      .catch((ex) => setErr(ex instanceof Error ? ex.message : "Delete failed"))
                  }
                >
                  <Trash size={13} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

export function ArchiveHealthPanel() {
  return (
    <div style={{ display: "grid", gap: 22 }}>
      <ArchiveHealthSummaryPanel />
      <WatchedFoldersPanel />
    </div>
  );
}
