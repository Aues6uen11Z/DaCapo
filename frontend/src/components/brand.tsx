import { useId } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { spring } from "./ui";
import { cn } from "@/utils/cn";

export function StarGlint({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 0c1 7.3 4.7 11 12 12-7.3 1-11 4.7-12 12C11 16.7 7.3 13 0 12 7.3 11 11 7.3 12 0Z" />
    </svg>
  );
}

import logoUrl from "@/assets/logo.png";

/** The original DaCapo project icon. */
export function Logo({ size = 20, className }: { size?: number; className?: string }) {
  return <img src={logoUrl} width={size} height={size} alt="DaCapo" draggable={false} className={cn("shrink-0 select-none", className)} />;
}

/**
 * Status star: the four-point star itself breathes slowly, a soft halo spreads behind it,
 * and a thin cross of light sweeps across every few seconds. All layers share the status colour.
 */
export function StatusStar({ className }: { className?: string }) {
  return (
    <span className={cn("status-star relative grid size-[11px] place-items-center", className)} aria-hidden="true">
      <span className="status-star-halo absolute inset-[-5px] rounded-full" />
      <StarGlint size={11} className="status-star-core" />
      <svg viewBox="0 0 24 24" className="status-star-cross absolute inset-0 overflow-visible" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
        <path d="M12 1v22M1 12h22" strokeWidth="1.1" />
      </svg>
    </span>
  );
}

export function InstanceGlyph({ ready, state, className }: { ready: boolean; state: string | undefined; className?: string }) {
  const star = state === "running" ? "text-accent" : state === "updating" ? "text-info" : state === "failed" ? "text-err" : null;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const maskId = `ph${uid}`;
  const gradId = `lg${uid}`;
  return (
    <span className={cn("relative grid size-9 shrink-0 place-items-center", className)} aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <defs>
          <linearGradient id={gradId} x1="5" y1="5" x2="19.5" y2="19.5" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="0.68" stopColor="currentColor" stopOpacity="0.92" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.62" />
          </linearGradient>
          <mask id={maskId}>
            <rect width="24" height="24" fill="black" />
            <circle cx="12.6" cy="12.6" r="7.5" fill="white" />
            <motion.circle
              cy={10.6}
              r={6.9}
              fill="black"
              initial={false}
              animate={{ cx: ready ? 28 : 15.35 }}
              transition={spring}
            />
          </mask>
        </defs>
        {/* The dark limb stays faintly visible behind the crescent. */}
        <circle
          cx="12.6"
          cy="12.6"
          r="7.2"
          stroke="currentColor"
          strokeWidth="1"
          opacity={ready ? 0 : 0.18}
          style={{ transition: "opacity .25s ease" }}
        />
        <g mask={`url(#${maskId})`}>
          <circle cx="12.6" cy="12.6" r="7.5" fill={`url(#${gradId})`} />
          <g fill="var(--surface-solid)">
            <ellipse cx="10.1" cy="10.6" rx="2.15" ry="1.8" transform="rotate(-24 10.1 10.6)" opacity="0.4" />
            <circle cx="15.5" cy="14.3" r="1.45" opacity="0.32" />
            <path
              d="M16.8 6.4A7.6 7.6 0 0 1 7.4 18.2 7.5 7.5 0 1 0 16.8 6.4Z"
              opacity={ready ? 0.18 : 0}
              style={{ transition: "opacity .25s ease" }}
            />
          </g>
        </g>
      </svg>
      <AnimatePresence initial={false}>
        {star && (
          <motion.span
            key={state}
            className={cn("absolute right-0.5 top-0.5", star)}
            initial={{ opacity: 0, scale: 0.3, rotate: -45 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.4, rotate: 45 }}
            transition={spring}
          >
            <StatusStar />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
