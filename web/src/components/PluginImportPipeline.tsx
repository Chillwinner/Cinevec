import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  CheckCircle,
  CloudArrowDown,
  Database,
  MagnifyingGlass,
  SpinnerGap,
  TerminalWindow,
  UploadSimple,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useI18n } from "../i18n";
import type {
  PluginPipeline,
  PluginPipelineItem,
  PluginPipelineStage,
  PluginPipelineStageId,
  PluginRun,
} from "../types";

type Props = {
  run: PluginRun;
  pluginKind: "cinegram" | "cinealist";
  onDismiss?: () => void;
};

type StageMeta = {
  id: PluginPipelineStageId;
  num: string;
  en: string;
  zh: string;
  downloadZh?: string;
};

const STAGES: StageMeta[] = [
  { id: "scan", num: "01", en: "Scan Queue", zh: "扫描队列" },
  { id: "download", num: "02", en: "Fetch Media", zh: "拉取媒体" },
  { id: "upload", num: "03", en: "Import Core", zh: "导入本体" },
  { id: "done", num: "04", en: "Indexed", zh: "入库完成" },
];

function fmtBytes(n?: number) {
  if (!n || n <= 0) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function synthesizePipeline(run: PluginRun, pluginKind: string): PluginPipeline {
  const res = (run.result || {}) as Record<string, unknown>;
  const imported = Number(res.imported ?? 0);
  const skipped = Number(res.skipped ?? 0);
  const failed = Number(res.failed ?? 0);
  const pct = Math.max(0, Math.min(1, Number(run.progress || 0)));
  const isRunning = run.status === "running";
  const stepText = run.step || "";

  let activeStage: PluginPipelineStageId = "done";
  if (isRunning) {
    if (pct < 0.08 || /扫描|获取消息|目录/.test(stepText)) activeStage = "scan";
    else if (/上传|导入本体|写入|索引/.test(stepText)) activeStage = "upload";
    else activeStage = "download";
  }

  const total = Math.max(imported + skipped + failed, isRunning ? 1 : 0);
  const stages: PluginPipelineStage[] = [
    {
      id: "scan",
      waiting: 0,
      running: isRunning && activeStage === "scan" ? 1 : 0,
      done: isRunning && activeStage === "scan" ? 0 : total,
      failed: 0,
    },
    {
      id: "download",
      waiting: 0,
      running: isRunning && activeStage === "download" ? 1 : 0,
      done: activeStage === "upload" || !isRunning ? imported + failed : 0,
      failed: 0,
    },
    {
      id: "upload",
      waiting: 0,
      running: isRunning && activeStage === "upload" ? 1 : 0,
      done: !isRunning ? imported : 0,
      failed,
    },
    {
      id: "done",
      waiting: 0,
      running: 0,
      done: imported,
      failed,
      skipped,
    },
  ];

  return {
    source: pluginKind,
    total,
    stages,
    items: [],
  };
}

function StageIcon({ id, spinning }: { id: PluginPipelineStageId; spinning?: boolean }) {
  if (spinning) return <SpinnerGap size={15} className="spin" />;
  switch (id) {
    case "scan":
      return <MagnifyingGlass size={15} weight="bold" />;
    case "download":
      return <CloudArrowDown size={15} weight="bold" />;
    case "upload":
      return <UploadSimple size={15} weight="bold" />;
    case "done":
      return <Database size={15} weight="bold" />;
  }
}

export default function PluginImportPipeline({ run, pluginKind, onDismiss }: Props) {
  const { t } = useI18n();
  const [pinnedStage, setPinnedStage] = useState<PluginPipelineStageId | "all" | null>(null);
  const [showLogs, setShowLogs] = useState(false);

  const pipeline = useMemo<PluginPipeline>(() => {
    const raw = run.result?.pipeline;
    if (raw && Array.isArray(raw.stages) && raw.stages.length === 4) {
      return raw;
    }
    return synthesizePipeline(run, pluginKind);
  }, [run, pluginKind]);

  const stageMap = useMemo(() => {
    const map = new Map<PluginPipelineStageId, PluginPipelineStage>();
    for (const st of pipeline.stages) map.set(st.id, st);
    return map;
  }, [pipeline]);

  // Reset user filter pin when a new run starts
  useEffect(() => {
    setPinnedStage(null);
  }, [run.id]);

  // Auto-follow the currently active stage while running unless user explicitly clicked a stage
  const autoStage = useMemo<PluginPipelineStageId | "all">(() => {
    if (run.status === "running") {
      for (const id of ["upload", "download", "scan"] as const) {
        if ((stageMap.get(id)?.running || 0) > 0) return id;
      }
      if ((stageMap.get("download")?.waiting || 0) > 0) return "download";
    }
    return "all";
  }, [run.status, stageMap]);

  const activeFilter = pinnedStage ?? autoStage;

  const filteredItems = useMemo(() => {
    const items = pipeline.items || [];
    if (activeFilter === "all") return items;
    if (activeFilter === "scan") {
      return items;
    }
    return items.filter((it) => {
      if (activeFilter === "done") {
        return it.stage === "done" || it.status === "failed";
      }
      return it.stage === activeFilter;
    });
  }, [pipeline.items, activeFilter]);

  const doneStage = stageMap.get("done");
  const importedCount = doneStage?.done ?? 0;
  const skippedCount = doneStage?.skipped ?? 0;
  const failedCount = doneStage?.failed ?? 0;
  const pct = Math.max(0, Math.min(100, Math.round((run.progress || 0) * 100)));
  const isRunning = run.status === "running";
  const isFailed = run.status === "failed";
  const pillId = `transfer-deck-pill-${run.id}`;

  function stageStatusTone(st?: PluginPipelineStage): "running" | "failed" | "done" | "idle" {
    if (!st) return "idle";
    if (st.running > 0) return "running";
    if (st.failed > 0) return "failed";
    if (st.done > 0 || (st.skipped || 0) > 0) return "done";
    return "idle";
  }

  function itemStageLabel(it: PluginPipelineItem) {
    if (it.status === "skipped") return t("Skipped", "已跳过");
    if (it.status === "failed") return t("Failed", "失败");
    switch (it.stage) {
      case "scan":
        return t("Scanning", "扫描中");
      case "download":
        return it.status === "running"
          ? pluginKind === "cinegram"
            ? t("Downloading TG", "TG 拉取中")
            : t("Fetching Cloud", "网盘拉取中")
          : t("Queued", "排队中");
      case "upload":
        return t("Importing Core", "导入本体中");
      case "done":
        return t("Indexed", "已入库");
    }
  }

  return (
    <section
      className={`transfer-deck${isRunning ? " is-running" : ""}${isFailed ? " is-failed" : ""}`}
      aria-label={t("Import transfer pipeline", "导入流水线")}
    >
      {/* Top Status Ribbon */}
      <div className="transfer-deck-head">
        <div className="transfer-deck-status">
          <span
            className={`transfer-deck-dot ${isRunning ? "running" : isFailed ? "failed" : "done"}`}
            aria-hidden="true"
          />
          <div className="transfer-deck-title-wrap">
            <strong className="transfer-deck-step">
              {run.step || (isRunning ? t("Processing...", "正在处理...") : t("Completed", "已完成"))}
            </strong>
            <div className="transfer-deck-chips">
              <span className="transfer-chip">
                {t(`Total ${pipeline.total}`, `总计 ${pipeline.total}`)}
              </span>
              <span className="transfer-chip ok">
                {t(`Imported ${importedCount}`, `已入库 ${importedCount}`)}
              </span>
              {skippedCount > 0 ? (
                <span className="transfer-chip muted">
                  {t(`Skipped ${skippedCount}`, `跳过 ${skippedCount}`)}
                </span>
              ) : null}
              {failedCount > 0 ? (
                <span className="transfer-chip warn">
                  {t(`Failed ${failedCount}`, `失败 ${failedCount}`)}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="transfer-deck-actions">
          <span className="transfer-deck-pct">{pct}%</span>
          <button
            type="button"
            className={`btn ghost transfer-log-btn${showLogs ? " active" : ""}`}
            onClick={() => setShowLogs((v) => !v)}
          >
            <TerminalWindow size={13} />
            <span>
              {t(`Logs (${run.logs.length})`, `日志 (${run.logs.length})`)}
            </span>
          </button>
          {!isRunning && onDismiss ? (
            <button
              type="button"
              className="dock-icon-btn"
              onClick={onDismiss}
              aria-label={t("Dismiss", "关闭")}
              title={t("Close panel", "收起面板")}
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Slim luminous progress rail */}
      <div className="transfer-deck-rail" aria-hidden="true">
        <div
          className={`transfer-deck-rail-fill${isFailed ? " is-failed" : ""}`}
          style={{ width: `${Math.max(isRunning ? 4 : 0, pct)}%` }}
        />
      </div>

      {/* 4-Column Stage Deck */}
      <div className="transfer-stage-deck" role="tablist" aria-label={t("Import stages", "导入阶段")}>
        {STAGES.map((meta) => {
          const st = stageMap.get(meta.id);
          const tone = stageStatusTone(st);
          const selected = activeFilter === meta.id;
          const running = st?.running ?? 0;
          const waiting = st?.waiting ?? 0;
          const done = st?.done ?? 0;
          const skipped = st?.skipped ?? 0;
          const failed = st?.failed ?? 0;
          const headline = running > 0 ? running : done;

          return (
            <button
              key={meta.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`transfer-stage-card tone-${tone}${selected ? " is-selected" : ""}`}
              onClick={() => setPinnedStage((cur) => (cur === meta.id ? "all" : meta.id))}
            >
              {selected ? (
                <motion.span
                  layoutId={pillId}
                  className="transfer-stage-ring"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  aria-hidden="true"
                />
              ) : null}
              <span className="transfer-stage-strip" aria-hidden="true" />
              <div className="transfer-stage-top">
                <span className="transfer-stage-code">{meta.num}</span>
                <span className="transfer-stage-icon">
                  <StageIcon id={meta.id} spinning={running > 0} />
                </span>
              </div>
              <div className="transfer-stage-mid">
                <span className="transfer-stage-name">{t(meta.en, meta.zh)}</span>
                <strong className="transfer-stage-num">{headline}</strong>
              </div>
              <div className="transfer-stage-foot">
                {meta.id === "scan" ? (
                  <span>
                    {running > 0
                      ? t("Scanning...", "扫描去重中")
                      : t(`Queued ${done}`, `已就绪 ${done}`)}
                  </span>
                ) : meta.id === "done" ? (
                  <span>
                    {skipped > 0 || failed > 0
                      ? t(`Skip ${skipped} · Fail ${failed}`, `跳过 ${skipped} · 失败 ${failed}`)
                      : t(`Ready ${done}`, `已入库 ${done}`)}
                  </span>
                ) : (
                  <span>
                    {t(
                      `Active ${running} · Wait ${waiting}`,
                      `进行 ${running} · 排队 ${waiting}`,
                    )}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Live File Inspector */}
      {(pipeline.items && pipeline.items.length > 0) || showLogs ? (
        <div className="transfer-inspector">
          <div className="transfer-inspector-bar">
            <span className="transfer-inspector-title">
              {activeFilter === "all"
                ? t("All Files", "全部文件进度")
                : t(
                    `Stage: ${STAGES.find((s) => s.id === activeFilter)?.en || activeFilter}`,
                    `当前筛选：${STAGES.find((s) => s.id === activeFilter)?.zh || activeFilter}`,
                  )}
            </span>
            {activeFilter !== "all" ? (
              <button
                type="button"
                className="transfer-filter-reset"
                onClick={() => setPinnedStage("all")}
              >
                {t("Show all", "查看全部")}
              </button>
            ) : null}
          </div>

          {filteredItems.length > 0 ? (
            <div className="transfer-file-list">
              {filteredItems.map((it) => {
                const hasBytes = Boolean(it.bytes_total && it.bytes_total > 0);
                const itemPct =
                  it.status === "completed"
                    ? 100
                    : it.stage === "download" && it.status === "running" && hasBytes
                      ? Math.max(4, Math.min(99, Math.round(((it.bytes_done || 0) / it.bytes_total!) * 100)))
                      : it.stage === "upload" && it.status === "running"
                        ? 100
                        : 0;
                const isIndeterminate =
                  it.status === "running" &&
                  (it.stage === "upload" || (it.stage === "download" && !hasBytes));

                return (
                  <div
                    key={it.id}
                    className={`transfer-file-row status-${it.status} stage-${it.stage}`}
                  >
                    <div className="transfer-file-main">
                      <span className="transfer-file-icon" aria-hidden="true">
                        {it.status === "running" ? (
                          <SpinnerGap size={13} className="spin" />
                        ) : it.status === "failed" ? (
                          <WarningCircle size={14} weight="fill" />
                        ) : it.status === "completed" ? (
                          <CheckCircle size={14} weight="fill" />
                        ) : (
                          <span className="transfer-file-dot" />
                        )}
                      </span>
                      <span className="transfer-file-name" title={it.name}>
                        {it.name}
                      </span>
                      <span className={`transfer-file-badge stage-${it.stage} status-${it.status}`}>
                        {itemStageLabel(it)}
                      </span>
                    </div>

                    <div className="transfer-file-meta">
                      {it.error ? (
                        <span className="transfer-file-err" title={it.error}>
                          {it.error}
                        </span>
                      ) : (
                        <span className="transfer-file-detail">
                          {it.detail || (hasBytes ? fmtBytes(it.bytes_total) : "")}
                        </span>
                      )}
                    </div>

                    {it.status === "running" ? (
                      <div className="transfer-file-bar" aria-hidden="true">
                        <div
                          className={`transfer-file-bar-fill${isIndeterminate ? " is-indeterminate" : ""}`}
                          style={isIndeterminate ? undefined : { width: `${itemPct}%` }}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="transfer-file-empty">
              {t("No files in this stage right now.", "当前阶段暂无文件。")}
            </div>
          )}

          {showLogs && run.logs.length > 0 ? (
            <pre className="plugin-log-box transfer-raw-logs">{run.logs.slice(-24).join("\n")}</pre>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
