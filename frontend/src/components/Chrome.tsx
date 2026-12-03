import { useEffect, useState, type ReactNode } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { restrictToVerticalAxis, restrictToParentElement } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Copy, LayoutGrid, Minus, Moon, PanelLeft, Play, Settings, Square, SquareIcon, Sun, X } from "lucide-react";
import { Button, ClockDial, DCMark, Logo, Monogram, Star, StatusDot, Tooltip, spring, springSoft } from "./ui";
import { findMenuOfTask, useAppStore, useInstanceT, useT } from "../store/useAppStore";
import { formatCountdown, nextCronRun } from "../utils/cron";
import { resolveTheme, switchTheme } from "../utils/theme";
import { cn } from "../utils/cn";
import type { InstanceState } from "../types";

export function useNow(interval = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

const pillCls = "absolute inset-0 rounded-[9px] bg-surface shadow-sm dark:bg-white/[0.055]";

/* ================= Sidebar ================= */
function OverviewItem() {
  const t = useT();
  const active = useAppStore((s) => s.activeInstance);
  const states = useAppStore((s) => s.states);
  const setActive = useAppStore((s) => s.setActiveInstance);
  const on = active === "";
  const anyRunning = Object.values(states).some((x) => x === "running");
  return (
    <motion.button
      onClick={() => setActive("")}
      whileTap={{ scale: 0.985 }}
      transition={spring}
      className={cn("relative flex h-10 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left outline-none", on ? "text-fg" : "text-fg-2 hover:text-fg")}
    >
      {on && <motion.span layoutId="sidebar-pill" transition={spring} className={pillCls} />}
      <LayoutGrid size={15} strokeWidth={1.7} className="relative shrink-0" />
      <span className={cn("relative flex-1 text-[13px]", on && "font-semibold")}>{t("app.overview")}</span>
      {anyRunning && <span className="relative h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_0_3px_var(--accent-soft)]" />}
    </motion.button>
  );
}

function InstanceRow({ name, template, active, state, ready, onClick }: { name: string; template: string; active: boolean; state: InstanceState; ready: boolean; onClick: () => void }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: name });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} {...attributes} {...listeners} className={cn("relative outline-none", isDragging && "z-10")}>
      <motion.button
        onClick={onClick}
        whileTap={{ scale: 0.985 }}
        transition={spring}
        className={cn("relative flex h-[46px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left outline-none", isDragging && "bg-surface shadow-md")}
      >
        {active && !isDragging && <motion.span layoutId="sidebar-pill" transition={spring} className={pillCls} />}
        <span className="relative">
          <Monogram name={name} active={active} size={28} />
        </span>
        <span className="relative min-w-0 flex-1">
          <span className={cn("block truncate text-[13px] leading-tight transition-colors", active ? "font-semibold text-fg" : "font-medium text-fg-2")}>{name}</span>
          <span className="mt-[2px] block truncate text-[11px] leading-tight text-fg-3">{state === "idle" ? template : t(`state.${state}`)}</span>
        </span>
        <span className="relative flex items-center gap-1.5">
          {!ready && <span className="h-[5px] w-[5px] rounded-full border border-fg-3/60" />}
          {state !== "idle" && <StatusDot state={state === "pending" ? "idle" : state} />}
        </span>
      </motion.button>
    </div>
  );
}

function SchedulerCard() {
  const t = useT();
  const lang = useAppStore((s) => s.settings.language);
  const cron = useAppStore((s) => s.settings.schedulerCron);
  const runOnStartup = useAppStore((s) => s.settings.runOnStartup);
  const schedulerRunning = useAppStore((s) => s.schedulerRunning);
  const states = useAppStore((s) => s.states);
  const toggleScheduler = useAppStore((s) => s.toggleScheduler);
  const now = useNow(15000);
  const anyRunning = Object.values(states).some((x) => x === "running");
  const next = runOnStartup ? null : nextCronRun(cron, new Date(now));
  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className={cn("relative overflow-hidden rounded-[14px] bg-surface/70 px-3 py-3 shadow-sm", schedulerRunning && "edge-star")}>
      <div className="flex items-center gap-2">
        <ClockDial size={14} active={schedulerRunning} className={schedulerRunning ? "text-accent" : "text-fg-3"} />
        <span className="text-[12px] font-medium text-fg-2">{t("app.scheduler")}</span>
        <span className="flex-1" />
        <span className={cn("h-1.5 w-1.5 rounded-full", schedulerRunning ? "bg-accent" : "bg-fg-3/40")} />
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <div className="text-[10.5px] text-fg-3">{t("app.nextRun")}</div>
          <div className="mt-0.5 text-[20px] font-medium leading-none tracking-[-0.02em] tabular-nums text-fg">{next ? `${pad(next.getHours())}:${pad(next.getMinutes())}` : "—"}</div>
        </div>
        <span className="pb-0.5 text-[10px] text-fg-3">{schedulerRunning ? t("state.running") : t("state.pending")}</span>
      </div>
      <div className="mt-1.5 flex h-4 items-center gap-1.5 text-[10.5px] text-fg-3">
        <DCMark size={10} />
        <span className="truncate">{next ? (lang === "zh-CN" ? `${formatCountdown(next.getTime() - now, lang)}${t("app.in")}` : `${t("app.in")} ${formatCountdown(next.getTime() - now, lang)}`) : t("app.noSchedule")}</span>
      </div>
      <Button variant={schedulerRunning ? "secondary" : "primary"} size="sm" className="mt-2.5 h-[30px] w-full text-[12px]" disabled={anyRunning && !schedulerRunning} onClick={toggleScheduler}>
        {schedulerRunning ? <Square size={9} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
        {schedulerRunning ? t("app.stopAll") : t("app.startAll")}
      </Button>
    </div>
  );
}

export function Sidebar() {
  const t = useT();
  const instances = useAppStore((s) => s.instances);
  const active = useAppStore((s) => s.activeInstance);
  const states = useAppStore((s) => s.states);
  const setActive = useAppStore((s) => s.setActiveInstance);
  const reorder = useAppStore((s) => s.reorderInstances);
  const openSettings = useAppStore((s) => s.openSettings);
  const collapsed = useAppStore((s) => s.sidebarCollapsed);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const ids = instances.map((i) => i.name);

  const onDragEnd = (e: DragEndEvent) => {
    const { active: a, over } = e;
    if (!over || a.id === over.id) return;
    reorder(arrayMove(ids, ids.indexOf(String(a.id)), ids.indexOf(String(over.id))));
  };

  return (
    <motion.aside initial={false} animate={{ width: collapsed ? 0 : 216 }} transition={springSoft} className="relative z-10 h-full shrink-0 overflow-hidden">
      <div className="flex h-full w-[216px] flex-col border-r border-line bg-sidebar backdrop-blur-2xl backdrop-saturate-150">
        <div className="drag-region flex h-14 shrink-0 items-center gap-2.5 px-4">
          <Logo size={22} />
          <span className="font-serif text-[21px] font-semibold italic leading-none tracking-tight text-fg">Da Capo</span>
        </div>

        <div className="px-3 pt-1">
          <OverviewItem />
        </div>
        <div className="flex items-center gap-2 px-5 pb-2 pt-4">
          <span className="text-[10.5px] font-semibold tracking-[0.12em] text-fg-3">{t("app.instances")}</span>
          <span className="h-px flex-1 bg-line" />
          <span className="text-[10.5px] tabular-nums text-fg-3">{instances.length}</span>
        </div>
        <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-3 pb-2">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <div className="flex flex-col gap-px">
                <AnimatePresence initial={false}>
                  {instances.map((i) => (
                    <motion.div key={i.name} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={springSoft}>
                      <InstanceRow name={i.name} template={i.template} active={i.name === active} state={states[i.name] ?? "idle"} ready={i.ready} onClick={() => setActive(i.name)} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </SortableContext>
          </DndContext>
        </div>

        <div className="shrink-0 space-y-1.5 p-3">
          <SchedulerCard />
          <motion.button
            whileTap={{ scale: 0.985 }}
            onClick={() => openSettings()}
            className="group flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-[13px] text-fg-2 outline-none transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Settings size={15} strokeWidth={1.7} />
            {t("app.settings")}
          </motion.button>
        </div>
      </div>
    </motion.aside>
  );
}

/* ================= Instance navigation ================= */
function NavItem({ active, onClick, label, trailing, dim }: { active: boolean; onClick: () => void; label: string; trailing?: ReactNode; dim?: boolean }) {
  return (
    <motion.button
      onClick={onClick}
      whileTap={{ scale: 0.985 }}
      transition={spring}
      className={cn("relative flex h-[31px] w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] outline-none transition-colors", active ? "text-fg" : dim ? "text-fg-3 hover:text-fg-2" : "text-fg-2 hover:text-fg")}
    >
      {active && (
        <motion.span layoutId="nav-pill" transition={spring} className={pillCls}>
          <span className="absolute left-0 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-full bg-accent" />
        </motion.span>
      )}
      <span className={cn("relative flex-1 truncate", active && "font-medium")}>{label}</span>
      {trailing && <span className="relative">{trailing}</span>}
    </motion.button>
  );
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="mt-4 first:mt-1">
      <button onClick={() => setOpen((o) => !o)} className="group flex h-6 w-full items-center gap-1.5 px-2.5 text-left outline-none">
        <span className="flex-1 truncate text-[10.5px] font-semibold tracking-[0.08em] text-fg-3">{title}</span>
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={spring} className="text-fg-3 opacity-0 transition-opacity group-hover:opacity-100">
          <ChevronRight size={11} />
        </motion.span>
      </button>
      <motion.div initial={false} animate={{ height: open ? "auto" : 0, opacity: open ? 1 : 0 }} transition={springSoft} className="overflow-hidden">
        <div className="flex flex-col gap-px pt-0.5">{children}</div>
      </motion.div>
    </div>
  );
}

export function InstanceNav({ instanceName }: { instanceName: string }) {
  const t = useT();
  const it = useInstanceT(instanceName);
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instanceName));
  const tab = useAppStore((s) => s.tabs[instanceName] ?? "Home");
  const setTab = useAppStore((s) => s.setTab);
  const queue = useAppStore((s) => s.queues[instanceName]);
  if (!inst) return null;
  const hasUpdate = Boolean(inst.layout.Project?.Update);
  const menus = Object.entries(inst.layout).filter(([m]) => m !== "Project");

  return (
    <nav className="scroll-area relative h-full w-[176px] shrink-0 overflow-y-auto border-r border-line bg-surface-2/25 px-2.5 py-3 max-[1200px]:w-[164px]">
      <NavItem active={tab === "Home"} onClick={() => setTab(instanceName, "Home")} label={t("tab.home")} />
      <NavGroup title={t("tab.project")}>
        <NavItem active={tab === "General"} onClick={() => setTab(instanceName, "General")} label={t("tab.general")} />
        {hasUpdate && <NavItem active={tab === "Update"} onClick={() => setTab(instanceName, "Update")} label={t("tab.update")} />}
      </NavGroup>
      {menus.map(([menuName, menu]) => (
        <NavGroup key={menuName} title={it.menuName(menuName)}>
          {Object.keys(menu).map((taskName) => {
            const running = queue?.running === taskName;
            const stopped = queue?.stopped.includes(taskName) && !running;
            return (
              <NavItem
                key={taskName}
                active={tab === taskName}
                dim={stopped}
                onClick={() => setTab(instanceName, taskName)}
                label={it.taskName(menuName, taskName)}
                trailing={
                  <AnimatePresence>
                    {running && (
                      <motion.span initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={spring} className="flex">
                        <Star size={8} twinkle />
                      </motion.span>
                    )}
                  </AnimatePresence>
                }
              />
            );
          })}
        </NavGroup>
      ))}
    </nav>
  );
}

/* ================= Toolbar ================= */
function usePageTitle(instanceName: string) {
  const t = useT();
  const it = useInstanceT(instanceName);
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instanceName));
  const tab = useAppStore((s) => s.tabs[instanceName] ?? "Home");
  if (!inst) return "";
  if (tab === "Home") return t("tab.home");
  if (tab === "General") return t("tab.general");
  if (tab === "Update") return t("tab.update");
  const menu = findMenuOfTask(inst.layout, tab);
  return menu ? it.taskName(menu, tab) : tab;
}

export function ThemeToggle() {
  const t = useT();
  const theme = useAppStore((s) => s.settings.theme);
  const dark = resolveTheme(theme) === "dark";
  return (
    <Tooltip label={t("app.toggleTheme")} side="bottom">
      <Button aria-label={t("app.toggleTheme")} size="icon" variant="ghost" onClick={(e) => switchTheme(dark ? "light" : "dark", { x: e.clientX, y: e.clientY })} className="overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={dark ? "moon" : "sun"} initial={{ rotate: -90, scale: 0.4, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} exit={{ rotate: 90, scale: 0.4, opacity: 0 }} transition={spring} className="flex">
            {dark ? <Moon size={15} /> : <Sun size={16} />}
          </motion.span>
        </AnimatePresence>
      </Button>
    </Tooltip>
  );
}

export function WindowControls() {
  const t = useT();
  const maximized = useAppStore((s) => s.maximized);
  const setMaximized = useAppStore((s) => s.setMaximized);
  const setMinimized = useAppStore((s) => s.setMinimized);
  const hideWindow = useAppStore((s) => s.hideWindow);
  const btn = "no-drag flex h-full w-[46px] items-center justify-center text-fg-2 outline-none transition-colors duration-150";
  return (
    <div className="flex h-full items-stretch">
      <button aria-label={t("app.minimize")} onClick={() => setMinimized()} className={cn(btn, "hover:bg-black/[0.045] hover:text-fg dark:hover:bg-white/[0.07]")}>
        <Minus size={14} strokeWidth={1.5} />
      </button>
      <button aria-label={maximized ? t("app.restore") : t("app.maximize")} onClick={() => setMaximized(!maximized)} className={cn(btn, "hover:bg-black/[0.045] hover:text-fg dark:hover:bg-white/[0.07]")}>
        {maximized ? <Copy size={11.5} strokeWidth={1.5} className="-scale-x-100" /> : <SquareIcon size={11} strokeWidth={1.5} />}
      </button>
      <button aria-label={t("app.close")} onClick={hideWindow} className={cn(btn, "hover:bg-[#e81123] hover:text-white")}>
        <X size={15} strokeWidth={1.5} />
      </button>
    </div>
  );
}

export function Toolbar() {
  const t = useT();
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const active = useAppStore((s) => s.activeInstance);
  const inst = useAppStore((s) => s.instances.find((i) => i.name === s.activeInstance));
  const state = useAppStore((s) => s.states[s.activeInstance] ?? "idle");
  const startInstance = useAppStore((s) => s.startInstance);
  const stopInstance = useAppStore((s) => s.stopInstance);
  const title = usePageTitle(active);
  const running = state === "running";
  const isOverview = !active;

  return (
    <header className="drag-region relative z-20 flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-bg/70 pl-2.5 backdrop-blur-xl">
      <Tooltip label={t("app.toggleSidebar")} side="bottom">
        <Button aria-label={t("app.toggleSidebar")} size="icon" variant="ghost" onClick={toggleSidebar}>
          <PanelLeft size={16} strokeWidth={1.6} />
        </Button>
      </Tooltip>
      <div className="flex min-w-0 items-center gap-2 pl-1">
        {isOverview ? (
          <span className="text-[13.5px] font-semibold text-fg">{t("app.overview")}</span>
        ) : inst ? (
          <>
          <span className="truncate text-[13.5px] font-semibold text-fg">{inst.name}</span>
          <ChevronRight size={12} className="shrink-0 text-fg-3" />
          <div className="relative h-5 min-w-[60px] overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={title} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} transition={spring} className="block truncate text-[13.5px] leading-5 text-fg-2">
                {title}
              </motion.span>
            </AnimatePresence>
          </div>
          </>
        ) : null}
      </div>
      <div className="flex-1" />
      {!isOverview && inst && (
        <Button size="md" variant={running ? "secondary" : "primary"} className={cn("mr-1 min-w-[80px]", running && "edge-star")} onClick={() => (running ? stopInstance(active) : startInstance(active))}>
          {running ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
          {running ? t("home.stop") : t("home.start")}
        </Button>
      )}
      <ThemeToggle />
      <div className="mx-1 h-4 w-px bg-line-strong" />
      <WindowControls />
    </header>
  );
}



