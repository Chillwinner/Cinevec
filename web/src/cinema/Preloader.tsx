import { AnimatePresence, motion } from "motion/react";

export default function Preloader({
  ready,
  onDone,
}: {
  ready: boolean;
  onDone?: () => void;
}) {
  if (ready) {
    onDone?.();
  }
  return (
    <AnimatePresence>
      {!ready ? (
        <motion.div
          className="cinema-top-progress"
          role="progressbar"
          aria-label="Loading CineVec"
          initial={{ opacity: 0.9, scaleX: 0.15 }}
          animate={{ opacity: 1, scaleX: 0.78 }}
          exit={{ opacity: 0, scaleX: 1, transition: { duration: 0.25 } }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        />
      ) : null}
    </AnimatePresence>
  );
}
