import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Clock, Rows, Timer } from "@phosphor-icons/react";
import { EASE } from "../../motion";
import type { FaceSettings, SampleSettings } from "../../types";

export type SettingsTab = "general" | "watch" | "plugins" | "storage" | "security" | "maintenance";
export const SETTINGS_TABS: SettingsTab[] = ["general", "watch", "plugins", "storage", "security", "maintenance"];

export const emptyFace: FaceSettings = {
  enabled: false,
  cluster_threshold: 0.40,
  det_threshold: 0.55,
  min_face_px: 24,
  sync_person_tags: true,
};

export const samplingPresets = [
  {
    key: "compact",
    interval: 8,
    labelEn: "Space Saver (8s)",
    labelZh: "省空间（每 8 秒 1 帧）",
    hintEn: "Fewer frames & fastest indexing for huge video libraries.",
    hintZh: "抽帧更少、入库最快，适合超大视频库。",
  },
  {
    key: "balanced",
    interval: 5,
    labelEn: "Balanced (5s · Recommended)",
    labelZh: "标准推荐（每 5 秒 1 帧）",
    hintEn: "Best balance of recall accuracy and storage footprint.",
    hintZh: "找画面精度与空间占用的默认黄金平衡。",
  },
  {
    key: "detailed",
    interval: 2,
    labelEn: "High Precision (2s)",
    labelZh: "精细定位（每 2 秒 1 帧）",
    hintEn: "Captures short cuts & fast scenes with higher frame count.",
    hintZh: "不错过短镜头与快速画面，占用稍高。",
  },
] as const;

export const searchStrictnessPresets = [
  {
    key: "relaxed",
    threshold: null as number | null,
    labelEn: "Relaxed (All Top N)",
    labelZh: "宽松（不过滤）",
    hintEn: "Returns all top ranked matches without score cutoff.",
    hintZh: "按相似度排序返回全部 Top N，适合模糊回忆搜片。",
  },
  {
    key: "balanced",
    threshold: 0.25,
    labelEn: "Standard (0.25)",
    labelZh: "标准（推荐）",
    hintEn: "Filters obvious noise while keeping broad visual matches.",
    hintZh: "过滤明显不相关画面，日常搜索更干净。",
  },
  {
    key: "strict",
    threshold: 0.35,
    labelEn: "Strict (0.35)",
    labelZh: "严格（高精度）",
    hintEn: "Only returns high-confidence visual matches.",
    hintZh: "只保留高置信度画面，精确找特定镜头。",
  },
] as const;

export const modeDefs: { value: SampleSettings["mode"]; labelEn: string; labelZh: string; hintEn: string; hintZh: string; icon: ReactNode }[] = [
  { value: "interval_seconds", labelEn: "Interval (sec)", labelZh: "按时间间隔", hintEn: "Default: 1 frame every 5s.", hintZh: "默认每 5 秒取 1 帧。", icon: <Clock size={17} /> },
  { value: "adaptive", labelEn: "Adaptive (Recommended)", labelZh: "长片自适应（推荐）", hintEn: "≤15m: 5s/f · 15–45m: 10s/f · >45m: 15s/f (max 360f).", hintZh: "≤15分每5秒 · 15-45分每10秒 · 长电影每15秒(上限360帧)。", icon: <Timer size={17} /> },
  { value: "uniform_total", labelEn: "Uniform Total", labelZh: "按总帧数均匀", hintEn: "Fixed frame count evenly across the video.", hintZh: "整段视频均匀取固定数量。", icon: <Rows size={17} /> },
  { value: "frames_per_minute", labelEn: "Frames / Min", labelZh: "每分钟帧数", hintEn: "e.g. 12 frames per minute.", hintZh: "例如每分钟 12 帧。", icon: <Timer size={17} /> },
];

export const emptySearch = {
  top_n: 20,
  max_previews_per_video: 5,
  counting_mode: "asset" as const,
  fusion: "visual_first" as const,
  subtitle_agg: "max" as const,
  rrf_k: 60,
  score_threshold: null as number | null,
  oversample_factor: 4,
  max_scan: 400,
  metric: "cosine",
};

export function Panel({
  icon,
  title,
  hint,
  children,
  delay = 0,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  children: ReactNode;
  delay?: number;
}) {
  return (
    <motion.section
      className="panel"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: EASE, delay }}
    >
      <header className="panel-head">
        <span className="panel-icon">{icon}</span>
        <div>
          <h3>{title}</h3>
          {hint ? <p className="hint">{hint}</p> : null}
        </div>
      </header>
      <div className="panel-body">{children}</div>
    </motion.section>
  );
}
