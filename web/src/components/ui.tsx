import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Info, WarningCircle } from "@phosphor-icons/react";
import { EASE, spring } from "../motion";

export function Portal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}

/** MD3 enter/exit mount presence helper (matches md3-demo/src/components/ui.tsx) */
export function usePresence(open: boolean, exit = 220) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) return;
    const t = window.setTimeout(() => setMounted(false), exit);
    return () => window.clearTimeout(t);
  }, [open, exit]);
  return { mounted: open || mounted, state: open ? ("open" as const) : ("closed" as const) };
}

/** Geometric gold hexagon logo mark from md3-demo */
export function Md3Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 1.5L21 6.75v10.5L12 22.5 3 17.25V6.75z" fill="none" stroke="#D4A853" strokeWidth="1.2" />
      <path d="M9.5 8l7 4-7 4z" fill="#D4A853" />
    </svg>
  );
}

/** Morphing sliding indicator — full-size layer revealed with clip-path (1:1 md3-demo) */
export function Md3Tabs<T extends string>({
  items,
  value,
  onChange,
  vertical,
  className = "",
  small,
  line,
  ariaLabel,
}: {
  items: { id: T; label: ReactNode; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  vertical?: boolean;
  className?: string;
  small?: boolean;
  line?: boolean;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState("inset(0 100% 0 0)");
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const measure = () => {
      const el = root.querySelector<HTMLElement>(`[data-tab="${CSS.escape(value)}"]`);
      if (!el) {
        setClip("inset(0 100% 0 0)");
        return;
      }
      const r = root.scrollWidth - el.offsetLeft - el.offsetWidth;
      const b = root.scrollHeight - el.offsetTop - el.offsetHeight;
      const top = line ? el.offsetTop + el.offsetHeight - 2 : el.offsetTop;
      setClip(`inset(${top}px ${r}px ${b}px ${el.offsetLeft}px round ${vertical ? 10 : 99}px)`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    root.querySelectorAll("[data-tab]").forEach((e) => ro.observe(e));
    const t = window.setTimeout(() => setReady(true), 50);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [value, items.length, vertical, line]);

  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={ariaLabel}
      className={`md3-tabs${vertical ? " is-vertical" : ""}${small ? " is-small" : ""}${className ? ` ${className}` : ""}`}
    >
      <span
        aria-hidden="true"
        className={`md3-tabs-pill${line ? " is-line" : ""}`}
        style={{ clipPath: clip, transition: ready ? "clip-path .38s var(--ease-std)" : "none" }}
      />
      {items.map((it) => (
        <button
          type="button"
          key={it.id}
          data-tab={it.id}
          role="tab"
          aria-selected={value === it.id}
          title={it.title}
          onClick={() => onChange(it.id)}
          className={`state md3-tab-btn${value === it.id ? " is-active" : ""}`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Smooth MD3 Collapse (grid-template-rows 0fr <-> 1fr) */
export function Collapse({ open, children, className = "" }: { open: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={`md3-collapse${open ? " is-open" : ""}${className ? ` ${className}` : ""}`} aria-hidden={!open}>
      <div className="md3-collapse-inner">{children}</div>
    </div>
  );
}

/** 2px gold progress bar */
export function Md3Bar({ value, className = "" }: { value: number; className?: string }) {
  return (
    <div className={`md3-bar${className ? ` ${className}` : ""}`}>
      <div className="md3-bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }} />
    </div>
  );
}

/** Gold pill switch */
export function Md3Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="md3-switch"
    >
      <span className="md3-switch-track" />
      <span className="md3-switch-thumb" />
    </button>
  );
}

/** MD3 Icon Button with state layer */
export function Md3IconBtn({
  label,
  onClick,
  active,
  className = "",
  children,
  ariaExpanded,
}: {
  label: string;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  active?: boolean;
  className?: string;
  children: ReactNode;
  ariaExpanded?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={ariaExpanded}
      title={label}
      onClick={onClick}
      className={`state md3-icon-btn${active ? " is-active" : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
    </button>
  );
}

/** MD3 Pop Menu with pop-in/pop-out clip-path animation */
export function Md3Menu({
  trigger,
  children,
  align = "right",
  up,
  className = "",
  width = 210,
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  up?: boolean;
  className?: string;
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const p = usePresence(open, 200);

  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k, true);
    return () => {
      document.removeEventListener("pointerdown", h);
      window.removeEventListener("keydown", k, true);
    };
  }, [open]);

  return (
    <div ref={ref} className={`md3-menu-wrap${className ? ` ${className}` : ""}`}>
      {trigger(open, () => setOpen((o) => !o))}
      {p.mounted ? (
        <div
          data-state={p.state}
          style={{ width }}
          className={`pop glass md3-menu-pop align-${align} ${up ? "dir-up" : "dir-down"}`}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

export function Md3MenuItem({
  icon,
  children,
  onClick,
  danger,
  checked,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  checked?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`state md3-menu-item${danger ? " is-danger" : ""}`}
    >
      {icon ? <span className="md3-menu-item-icon">{icon}</span> : null}
      <span className="md3-menu-item-label">{children}</span>
      {checked ? (
        <span className="md3-menu-item-check">
          <Check size={13} weight="bold" />
        </span>
      ) : null}
    </button>
  );
}

export function AnimatedNumber({
  value,
  format,
}: {
  value: number;
  format?: (value: number) => string;
}) {
  const motionValue = useMotionValue(0);
  const text = useTransform(motionValue, (latest) =>
    format ? format(latest) : Math.round(latest).toLocaleString("zh-CN"),
  );

  useEffect(() => {
    const controls = animate(motionValue, value, { duration: 0.9, ease: EASE });
    return () => controls.stop();
  }, [motionValue, value]);

  return <motion.span className="num tc">{text}</motion.span>;
}

export function PageHead({
  eyebrow,
  title,
  desc,
  actions,
}: {
  eyebrow?: string;
  title: string;
  desc?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-head rise">
      <div className="page-head-copy">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h2 className="page-title">{title}</h2>
        {desc ? <p className="page-desc">{desc}</p> : null}
      </div>
      {actions ? <div className="page-head-actions">{actions}</div> : null}
    </header>
  );
}

export function Banner({
  kind = "info",
  title,
  children,
}: {
  kind?: "info" | "warn" | "danger";
  title: string;
  children?: ReactNode;
}) {
  const Icon = kind === "info" ? Info : WarningCircle;
  return (
    <motion.div
      className={`banner ${kind}`}
      role="status"
      initial={{ opacity: 0, y: -10, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      <Icon className="banner-icon" size={17} />
      <div>
        <strong>{title}</strong>
        {children ? <div className="banner-body">{children}</div> : null}
      </div>
    </motion.div>
  );
}

export function Pill({ status, children }: { status?: string; children: ReactNode }) {
  const tone =
    status === "ok" || status === "completed" || status === "enabled"
      ? "ok"
      : status === "failed" || status === "danger"
        ? "danger"
        : status === "unconfigured" || status === "paused" || status === "blocked"
          ? "warn"
          : status === "running" || status === "waiting"
            ? "info"
            : status === "accent"
              ? "accent"
              : "";
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <motion.div
      className="empty"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.48, ease: EASE }}
    >
      <div className="empty-mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
      {action ? <div className="empty-action">{action}</div> : null}
    </motion.div>
  );
}

export function Segmented<T extends string>({
  id,
  value,
  onChange,
  options,
  ariaLabel,
}: {
  id: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode }[];
  ariaLabel?: string;
}) {
  return (
    <div className="seg" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`state${active ? " on" : ""}`}
            onClick={() => onChange(option.value)}
          >
            {active ? (
              <motion.span
                className="seg-pill"
                layoutId={`seg-${id}`}
                transition={spring}
              />
            ) : null}
            <span className="seg-label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
