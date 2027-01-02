import type { Transition, Variants } from "motion/react";
import { useCallback, type MouseEvent as ReactMouseEvent } from "react";

/** MD3 motion curves (exact match to md3-demo/src/lib/motion.ts) */
export const MD3_EASE = {
  in: "cubic-bezier(0.05, 0.7, 0.1, 1)",
  out: "cubic-bezier(0.3, 0, 0.8, 0.15)",
  std: "cubic-bezier(0.2, 0, 0, 1)",
} as const;

export const EASE = [0.05, 0.7, 0.1, 1] as [number, number, number, number];
export const EASE_OUT = [0.3, 0, 0.8, 0.15] as [number, number, number, number];
export const EASE_STD = [0.2, 0, 0, 1] as [number, number, number, number];

export const spring: Transition = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 };
export const softSpring: Transition = { type: "spring", stiffness: 210, damping: 26, mass: 1 };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.48, ease: EASE } },
};

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.45, ease: EASE } },
};

export const stagger = (step = 0.028, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: step, delayChildren: delay } },
});

export const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.48, ease: EASE } },
};

export const overlay: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.3, ease: EASE_STD } },
  exit: { opacity: 0, transition: { duration: 0.22, ease: EASE_OUT } },
};

export const modal: Variants = {
  hidden: { opacity: 0, y: 20, scale: 0.96 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.46, ease: EASE } },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.22, ease: EASE_OUT } },
};

export type Box = { left: number; top: number; width: number; height: number };

export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/**
 * Shared-element transform without distortion: uniform scale + clip-path crop.
 * Returns keyframes that make an element laid out at `to` look like it sits at `from`.
 */
export function morphFrames(from: Box, to: Box, fromRadius = 14, toRadius = 14): Keyframe[] {
  const s = Math.max(from.width / to.width, from.height / to.height) || 1;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const ix = Math.max(0, (to.width - from.width / s) / 2);
  const iy = Math.max(0, (to.height - from.height / s) / 2);
  return [
    { transform: `translate(${dx}px, ${dy}px) scale(${s})`, clipPath: `inset(${iy}px ${ix}px round ${fromRadius / s}px)` },
    { transform: "translate(0px, 0px) scale(1)", clipPath: `inset(0px 0px round ${toRadius}px)` },
  ];
}

export const clipToBox = (b: Box, radius = 14) =>
  `inset(${b.top}px ${window.innerWidth - b.left - b.width}px ${window.innerHeight - b.top - b.height}px ${b.left}px round ${radius}px)`;

/**
 * Subtle 3D tilt hover effect for media cards (preserved CineVec signature micro-interaction).
 * Updates CSS custom properties `--tilt-rx`, `--tilt-ry`, `--tilt-gx`, `--tilt-gy` on the card element.
 */
export function useCardTilt(maxDeg = 5.5) {
  const onMouseMove = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      const rx = (0.5 - py) * maxDeg * 2;
      const ry = (px - 0.5) * maxDeg * 2;
      el.style.setProperty("--tilt-rx", `${rx.toFixed(2)}deg`);
      el.style.setProperty("--tilt-ry", `${ry.toFixed(2)}deg`);
      el.style.setProperty("--tilt-gx", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--tilt-gy", `${(py * 100).toFixed(1)}%`);
    },
    [maxDeg],
  );

  const onMouseLeave = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    const el = e.currentTarget;
    el.style.setProperty("--tilt-rx", "0deg");
    el.style.setProperty("--tilt-ry", "0deg");
  }, []);

  return { onMouseMove, onMouseLeave };
}
