import { useEffect, useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronUp, House, OctagonAlert, PanelLeft } from "lucide-react";
import { makeTr, useApp, useT } from "@/store/app";
import { IconButton, spring } from "./ui";
import { HomeView } from "./HomeView";
import { ConfigView } from "./ConfigView";
import { cn } from "@/utils/cn";

function HomeNavItem({ inst, label, onNavigate }: { inst: string; label: string; onNavigate: () => void }) {
  const selected = useApp((s) => (s.tabs[inst] || "Home") === "Home");
  const setTab = useApp((s) => s.setTab);
  return (
    <button
      type="button"
      onClick={() => { setTab(inst, "Home"); onNavigate(); }}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "focus-ring relative flex w-full flex-col items-center justify-center gap-1 py-3 text-center transition-colors duration-150",
        selected ? "bg-surface-2/70 font-semibold text-fg" : "text-fg-2 hover:bg-surface-2/60 hover:text-fg",
      )}
    >
      {selected && <motion.span layoutId={`nav-bar-${inst}`} transition={spring} className="absolute inset-y-2 right-0 w-[2.5px] rounded-l-full bg-fg" />}
      <House size={18} strokeWidth={selected ? 2 : 1.75} />
      <span className="text-[13.5px] leading-tight tracking-[-0.01em]">{label}</span>
    </button>
  );
}

function NavItem({ inst, id, label, running, onNavigate }: { inst: string; id: string; label: string; running?: boolean; onNavigate: () => void }) {
  const selected = useApp((s) => (s.tabs[inst] || "Home") === id);
  const setTab = useApp((s) => s.setTab);
  return (
    <button
      type="button"
      onClick={() => { setTab(inst, id); onNavigate(); }}
      aria-current={selected ? "page" : undefined}
      title={label}
      className={cn(
        "focus-ring relative flex h-[34px] w-full items-center gap-2 rounded-[7px] pl-4 pr-2.5 text-left text-[13.5px] transition-colors duration-150",
        selected ? "font-semibold text-fg" : "font-normal text-fg-2 hover:bg-surface-2 hover:text-fg",
      )}
    >
      {selected && <motion.span layoutId={`nav-pill-${inst}`} className="absolute inset-0 rounded-[7px] bg-bg-2/85 bg-linear-to-r from-transparent to-accent/[0.07]" transition={spring} />}
      {selected && <motion.span layoutId={`nav-bar-${inst}`} transition={spring} className="absolute inset-y-1.5 -right-1.5 w-[2.5px] rounded-l-full bg-fg" />}
      <span className="relative min-w-0 flex-1 truncate">{label}</span>
      {running && <span className="dot-live relative size-1.5 shrink-0 rounded-full" />}
    </button>
  );
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const section = useId();
  return (
    <div className="border-t border-line py-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={section}
        onClick={() => setOpen((v) => !v)}
        className="focus-ring group flex h-8 w-full items-center gap-1 rounded-md px-3.5 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2/70"
      >
        <span className="min-w-0 flex-1 truncate text-left">{title}</span>
        <motion.span animate={{ rotate: open ? 0 : 180 }} transition={spring} className="flex text-fg-3 group-hover:text-fg">
          <ChevronUp size={15} strokeWidth={1.85} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={section} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="flex flex-col gap-0.5 px-1.5 pb-1 pt-0.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Floating navigation card — sized to its own menu items (capped to the column height when tall),
 * matching the original DaCapo second column instead of stretching into a hollow full-height rail.
 */
function InstanceNav({ inst, navId, open, onNavigate }: { inst: string; navId: string; open: boolean; onNavigate: () => void }) {
  const t = useT();
  const layout = useApp((s) => s.layout[inst]);
  const tr = makeTr(useApp((s) => s.translation[inst]));
  const runningTask = useApp((s) => s.queues[inst]?.running);
  if (!layout) return null;
  return (
    <nav
      id={navId}
      aria-label={t("workspace.navigation")}
      className={cn(
        "lift-hover scroll-quiet max-h-full w-[172px] shrink-0 self-start overflow-y-auto rounded-[10px] bg-nav shadow-card max-[1000px]:w-[160px] max-[820px]:w-[148px]",
        open
          ? "max-[700px]:fixed max-[700px]:bottom-3 max-[700px]:left-[68px] max-[700px]:top-3 max-[700px]:z-30 max-[700px]:w-[184px] max-[700px]:shadow-pop"
          : "max-[700px]:hidden",
      )}
    >
      <HomeNavItem inst={inst} label={t("tab.home")} onNavigate={onNavigate} />
      {Object.keys(layout).map((menu) =>
        menu === "Project" ? (
          <NavGroup key={menu} title={t("tab.project")}>
            <NavItem inst={inst} id="General" label={t("tab.general")} onNavigate={onNavigate} />
            {layout.Project?.Update && <NavItem inst={inst} id="Update" label={t("tab.update")} onNavigate={onNavigate} />}
          </NavGroup>
        ) : (
          <NavGroup key={menu} title={tr.menu(menu)}>
            {Object.keys(layout[menu]).map((task) => (
              <NavItem key={task} inst={inst} id={task} label={tr.task(menu, task)} running={runningTask === task} onNavigate={onNavigate} />
            ))}
          </NavGroup>
        ),
      )}
    </nav>
  );
}

export function InstanceView({ inst }: { inst: string }) {
  const t = useT();
  const navId = useId();
  const [navOpen, setNavOpen] = useState(false);
  const tab = useApp((s) => s.tabs[inst] || "Home");
  const error = useApp((s) => s.instanceErrors[inst]);
  const layout = useApp((s) => s.layout[inst]);
  const menu = tab === "Home" || tab === "General" || tab === "Update" ? undefined : Object.keys(layout ?? {}).find((m) => m !== "Project" && tab in (layout?.[m] ?? {}));
  const valid = tab === "Home" || tab === "General" || (tab === "Update" && !!layout?.Project?.Update) || !!menu;

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setNavOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Narrow windows fold the navigation card behind this top strip. */}
      <div className="hidden h-10 shrink-0 items-center gap-2 border-b border-line bg-surface-solid px-2.5 max-[700px]:flex">
        <IconButton tip={t("workspace.toggleNav")} aria-expanded={navOpen} aria-controls={navId} onClick={() => setNavOpen((v) => !v)}><PanelLeft size={16} strokeWidth={1.75} /></IconButton>
        <span className="min-w-0 truncate text-[13.5px] font-semibold">{inst}</span>
      </div>
      {navOpen && <button type="button" aria-label={t("workspace.close")} className="fixed inset-0 z-20 hidden bg-black/18 max-[700px]:block" onClick={() => setNavOpen(false)} />}

      <AnimatePresence>
        {error && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="max-h-[28vh] shrink-0 overflow-auto px-3 pt-3">
            <div className="flex items-start gap-2.5 rounded-[10px] border border-err/25 bg-err/10 px-3.5 py-2.5 text-[12.5px] text-err">
              <OctagonAlert size={15} className="mt-px shrink-0" />
              <span className="selectable whitespace-pre-line">{error}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-h-0 flex-1 gap-3 p-3 max-[700px]:p-2.5">
        <InstanceNav inst={inst} navId={navId} open={navOpen} onNavigate={() => setNavOpen(false)} />
        <div className="relative min-h-0 min-w-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={valid ? tab : "Home"}
              className="absolute inset-0"
              initial={{ opacity: 0, y: 6, filter: "blur(3px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
              exit={{ opacity: 0, filter: "blur(2px)", transition: { duration: 0.1 } }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            >
              {!valid || tab === "Home" ? (
                <HomeView inst={inst} />
              ) : tab === "General" ? (
                <ConfigView inst={inst} menu="Project" task="General" />
              ) : tab === "Update" ? (
                <ConfigView inst={inst} menu="Project" task="Update" />
              ) : (
                <ConfigView inst={inst} menu={menu!} task={tab} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
