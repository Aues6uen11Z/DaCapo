import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { cn } from "@/utils/cn";

export function PaneTitle({ title, desc, action }: { title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="settings-pane-title mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.022em]">{title}</h3>
        {desc && <p className="mt-1 text-[12.5px] leading-relaxed text-fg-3">{desc}</p>}
      </div>
      {action}
    </div>
  );
}

export function Group({ title, footer, children, className }: { title?: string; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("mb-5", className)}>
      {title && <h4 className="mb-1.5 px-0.5 text-[12px] font-semibold text-fg-2">{title}</h4>}
      <div className="group-well overflow-hidden rounded-[10px] border border-line">{children}</div>
      {footer && <div className="mt-1.5 px-0.5 text-[11.5px] leading-relaxed text-fg-3">{footer}</div>}
    </section>
  );
}

export function SRow({ icon, label, desc, children, className, dim, stack }: { icon?: ReactNode; label: ReactNode; desc?: ReactNode; children?: ReactNode; className?: string; dim?: boolean; stack?: boolean }) {
  return (
    <div className={cn("relative flex min-h-[49px] items-center gap-3 px-3.5 py-2.5 [&+&]:before:absolute [&+&]:before:left-3.5 [&+&]:before:right-0 [&+&]:before:top-0 [&+&]:before:h-px [&+&]:before:bg-line", dim && "opacity-75", stack && "settings-row-stacked", className)}>
      {icon}
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium [overflow-wrap:anywhere]">{label}</div>
        {desc && <div className="mt-px text-[11.5px] leading-snug text-fg-3">{desc}</div>}
      </div>
      {children && <div className="settings-row-control flex max-w-full shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

export function ChoiceCard({ selected, onClick, children, layoutGroup }: { selected: boolean; onClick: () => void; children: ReactNode; layoutGroup: string }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn("focus-ring relative flex min-w-0 flex-col rounded-[9px] border p-2.5 text-left transition-colors duration-150", selected ? "border-transparent" : "border-line bg-surface-2 hover:border-line-strong")}>
      {selected && (
        <motion.span layoutId={layoutGroup} className="absolute inset-0 rounded-[9px] border-[1.5px] border-accent bg-surface-solid shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_14%,transparent)]" transition={{ type: "spring", stiffness: 500, damping: 36 }} />
      )}
      <span className="relative w-full min-w-0">{children}</span>
    </button>
  );
}
