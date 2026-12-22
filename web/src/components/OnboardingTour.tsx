import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle, Compass, GearSix, WarningCircle, X } from "@phosphor-icons/react";
import { useI18n } from "../i18n";
import { EASE } from "../motion";
import { Portal } from "./ui";
import type { SystemStatus } from "../types";

export const ONBOARDING_STORAGE_KEY = "cinevec_onboarding_v1_done";

export default function OnboardingTour({
  open,
  status,
  onClose,
}: {
  open: boolean;
  status: SystemStatus | null;
  onClose: (markDone: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();

  const storageOk = status?.file_store?.status === "ok";
  const vectorOk = ["ok", "configured"].includes(status?.milvus?.status || "");
  const modelOk =
    ["ok", "ready"].includes(status?.embedding_model?.status || "") ||
    Boolean(status?.embedding_model?.inference_ready);

  const checks = [
    {
      label: t("Preview Storage", "预览存储"),
      ok: storageOk,
      detail: status?.file_store?.message || t("Checking...", "检测中..."),
    },
    {
      label: t("Vector Index", "向量索引"),
      ok: vectorOk,
      detail: status?.milvus?.message || t("Checking...", "检测中..."),
    },
    {
      label: t("Vision Encoder", "多模态模型"),
      ok: modelOk,
      detail: status?.embedding_model?.message || t("Checking...", "检测中..."),
    },
  ];

  return (
    <Portal>
      <AnimatePresence>
        {open ? (
          <motion.div
            className="tour-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => onClose(true)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={t("Quick Start · CineVec", "CineVec 快速上手")}
              className="tour-modal"
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.22, ease: EASE }}
              onClick={(e) => e.stopPropagation()}
            >
              <header className="tour-modal-head">
                <div className="tour-title-row">
                  <Compass size={19} weight="duotone" style={{ color: "#d4a853", flexShrink: 0 }} />
                  <h3>{t("Quick Start · CineVec", "CineVec 快速上手")}</h3>
                </div>
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => onClose(true)}
                  aria-label={t("Close", "关闭")}
                >
                  <X size={15} />
                </button>
              </header>

              <div className="tour-checks">
                {checks.map((item) => (
                  <div className="tour-check-row" key={item.label}>
                    {item.ok ? (
                      <CheckCircle size={16} weight="fill" style={{ color: "#d4a853", flexShrink: 0, marginTop: 2 }} />
                    ) : (
                      <WarningCircle size={16} weight="fill" style={{ color: "#e06a3e", flexShrink: 0, marginTop: 2 }} />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <strong>{item.label}</strong>
                      <p className="hint" style={{ margin: "2px 0 0" }}>{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>

              <ul className="tour-tips">
                <li>{t("Search by text, drop/Ctrl+V an image, pick multiple people (union), or search by face/keywords.", "支持文字搜画面、拖图或 Ctrl+V 贴图搜、多选人物并集混搜，以及人脸/关键词搜索。")}</li>
                <li>{t("Hover and scrub across any video card in Grid view to preview keyframes instantly.", "在胶片网格下，鼠标左右滑过视频卡片即可直接快扫关键帧预览。")}</li>
                <li>{t("Press Alt+B for Privacy Blur (hover card to peek), or Alt+P / double Esc for Boss Key decoy screen.", "按 Alt+B 开启隐私模糊（悬停单卡清晰），按 Alt+P 或双击 Esc 一键切老板键伪装屏。")}</li>
                <li>{t("Generate a Bearer Token in Settings to connect external plugins like CineGram.", "在「设置 → 插件 API Token」可一键复制连接配置，接入 CineGram 等外部插件。")}</li>
              </ul>

              <footer className="tour-modal-actions">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    onClose(true);
                    navigate("/settings");
                  }}
                >
                  <GearSix size={14} />
                  <span>{t("Settings", "去设置")}</span>
                </button>
                <button type="button" className="btn primary" onClick={() => onClose(true)}>
                  {t("Got it", "开始使用")}
                </button>
              </footer>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </Portal>
  );
}
