import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CaretDown, Check } from "@phosphor-icons/react";
import { Portal } from "./ui";

export type CinemaSelectOption = {
  value: string;
  label: string;
};

type CinemaSelectProps = {
  value: string;
  options: CinemaSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  title?: string;
  compact?: boolean;
  variant?: "pill" | "field";
  className?: string;
  disabled?: boolean;
};

type MenuPosition = {
  left: number;
  minWidth: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  openUp: boolean;
};

export default function CinemaSelect({
  value,
  options,
  onChange,
  ariaLabel,
  title,
  compact = false,
  variant = "pill",
  className = "",
  disabled = false,
}: CinemaSelectProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? options[0] ?? null,
    [options, value],
  );

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const margin = 8;
    const minW = variant === "field" ? rect.width : Math.max(rect.width, compact ? 104 : 148);
    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(300, openUp ? spaceAbove : spaceBelow));
    const clampedLeft = Math.max(margin, Math.min(rect.left, vw - minW - margin));

    setPos({
      left: clampedLeft,
      minWidth: minW,
      maxHeight,
      top: openUp ? undefined : rect.bottom + gap,
      bottom: openUp ? vh - rect.top + gap : undefined,
      openUp,
    });
  }, [compact, variant]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, options.length]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e: MouseEvent) {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (options.length === 0) return;
        e.preventDefault();
        const idx = Math.max(
          0,
          options.findIndex((o) => o.value === value),
        );
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const next = options[(idx + delta + options.length) % options.length];
        if (next) onChange(next.value);
      } else if (e.key === "Enter" && document.activeElement === triggerRef.current) {
        e.preventDefault();
        setOpen(false);
      }
    }

    function handleReposition() {
      updatePosition();
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [onChange, open, options, updatePosition, value]);

  const triggerClasses = [
    "cinema-cselect-trigger",
    variant === "field" ? "is-field" : "is-pill",
    compact ? "is-compact" : "",
    open ? "is-open" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClasses}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
      >
        <span className="cinema-cselect-label">{selected?.label ?? ""}</span>
        <CaretDown size={11} weight="bold" className="cinema-cselect-caret" aria-hidden="true" />
      </button>

      {open && pos ? (
        <Portal>
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            className={`cinema-cselect-menu${pos.openUp ? " is-up" : ""}`}
            style={{
              left: pos.left,
              top: pos.top,
              bottom: pos.bottom,
              minWidth: pos.minWidth,
              maxHeight: pos.maxHeight,
            }}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`cinema-cselect-option${isSelected ? " is-selected" : ""}`}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  <span className="cinema-cselect-opt-label">{opt.label}</span>
                  {isSelected ? <Check size={13} weight="bold" className="cinema-cselect-check" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        </Portal>
      ) : null}
    </>
  );
}
