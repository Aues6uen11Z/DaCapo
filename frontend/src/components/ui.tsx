import {
  cloneElement, forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type FocusEvent as ReactFocusEvent, type ReactElement, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, type HTMLMotionProps } from "framer-motion";
import { Check, ChevronsUpDown, Minus, Plus } from "lucide-react";
import { cn } from "@/utils/cn";

export const spring = { type: "spring", stiffness: 520, damping: 38, mass: 0.8 } as const;
export const softSpring = { type: "spring", stiffness: 300, damping: 30 } as const;

/* ───────── Button ───────── */
type BtnProps = Omit<HTMLMotionProps<"button">, "children"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "tinted";
  size?: "sm" | "md";
  icon?: ReactNode;
  loading?: boolean;
  children?: ReactNode;
};
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "secondary", size = "md", icon, loading, className, children, disabled, ...rest }, ref,
) {
  const styles = {
    primary: "btn-sheen bg-primary text-primary-fg shadow-[0_1px_0_rgba(255,255,255,.16)_inset,0_1px_2px_rgba(24,24,27,.2),0_6px_16px_-8px_color-mix(in_srgb,var(--accent)_70%,transparent)] hover:bg-primary-hover hover:shadow-[0_1px_0_rgba(255,255,255,.2)_inset,0_1px_2px_rgba(24,24,27,.2),0_8px_22px_-8px_color-mix(in_srgb,var(--accent)_85%,transparent)]",
    secondary: "bg-surface-solid text-fg border border-line-strong shadow-[0_1px_0_rgba(255,255,255,.8)_inset,0_1px_2px_rgba(24,24,27,.05)] hover:border-accent/45 hover:bg-accent-soft",
    ghost: "text-fg-2 hover:text-fg hover:bg-bg-2",
    danger: "bg-err/10 text-err hover:bg-err/15",
    tinted: "bg-bg-2 text-fg hover:bg-line",
  }[variant];
  return (
    <motion.button
      ref={ref}
      type="button"
      whileTap={disabled || loading ? undefined : { scale: 0.965 }}
      transition={spring}
      disabled={disabled || loading}
      className={cn(
        "focus-ring relative inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] font-medium transition-[color,background-color,border-color,box-shadow] duration-200 disabled:opacity-45",
        size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-8 px-3.5 text-[13px]",
        styles, className,
      )}
      {...rest}
    >
      {loading ? <Spinner className="h-3.5 w-3.5" /> : icon}
      {children}
    </motion.button>
  );
});

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("animate-spin", className)} fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/* ───────── IconButton ───────── */
export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { tip?: string; size?: "sm" | "md" | "lg"; active?: boolean; tipSide?: Side }
>(function IconButton({ tip, size = "md", active, className, children, tipSide, ...rest }, ref) {
  const btn = (
    <motion.button
      ref={ref}
      type="button"
      aria-label={tip}
      whileTap={rest.disabled ? undefined : { scale: 0.9 }}
      transition={spring}
      className={cn(
        "focus-ring inline-flex shrink-0 items-center justify-center rounded-[8px] text-fg-2 transition-colors duration-150 hover:bg-accent-soft hover:text-accent-strong disabled:pointer-events-none disabled:opacity-35",
        size === "sm" && "h-6 w-6", size === "md" && "h-7 w-7", size === "lg" && "h-9 w-9 rounded-[10px]",
        active && "bg-accent-soft text-accent-strong",
        className,
      )}
      {...(rest as HTMLMotionProps<"button">)}
    >
      {children}
    </motion.button>
  );
  return tip ? <Tooltip label={tip} side={tipSide}>{btn}</Tooltip> : btn;
});

/* ───────── Switch ───────── */
export function Switch({ checked, onChange, disabled, size = "md", label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; size?: "sm" | "md"; label?: string }) {
  const w = size === "sm" ? 32 : 38;
  const h = size === "sm" ? 19 : 22;
  const [pressed, setPressed] = useState(false);
  const knob = h - 4;
  const stretch = pressed ? Math.round(knob * 0.28) : 0;
  return (
    <button
      role="switch"
      type="button"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onBlur={() => setPressed(false)}
      onClick={() => onChange(!checked)}
      className="switch-track focus-ring relative shrink-0 rounded-full bg-line-strong disabled:opacity-40"
      style={{ width: w, height: h }}
    >
      <motion.span
        className={cn("absolute top-[2px] rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,.18),0_0_0_.5px_rgba(0,0,0,.04)]", checked && "dark:bg-accent-fg")}
        style={{ height: knob, left: 2 }}
        initial={false}
        animate={{ x: checked ? w - h - stretch : 0, width: knob + stretch }}
        transition={spring}
      />
    </button>
  );
}

/* ───────── Segmented control ───────── */
export function Segmented<T extends string>({
  value, onChange, options, className, size = "md", label,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string; size?: "sm" | "md"; label?: string }) {
  const id = useId();
  return (
    <div role={label ? "group" : undefined} aria-label={label} className={cn("relative inline-flex rounded-[8px] bg-bg-2 p-[2px]", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "seg-item focus-ring relative z-0 flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[6.5px] px-2.5 font-medium",
            size === "sm" ? "h-6 text-[11.5px]" : "h-7 text-[12.5px]",
            value === o.value ? "text-accent-strong" : "text-fg-2 hover:text-accent-strong",
          )}
        >
          {value === o.value && (
            <motion.span
              aria-hidden="true"
              layoutId={`seg-${id}`}
              className="seg-key absolute inset-0 -z-10 rounded-[6.5px]"
              transition={spring}
            />
          )}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ───────── TextField ───────── */
export function TextField({
  value, onChange, onCommit, placeholder, disabled, invalid, prefix, suffix, type = "text", mono, className, autoFocus, id, label,
}: {
  value: string; onChange: (v: string) => void; onCommit?: (v: string) => void; placeholder?: string; disabled?: boolean;
  invalid?: boolean; prefix?: ReactNode; suffix?: ReactNode; type?: string; mono?: boolean; className?: string; autoFocus?: boolean; id?: string; label?: string;
}) {
  return (
    <div
      className={cn(
        "field flex h-8 min-w-0 items-center gap-1.5 rounded-[8px] border bg-surface-solid px-2.5 shadow-[0_1px_2px_rgba(24,24,27,.03)_inset] transition-[box-shadow,border-color] dark:bg-white/[0.04]",
        invalid ? "border-err/60" : "border-line-strong",
        disabled && "opacity-55",
        className,
      )}
    >
      {prefix && <span className="flex shrink-0 text-fg-3">{prefix}</span>}
      <input
        id={id}
        aria-label={label}
        aria-invalid={invalid || undefined}
        type={type}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        autoFocus={autoFocus}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => onCommit?.(value)}
        onKeyDown={(e) => { if (onCommit && e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
        className={cn("h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-3", mono && "font-mono text-[12.5px]")}
      />
      {suffix && <span className="flex shrink-0 items-center">{suffix}</span>}
    </div>
  );
}

/* ───────── Stepper ───────── */
export function Stepper({ value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, disabled, format, labels }: { value: number; onChange: (v: number) => void; min?: number; max?: number; disabled?: boolean; format?: (v: number) => ReactNode; labels: { group: string; decrease: string; increase: string } }) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div role="group" aria-label={labels.group} className={cn("inline-flex h-8 items-center rounded-[8px] border border-line-strong bg-surface-solid shadow-[0_1px_2px_rgba(24,24,27,.03)] dark:bg-white/[0.04]", disabled && "opacity-50")}>
      <button type="button" aria-label={labels.decrease} disabled={disabled || value <= min} onClick={() => onChange(clamp(value - 1))} className="focus-ring flex h-full w-8 items-center justify-center rounded-l-[7px] text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-30">
        <Minus size={13} />
      </button>
      <div className="relative h-full min-w-[42px] overflow-hidden border-x border-line text-center">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span aria-hidden key={value} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} transition={spring} className={cn("tabular flex h-full items-center justify-center px-2 text-[13px] font-medium", draft !== null && "invisible")}>
            {format ? format(value) : value}
          </motion.span>
        </AnimatePresence>
        <input type="number" min={min} max={max} step={1} aria-label={labels.group} disabled={disabled}
          value={draft ?? value} onFocus={() => setDraft(String(value))} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={(e) => {
            const n = e.currentTarget.valueAsNumber;
            setDraft(null);
            if (Number.isSafeInteger(n) && n >= min && n <= max && n !== value) onChange(n);
          }}
          className={cn("focus-ring tabular absolute inset-0 w-full appearance-none bg-surface-solid text-center text-[13px] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none", draft === null && "opacity-0")}
        />
      </div>
      <button type="button" aria-label={labels.increase} disabled={disabled || value >= max} onClick={() => onChange(clamp(value + 1))} className="focus-ring flex h-full w-8 items-center justify-center rounded-r-[7px] text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-30">
        <Plus size={13} />
      </button>
    </div>
  );
}

/* ───────── Anchored overlay positioning ───────── */
type Side = "top" | "bottom" | "right" | "left";
function useAnchorRect(open: boolean, ref: React.RefObject<HTMLElement | null>) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const update = () => ref.current && setRect(ref.current.getBoundingClientRect());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [open, ref]);
  return rect;
}

/* ───────── Tooltip ───────── */
export function Tooltip({ label, side = "top", children, delay = 420 }: { label: ReactNode; side?: Side; children: ReactElement; delay?: number }) {
  const ref = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const rect = useAnchorRect(open, ref);
  const show = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), delay); };
  const hide = () => { clearTimeout(timer.current); setOpen(false); };
  useEffect(() => () => clearTimeout(timer.current), []);

  const pos = rect && ({
    top: { left: rect.left + rect.width / 2, top: rect.top - 8, x: "-50%", y: "-100%" },
    bottom: { left: rect.left + rect.width / 2, top: rect.bottom + 8, x: "-50%", y: "0%" },
    right: { left: rect.right + 10, top: rect.top + rect.height / 2, x: "0%", y: "-50%" },
    left: { left: rect.left - 10, top: rect.top + rect.height / 2, x: "-100%", y: "-50%" },
  }[side]);

  // Merge the child's own ref and chain its handlers instead of replacing them.
  const props = (children.props ?? {}) as Record<string, unknown>;
  const childRef = (props.ref ?? (children as unknown as { ref?: unknown }).ref) as
    | ((el: HTMLElement | null) => void) | { current: HTMLElement | null } | null | undefined;
  const chain = (name: string, fn: () => void) => (e: unknown) => {
    (props[name] as ((e: unknown) => void) | undefined)?.(e);
    fn();
  };
  const onFocus = (e: ReactFocusEvent<HTMLElement>) => {
    (props.onFocus as ((e: ReactFocusEvent<HTMLElement>) => void) | undefined)?.(e);
    if (e.currentTarget.matches(":focus-visible")) show();
  };
  const child = cloneElement(children as ReactElement<Record<string, unknown>>, {
    // The custom tooltip replaces the browser's native title popup.
    title: undefined,
    ref: (el: HTMLElement | null) => {
      ref.current = el;
      if (typeof childRef === "function") childRef(el);
      else if (childRef && typeof childRef === "object") childRef.current = el;
    },
    onMouseEnter: chain("onMouseEnter", show), onMouseLeave: chain("onMouseLeave", hide),
    onMouseDown: chain("onMouseDown", hide), onFocus, onBlur: chain("onBlur", hide),
  });
  return (
    <>
      {child}
      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              role="tooltip"
              className="pointer-events-none fixed z-[200]"
              style={{ left: pos.left, top: pos.top, translateX: pos.x, translateY: pos.y }}
              initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.1 } }}
              transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="max-w-[260px] whitespace-pre-line rounded-[7px] bg-[#17151d]/94 px-2 py-1 text-[11.5px] leading-snug text-white shadow-lg backdrop-blur-md dark:bg-[#f4f2f8]/94 dark:text-[#17151d]">
                {label}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

/* ───────── Popover (generic anchored panel) ───────── */
export function Popover({
  open, onClose, anchor, children, align = "start", width,
}: { open: boolean; onClose: () => void; anchor: React.RefObject<HTMLElement | null>; children: ReactNode; align?: "start" | "end" | "stretch"; width?: number }) {
  const rect = useAnchorRect(open, anchor);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panel.current?.contains(e.target as Node) || anchor.current?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); anchor.current?.focus({ preventScroll: true }); }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey, true); };
  }, [open, onClose, anchor]);

  let style: React.CSSProperties = {};
  if (rect) {
    const w = align === "stretch" ? Math.max(rect.width, width ?? 0) : width ?? 220;
    const below = window.innerHeight - rect.bottom > 220 || rect.top < 240;
    const left = align === "end" ? rect.right - w : rect.left;
    style = {
      left: Math.max(8, Math.min(left, window.innerWidth - w - 8)), width: w,
      ...(below ? { top: rect.bottom + 5 } : { bottom: window.innerHeight - rect.top + 5 }),
      transformOrigin: below ? "top center" : "bottom center",
    };
  }
  return createPortal(
    <AnimatePresence>
      {open && rect && (
        <motion.div
          ref={panel}
          className="fixed z-[160] overflow-hidden rounded-[10px] bg-elevated p-1 shadow-pop"
          style={style}
          initial={{ opacity: 0, scale: 0.96, y: -3 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ───────── Select (macOS-style menu, keyboard accessible) ───────── */
export interface Opt { value: unknown; label: string; disabled?: boolean }
export function Select({
  value, options, onChange, disabled, placeholder, className, id, label, invalid,
}: { value: unknown; options: Opt[]; onChange: (v: unknown) => void; disabled?: boolean; placeholder?: string; className?: string; id?: string; label?: string; invalid?: boolean }) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const btnRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const selected = options.findIndex((item) => Object.is(item.value, value));
  const current = selected >= 0 ? options[selected] : undefined;

  const openMenu = () => {
    if (disabled) return;
    setCursor(selected >= 0 ? selected : options.findIndex((o) => !o.disabled));
    setOpen(true);
  };
  const step = (dir: 1 | -1) => {
    if (!options.length) return;
    let i = cursor < 0 ? 0 : cursor;
    for (let k = 0; k < options.length; k++) {
      i = (i + dir + options.length) % options.length;
      if (!options[i].disabled) { setCursor(i); return; }
    }
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault(); openMenu(); return;
    }
    if (!open) return;
    if (e.key === "ArrowDown") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); step(-1); }
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const item = options[cursor];
      if (item && !item.disabled) { onChange(item.value); setOpen(false); }
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={cn(
          "focus-ring flex h-8 min-w-0 items-center gap-1.5 rounded-[8px] border bg-surface-solid pl-2.5 pr-2 text-left text-[13px] shadow-[0_1px_2px_rgba(24,24,27,.04)] transition-colors hover:bg-surface-2 disabled:opacity-55 dark:bg-white/[0.04]",
          invalid ? "border-err/60" : open ? "border-accent/60" : "border-line-strong",
          className,
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !current && "text-fg-3")}>
          {current ? current.label : placeholder ?? (String(value ?? "") || "—")}
        </span>
        <ChevronsUpDown size={13} className={cn("shrink-0 transition-colors", open ? "text-accent-strong" : "text-fg-3")} />
      </button>
      <Popover open={open} onClose={close} anchor={btnRef} align="stretch" width={160}>
        <div role="listbox" aria-label={label} className="scroll-quiet max-h-60 overflow-y-auto py-0.5">
          {options.map((o, i) => {
            const sel = i === selected;
            const hi = i === cursor;
            return (
              <div
                key={`${i}-${String(o.value)}`}
                role="option"
                aria-selected={sel}
                aria-disabled={o.disabled}
                onMouseEnter={() => !o.disabled && setCursor(i)}
                onClick={() => { if (!o.disabled) { onChange(o.value); setOpen(false); btnRef.current?.focus({ preventScroll: true }); } }}
                className={cn(
                  "flex h-7 items-center gap-2 rounded-[6px] px-2 text-[13px] text-fg transition-colors",
                  o.disabled ? "opacity-40" : "cursor-pointer",
                  hi && !o.disabled && "bg-accent-soft",
                )}
              >
                <Check size={13} strokeWidth={2.2} className={cn("shrink-0 text-accent", sel ? "opacity-100" : "opacity-0")} />
                <span className={cn("min-w-0 flex-1 truncate", sel && "font-medium")}>{o.label}</span>
              </div>
            );
          })}
          {options.length === 0 && <div className="px-2.5 py-1.5 text-[12.5px] text-fg-3">—</div>}
        </div>
      </Popover>
    </>
  );
}

/* ───────── Card shell ───────── */
export function Card({ className, children, ...rest }: HTMLMotionProps<"div">) {
  return (
    <motion.div className={cn("surface-panel rounded-[10px]", className)} {...rest}>
      {children}
    </motion.div>
  );
}
