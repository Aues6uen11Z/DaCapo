import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, type HTMLMotionProps, type Transition } from "framer-motion";
import { Check, ChevronsUpDown } from "lucide-react";
import logoUrl from "../assets/logo.png";
import { cn } from "../utils/cn";

/* ---------------- motion presets (Apple-like springs) ---------------- */
export const spring: Transition = { type: "spring", stiffness: 440, damping: 38, mass: 0.7 };
export const springSoft: Transition = { type: "spring", stiffness: 280, damping: 31, mass: 0.85 };
export const springBouncy: Transition = { type: "spring", stiffness: 400, damping: 29, mass: 0.8 };
export const ease = [0.22, 1, 0.36, 1] as const;

/* ---------------- Logo (original project icon) ---------------- */
export function Logo({ size = 20, className }: { size?: number; className?: string }) {
  return <img src={logoUrl} width={size} height={size} alt="DaCapo" draggable={false} className={cn("select-none", className)} />;
}

/* ---------------- Four-point prism motif ---------------- */
export function Star({ size = 10, className, twinkle, solid }: { size?: number; className?: string; twinkle?: boolean; solid?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn("shrink-0", twinkle && "animate-twinkle", className)} aria-hidden>
      <defs>
        <linearGradient id={`st-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--star-a)" />
          <stop offset="0.5" stopColor="var(--star-b)" />
          <stop offset="1" stopColor="var(--star-c)" />
        </linearGradient>
      </defs>
      <path d="M12 0C12.9 7.6 16.4 11.1 24 12C16.4 12.9 12.9 16.4 12 24C11.1 16.4 7.6 12.9 0 12C7.6 11.1 11.1 7.6 12 0Z" fill={solid ? "currentColor" : `url(#st-${id})`} />
    </svg>
  );
}

/* ---------------- Monogram (instance avatar) ---------------- */
export function Monogram({ name, active, size = 30 }: { name: string; active?: boolean; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center rounded-[9px]" style={{ width: size, height: size }}>
      <span className={cn("absolute inset-0 rounded-[9px] bg-star transition-opacity duration-300", active ? "opacity-75" : "opacity-0")} />
      <span className={cn("absolute rounded-[8px] transition-colors duration-200", active ? "inset-px bg-surface" : "inset-0 bg-surface-2 ring-1 ring-line")} />
      <span className={cn("relative font-sans font-semibold leading-none tracking-tight transition-colors", active ? "text-fg" : "text-fg-2")} style={{ fontSize: size * 0.42 }}>
        {name.slice(0, 1).toUpperCase()}
      </span>
    </span>
  );
}

/* ---------------- Button ---------------- */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";
interface ButtonProps extends Omit<HTMLMotionProps<"button">, "children"> {
  variant?: Variant;
  size?: "sm" | "md" | "lg" | "icon" | "icon-sm";
  loading?: boolean;
  children?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", loading, children, disabled, ...rest }, ref) => {
    const variants: Record<Variant, string> = {
      primary: "bg-ink text-ink-fg hover:bg-ink-hover shadow-[0_1px_2px_rgba(20,20,28,0.16),inset_0_1px_0_rgba(255,255,255,0.09)]",
      secondary: "bg-surface text-fg shadow-sm hover:bg-surface-2",
      ghost: "text-fg-2 hover:text-fg hover:bg-surface-3/70",
      danger: "bg-danger text-white hover:brightness-105",
      soft: "bg-accent-soft text-accent hover:bg-accent/15",
    };
    const sizes = {
      sm: "h-7 px-2.5 text-[12px] rounded-[7px] gap-1.5",
      md: "h-8 px-3.5 text-[13px] rounded-lg gap-1.5",
      lg: "h-10 px-5 text-[13.5px] rounded-[11px] gap-2",
      icon: "h-8 w-8 rounded-lg",
      "icon-sm": "h-7 w-7 rounded-[7px]",
    };
    return (
      <motion.button
        ref={ref}
        whileTap={disabled || loading ? undefined : { scale: 0.98 }}
        transition={spring}
        disabled={disabled || loading}
        className={cn(
          "no-drag relative inline-flex items-center justify-center whitespace-nowrap font-medium outline-none transition-[background-color,color,box-shadow,filter] duration-200 focus-visible:ring-[3px] focus-visible:ring-[var(--accent-ring)] disabled:opacity-40 disabled:pointer-events-none select-none",
          variants[variant],
          sizes[size],
          className,
        )}
        {...rest}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {loading ? (
            <motion.span key="l" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} className="flex items-center">
              <Spinner />
            </motion.span>
          ) : (
            <motion.span key="c" initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} className="flex items-center gap-[inherit]">
              {children}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    );
  },
);
Button.displayName = "Button";

export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={cn("animate-spin", className)} fill="none">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/* ---------------- Switch ---------------- */
export function Switch({ checked, onChange, disabled, size = "md" }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; size?: "sm" | "md" }) {
  const d = size === "sm" ? { w: 30, h: 18, k: 14 } : { w: 38, h: 22, k: 18 };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{ width: d.w, height: d.h, padding: 2 }}
      className={cn(
        "no-drag relative inline-flex shrink-0 items-center overflow-hidden rounded-full bg-surface-3 outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--accent-ring)] disabled:opacity-40",
        checked ? "justify-end" : "justify-start",
      )}
    >
      <span className={cn("absolute inset-0 bg-accent transition-opacity duration-200", checked ? "opacity-100" : "opacity-0")} />
      <motion.span
        layout
        transition={springBouncy}
        style={{ width: d.k, height: d.k }}
        className="relative block rounded-full bg-white shadow-[0_2px_4px_rgba(40,20,60,0.2),0_0_0_0.5px_rgba(0,0,0,0.04)]"
      />
    </button>
  );
}

/* ---------------- Segmented control ---------------- */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("no-drag relative inline-flex rounded-[9px] bg-surface-3/70 p-[2px]", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={cn(
              "relative z-0 flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] font-medium outline-none transition-colors duration-200",
              size === "sm" ? "h-6 px-2.5 text-[11.5px]" : "h-7 px-3.5 text-[12.5px]",
              active ? "text-fg" : "text-fg-3 hover:text-fg-2",
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                transition={spring}
                className="absolute inset-0 -z-10 rounded-[7px] bg-surface shadow-[0_1px_3px_rgba(40,20,60,0.1),0_0_0_0.5px_rgba(40,20,60,0.05)] dark:bg-surface-3 dark:shadow-[0_1px_3px_rgba(0,0,0,0.4)]"
              />
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- Input ---------------- */
interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  suffix?: ReactNode;
  label?: string;
  wrapClassName?: string;
}
export const Input = forwardRef<HTMLInputElement, InputProps>(({ className, invalid, suffix, label, wrapClassName, ...rest }, ref) => {
  const el = (
    <div className={cn("relative w-full", wrapClassName)}>
      <input ref={ref} spellCheck={false} className={cn("field", invalid && "invalid", suffix ? "pr-9" : "", className)} {...rest} />
      {suffix && <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center">{suffix}</div>}
    </div>
  );
  if (!label) return el;
  return (
    <label className="flex w-full flex-col gap-1.5">
      <span className="text-[12px] font-medium text-fg-2">{label}</span>
      {el}
    </label>
  );
});
Input.displayName = "Input";

/* ---------------- Select ---------------- */
export interface SelectOption<T = string> {
  value: T;
  label: string;
  trailing?: ReactNode;
}
export function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  placeholder,
  className,
  label,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0, up: false });
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const need = Math.min(options.length * 30 + 10, 260);
    const up = window.innerHeight - r.bottom < need + 12 && r.top > need;
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: r.left, width: r.width, up });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (btnRef.current?.contains(e.target as Node) || popRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setOpen(false));
    const onScroll = (e: Event) => {
      if (popRef.current && e.target instanceof Node && popRef.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const trigger = (
    <button
      ref={btnRef}
      type="button"
      disabled={disabled}
      onClick={() => setOpen((o) => !o)}
      className={cn("field flex items-center justify-between gap-2 text-left", open && "!bg-surface !border-[color-mix(in_srgb,var(--accent)_55%,transparent)] shadow-[0_0_0_3.5px_var(--accent-ring)]", className)}
    >
      <span className={cn("truncate", !current && "text-fg-3")}>{current?.label ?? placeholder ?? "—"}</span>
      <ChevronsUpDown size={13} className="shrink-0 text-fg-3" />
    </button>
  );

  return (
    <>
      {label ? (
        <label className="flex w-full flex-col gap-1.5">
          <span className="text-[12px] font-medium text-fg-2">{label}</span>
          {trigger}
        </label>
      ) : (
        trigger
      )}
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popRef}
              initial={{ opacity: 0, scale: 0.95, y: pos.up ? 6 : -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
              transition={spring}
              style={{
                position: "fixed",
                top: pos.up ? undefined : pos.top,
                bottom: pos.up ? window.innerHeight - pos.top : undefined,
                left: pos.left,
                minWidth: pos.width,
                zIndex: 1000,
                transformOrigin: pos.up ? "bottom center" : "top center",
              }}
              className="scroll-area max-h-[260px] overflow-auto rounded-[11px] bg-surface/92 p-1 shadow-lg backdrop-blur-xl dark:bg-surface-2/92"
            >
              {options.map((o, i) => {
                const sel = o.value === value;
                return (
                  <motion.div
                    key={o.value}
                    initial={{ opacity: 0, y: -2 }}
                    animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i * 0.015, 0.12) } }}
                    role="option"
                    aria-selected={sel}
                    onClick={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                    className={cn("group flex h-[28px] items-center gap-2 rounded-[7px] pl-1.5 pr-2 text-[13px] transition-colors hover:bg-surface-3", sel ? "text-fg font-medium" : "text-fg-2 hover:text-fg")}
                  >
                    <span className="flex w-4 justify-center">{sel && <Check size={13} strokeWidth={2.5} className="text-accent" />}</span>
                    <span className="flex-1 truncate">{o.label}</span>
                    {o.trailing}
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

/* ---------------- Tooltip ---------------- */
export function Tooltip({ label, children, side = "top", className }: { label: ReactNode; children: ReactNode; side?: "top" | "right" | "bottom" | "left"; className?: string }) {
  const pos = {
    top: "bottom-full left-1/2 -translate-x-1/2 mb-1.5",
    bottom: "top-full left-1/2 -translate-x-1/2 mt-1.5",
    right: "left-full top-1/2 -translate-y-1/2 ml-2",
    left: "right-full top-1/2 -translate-y-1/2 mr-2",
  }[side];
  return (
    <span className={cn("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-[60] whitespace-nowrap rounded-md bg-ink px-2 py-[3px] text-[11px] font-medium text-ink-fg opacity-0 shadow-md transition-opacity duration-150 group-hover/tip:opacity-100 group-hover/tip:delay-500",
          pos,
        )}
      >
        {label}
      </span>
    </span>
  );
}

/* ---------------- Sheet ---------------- */
export function Sheet({ open, onClose, children, width = 760, height, className }: { open: boolean; onClose: () => void; children: ReactNode; width?: number; height?: number; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-6">
          <motion.div
            className="absolute inset-0 bg-[#1a1224]/15 backdrop-blur-[3px] dark:bg-black/45"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease }}
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8, transition: { duration: 0.18, ease } }}
            transition={springSoft}
            style={{ width, height, maxWidth: "100%", maxHeight: "100%" }}
            className={cn("relative overflow-hidden rounded-2xl bg-surface shadow-lg", className)}
          >
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ---------------- Clock dial (small) ---------------- */
export function ClockDial({ size = 16, active = true, className }: { size?: number; active?: boolean; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className}>
      <circle cx="12" cy="12" r="10.25" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
      {[0, 90, 180, 270].map((a) => (
        <line key={a} x1="12" y1="3.6" x2="12" y2="5.2" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" transform={`rotate(${a} 12 12)`} />
      ))}
      <g className={active ? "animate-sweep" : ""} style={{ transformOrigin: "12px 12px" }}>
        <line x1="12" y1="12" x2="12" y2="5.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </g>
      <g className={active ? "animate-sweep-slow" : ""} style={{ transformOrigin: "12px 12px" }}>
        <line x1="12" y1="12" x2="16" y2="12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </g>
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

/* ---------------- Orbital progress dial ---------------- */
const STAR24 = "M12 0C12.9 7.6 16.4 11.1 24 12C16.4 12.9 12.9 16.4 12 24C11.1 16.4 7.6 12.9 0 12C7.6 11.1 11.1 7.6 12 0Z";
const starAt = (x: number, y: number, size: number, fill: string) => (
  <path d={STAR24} transform={`translate(${x} ${y}) scale(${size / 24}) translate(-12 -12)`} fill={fill} />
);

export function DialRing({ size = 88, progress = 0, active = false, done = false }: { size?: number; progress?: number; active?: boolean; done?: boolean }) {
  const id = useId().replace(/:/g, "");
  const r = 33;
  const c = 2 * Math.PI * r;
  const deg = Math.min(1, progress) * 360;
  const lit = active || done;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className="shrink-0" aria-hidden>
      <defs>
        <linearGradient id={`dr-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--star-a)" />
          <stop offset="0.38" stopColor="var(--star-b)" />
          <stop offset="0.72" stopColor="var(--star-c)" />
          <stop offset="1" stopColor="var(--star-d)" />
        </linearGradient>
      </defs>
      <path d="M50 2 L47.8 5.4 L52.2 5.4 Z" fill="var(--fg-3)" opacity="0.55" />
      {Array.from({ length: 24 }).map((_, i) => {
        const major = i % 2 === 0;
        return (
          <line
            key={i}
            x1="50"
            y1={major ? 8 : 9.5}
            x2="50"
            y2={major ? 12 : 11.5}
            stroke="var(--fg)"
            strokeOpacity={major ? 0.28 : 0.13}
            strokeWidth={major ? 0.9 : 0.7}
            strokeLinecap="round"
            transform={`rotate(${i * 15} 50 50)`}
          />
        );
      })}
      <circle cx="50" cy="50" r="41" stroke="var(--line)" strokeWidth="0.8" strokeDasharray="1 5" />
      <circle cx="50" cy="50" r="41" stroke={`url(#dr-${id})`} strokeWidth="1.2" strokeLinecap="round" strokeDasharray="22 236" strokeOpacity={lit ? 0.75 : 0.38} transform="rotate(-108 50 50)" />
      {active && (
        <g className="animate-orbit" style={{ transformOrigin: "50px 50px" }}>
          <circle cx="50" cy="9" r="1.8" fill={`url(#dr-${id})`} />
        </g>
      )}
      <circle cx="50" cy="50" r={r} stroke="var(--line-strong)" strokeWidth="1.2" />
      <motion.circle
        cx="50"
        cy="50"
        r={r}
        stroke={`url(#dr-${id})`}
        strokeWidth="2.2"
        strokeLinecap="round"
        transform="rotate(-90 50 50)"
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - Math.max(progress, active ? 0.025 : 0)) }}
        transition={springSoft}
      />
      <motion.g initial={false} animate={{ rotate: done ? 360 : deg }} transition={springSoft} style={{ transformOrigin: "50px 50px" }}>
        <line x1="50" y1="50" x2="50" y2="20" stroke={`url(#dr-${id})`} strokeWidth="0.8" strokeLinecap="round" opacity={lit ? 0.65 : 0.2} />
        <circle cx="50" cy="17" r="2.2" fill={lit ? `url(#dr-${id})` : "var(--fg-3)"} />
      </motion.g>
      <circle cx="50" cy="50" r="17" fill="var(--surface-2)" stroke="var(--line)" strokeWidth="0.8" />
      {starAt(50, 50, lit ? 15 : 13, `url(#dr-${id})`)}
    </svg>
  );
}

/* ---------------- Da Capo repeat sign ---------------- */
export function DCMark({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden>
      <rect x="2" y="2.5" width="2" height="11" rx="0.6" fill="currentColor" />
      <rect x="5.6" y="2.5" width="0.9" height="11" rx="0.45" fill="currentColor" />
      <circle cx="9.4" cy="6" r="1.15" fill="currentColor" />
      <circle cx="9.4" cy="10" r="1.15" fill="currentColor" />
    </svg>
  );
}

/* ---------------- Section heading ---------------- */
export function Heading({ title, meta, action, className }: { title: ReactNode; meta?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-2 flex h-7 items-center gap-2 px-1", className)}>
      <h3 className="text-[12.5px] font-semibold tracking-[0.01em] text-fg">{title}</h3>
      {meta}
      <span className="flex-1" />
      {action}
    </div>
  );
}

/* ---------------- Grouped inset list ---------------- */
export function Section({ title, description, action, children, className }: { title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {(title || action) && (
        <div className="mb-2.5 flex items-end justify-between gap-3 px-1">
          <div className="min-w-0">
            {title && <h3 className="text-[13px] font-semibold tracking-[0.01em] text-fg">{title}</h3>}
            {description && <p className="mt-1 text-[12px] leading-relaxed text-fg-3">{description}</p>}
          </div>
          {action}
        </div>
      )}
      <div className="overflow-hidden rounded-[14px] bg-surface shadow-sm">{children}</div>
    </section>
  );
}

/* ---------------- Status dot ---------------- */
export function StatusDot({ state, className }: { state: "idle" | "running" | "updating" | "failed" | "done"; className?: string }) {
  if (state === "running" || state === "done") {
    return <Star size={9} twinkle={state === "running"} className={className} />;
  }
  const color = { idle: "bg-fg-3/50", updating: "bg-fine", failed: "bg-danger" }[state];
  return (
    <span className={cn("relative inline-flex h-[6px] w-[6px] shrink-0", className)}>
      {state === "updating" && <span className={cn("absolute inset-0 rounded-full animate-pulse-soft", color)} />}
      <span className={cn("relative inline-flex h-[6px] w-[6px] rounded-full", color)} />
    </span>
  );
}

/* ---------------- Empty ---------------- */
export function Empty({ text }: { text: string }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center justify-center gap-2 py-6 text-[12px] text-fg-3">
      <span className="h-px w-5 bg-line-strong" />
      <span>{text}</span>
    </motion.div>
  );
}

/* ---------------- Chip ---------------- */
export function Chip({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "run" | "fine" | "danger"; className?: string }) {
  const tones = {
    neutral: "bg-surface-3/80 text-fg-2",
    accent: "bg-accent-soft text-accent",
    run: "bg-run-soft text-run",
    fine: "bg-fine-soft text-fine",
    danger: "bg-danger-soft text-danger",
  };
  return <span className={cn("inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors duration-300", tones[tone], className)}>{children}</span>;
}
