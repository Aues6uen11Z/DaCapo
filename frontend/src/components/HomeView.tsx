import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Ban, GripVertical, Hourglass, Play, RefreshCw, RotateCcw, Settings, Square } from "lucide-react";
import { makeTr, menuOfTask, useApp, useT } from "@/store/app";
import type { TaskQueue } from "@/lib/types";
import { Card, IconButton, Spinner, Tooltip, spring } from "./ui";
import { LogPanel } from "./LogPanel";
import { StarTrail } from "./StarTrail";
import { cn } from "@/utils/cn";

type Col = "waiting" | "stopped";

/** The run/stop button is 32px, vertically centred in the 50px header band and 16px from the card's right edge. */
const HEADER_ANCHOR = { x: 32, y: 25 };

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}
const fmt = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? `${h}:` : "") + `${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`;
};

function useTaskLabel(inst: string) {
  const layout = useApp((s) => s.layout);
  const tr = makeTr(useApp((s) => s.translation[inst]));
  return (task: string) => {
    const m = menuOfTask(layout, inst, task);
    return m ? tr.task(m, task) : task;
  };
}

/**
 * Shared header across all four main cards: crisp 17px title, hairline divider underneath,
 * matching the visual weight and proportion of the original DaCapo headers.
 */
function CardHead({ icon, title, count, divider = true, backdrop, children }: { icon: ReactNode; title: string; count?: number; divider?: boolean; backdrop?: ReactNode; children?: ReactNode }) {
  return (
    <div className="relative shrink-0">
      {backdrop}
      <div className="relative z-[1] flex h-[50px] items-center gap-2.5 px-4">
        <span className="card-icon flex shrink-0 text-fg">{icon}</span>
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-fg">{title}</h2>
        {count !== undefined && count > 0 && (
          <span key={count} className="count-pop tabular rounded-full bg-bg-2 px-1.5 py-px font-mono text-[11px] font-medium text-fg-2">{count}</span>
        )}
        <span className="flex-1" />
        <div className="flex items-center gap-1">{children}</div>
      </div>
      {divider && <div className="mx-3.5 h-px bg-line" />}
    </div>
  );
}

function TaskRow({
  label, sub, onToggle, onSettings, dragHandle, lifted, active, hint,
}: {
  label: string; sub?: ReactNode; onToggle?: () => void; onSettings?: () => void;
  dragHandle?: ReactNode; lifted?: boolean; active?: boolean; hint?: string;
}) {
  const t = useT();
  return (
    <div
      className={cn(
        "task-row group flex h-[38px] items-center rounded-[8px] border bg-surface-solid pr-1.5 shadow-[0_1px_1px_rgba(24,24,27,.03)]",
        active ? "border-accent/35" : "border-line-strong/85 hover:border-fg/35 hover:bg-surface-2/45 focus-within:border-fg/40",
        lifted && "border-fg/35 shadow-pop",
      )}
    >
      {dragHandle ?? <span className="w-3 shrink-0" />}
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={label}
          title={`${label} · ${hint}`}
          className="focus-ring flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pr-2 text-left text-[13.5px] font-medium text-fg"
        >
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {sub}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2 pr-2 text-[13.5px] font-medium text-fg">
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {sub && <span className="tabular shrink-0 font-mono text-[11.5px] font-normal text-fg-3">{sub}</span>}
        </div>
      )}
      {onSettings && (
        <IconButton
          size="sm"
          onClick={onSettings}
          tip={t("home.taskSettings")}
          aria-label={`${t("home.taskSettings")}: ${label}`}
          className="size-7 rounded-[7px] text-fg-2 hover:text-fg"
        >
          <Settings size={14.5} strokeWidth={1.75} />
        </IconButton>
      )}
    </div>
  );
}

function SortableChip({ id, col, inst, label, enterFrom }: { id: string; col: Col; inst: string; label: string; enterFrom: number }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, data: { col } });
  const setTab = useApp((s) => s.setTab);
  const queue = useApp((s) => s.queues[inst]);
  const updateQueue = useApp((s) => s.updateQueue);
  const toggle = () => {
    if (!queue) return;
    const other: Col = col === "waiting" ? "stopped" : "waiting";
    void updateQueue(inst, { ...queue, [col]: queue[col].filter((n) => n !== id), [other]: [...queue[other], id] } as TaskQueue);
  };
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <motion.div
        initial={enterFrom ? { opacity: 0, y: enterFrom * 8 } : false}
        animate={{ opacity: isDragging ? 0.35 : 1, y: 0 }}
        transition={spring}
      >
        <TaskRow
          label={label}
          onToggle={toggle}
          onSettings={() => setTab(inst, id)}
          hint={t("home.toggleTask")}
          dragHandle={
            <button
              {...attributes}
              {...listeners}
              ref={setActivatorNodeRef}
              type="button"
              aria-label={t("home.dragTask", { name: label })}
              className="focus-ring grid h-full w-6 shrink-0 touch-none cursor-grab! place-items-center rounded-l-[7px] text-fg-3 opacity-40 transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-90 active:cursor-grabbing!"
            >
              <GripVertical size={13} strokeWidth={1.7} />
            </button>
          }
        />
      </motion.div>
    </div>
  );
}

function DropList({ col, ids, inst, label, entering }: { col: Col; ids: string[]; inst: string; label: (s: string) => string; entering: Record<string, number> }) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: `col:${col}`, data: { col } });
  return (
    <div ref={setNodeRef} data-queue={col} className={cn("scroll-quiet relative min-h-10 flex-1 overflow-y-auto px-3.5 py-2.5 transition-colors duration-150", isOver && "bg-bg-2/55")}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div className="flex min-h-full flex-col gap-1.5">
          {ids.map((id) => <SortableChip key={id} id={id} col={col} inst={inst} label={label(id)} enterFrom={entering[id] ?? 0} />)}
          {ids.length === 0 && isOver && <div className="py-1 text-[12.5px] text-fg-3">{t("home.dropHere")}</div>}
        </div>
      </SortableContext>
    </div>
  );
}

function RunningCard({ inst, label }: { inst: string; label: (s: string) => string }) {
  const t = useT();
  const running = useApp((s) => s.queues[inst]?.running || "");
  const isRunning = useApp((s) => s.states[inst] === "running");
  const updating = useApp((s) => s.states[inst] === "updating");
  const since = useApp((s) => s.runningSince[inst]);
  const toggleInstance = useApp((s) => s.toggleInstance);
  const setTab = useApp((s) => s.setTab);
  const [pending, setPending] = useState(false);
  const now = useNow(Boolean(running));
  const elapsed = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
  const live = isRunning || Boolean(running);
  const action = t(isRunning ? "workspace.stop" : "workspace.start");
  const toggle = async () => {
    setPending(true);
    try { await toggleInstance(inst); }
    finally { setPending(false); }
  };

  return (
    <Card data-running-card className="lift-hover shrink-0 overflow-hidden">
      <CardHead
        icon={<RefreshCw size={17} strokeWidth={1.9} className={cn("transition-transform", live && "animate-[ring-spin_9s_linear_infinite]")} />}
        title={t("home.running")}
        divider={Boolean(live && running)}
        backdrop={<StarTrail active={live} pulseKey={running} anchor={HEADER_ANCHOR} />}
      >
        {/* One raised button in both states: idle wears a quiet breathing ring; running lights the conic ring and releases the starry plume behind it. */}
        <Tooltip label={action}>
          <motion.button
            type="button"
            data-run-toggle
            aria-label={action}
            disabled={pending || updating}
            onClick={toggle}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.92 }}
            transition={spring}
            className={cn(
              "btn-raised focus-ring group relative grid size-8 place-items-center rounded-full text-fg transition-colors duration-200 hover:bg-surface-2 disabled:opacity-45",
              live ? "live-ring" : !updating && "idle-pulse",
            )}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={pending ? "wait" : isRunning ? "stop" : "play"}
                className="flex"
                initial={{ opacity: 0, scale: 0.72, rotate: -12 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.72, rotate: 12 }}
                transition={{ duration: 0.14 }}
              >
                {pending ? <Spinner className="size-3.5" /> : isRunning
                  ? <Square size={10.5} fill="currentColor" strokeWidth={0} />
                  : <Play size={13.5} fill="currentColor" strokeWidth={0} className="translate-x-[1px] transition-transform duration-200 group-hover:translate-x-[2px]" />}
              </motion.span>
            </AnimatePresence>
          </motion.button>
        </Tooltip>
      </CardHead>

      <AnimatePresence initial={false}>
        {live && running && (
          <motion.div
            key={running}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: { duration: 0.16 } }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="px-3.5 py-2.5">
              <TaskRow active label={label(running)} sub={fmt(elapsed)} onSettings={() => setTab(inst, running)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

function QueueColumn({ inst }: { inst: string }) {
  const t = useT();
  const queue = useApp((s) => s.queues[inst]);
  const updateQueue = useApp((s) => s.updateQueue);
  const resetQueue = useApp((s) => s.resetQueue);
  const label = useTaskLabel(inst);
  // A reset is refused by the backend while a round may be in progress, so do not offer it then.
  const busy = useApp((s) => s.schedulerRunning || s.states[inst] === "running" || s.states[inst] === "updating" || Boolean(s.queues[inst]?.running));
  const [items, setItems] = useState<Record<Col, string[]>>({ waiting: [], stopped: [] });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [entering, setEntering] = useState<Record<string, number>>({});
  const prev = useRef<Record<Col, string[]>>({ waiting: [], stopped: [] });

  useEffect(() => {
    if (activeId) return;
    const next = { waiting: queue?.waiting ?? [], stopped: queue?.stopped ?? [] };
    const ent: Record<string, number> = {};
    next.waiting.forEach((id) => { if (prev.current.stopped.includes(id)) ent[id] = 1; else if (!prev.current.waiting.includes(id) && prev.current.waiting.length + prev.current.stopped.length) ent[id] = -1; });
    next.stopped.forEach((id) => { if (prev.current.waiting.includes(id)) ent[id] = -1; else if (!prev.current.stopped.includes(id) && prev.current.waiting.length + prev.current.stopped.length) ent[id] = -1; });
    prev.current = next;
    setEntering(ent);
    setItems(next);
  }, [queue, activeId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const colOf = (id: string): Col | undefined => {
    if (id.startsWith("col:")) return id.slice(4) as Col;
    return items.waiting.includes(id) ? "waiting" : items.stopped.includes(id) ? "stopped" : undefined;
  };

  const onStart = (e: DragStartEvent) => { setActiveId(String(e.active.id)); setEntering({}); };
  const onOver = (e: DragOverEvent) => {
    const a = String(e.active.id);
    const o = e.over ? String(e.over.id) : null;
    if (!o) return;
    const from = colOf(a), to = colOf(o);
    if (!from || !to || from === to) return;
    setItems((cur) => {
      const target = cur[to];
      const idx = o.startsWith("col:") ? target.length : Math.max(0, target.indexOf(o));
      return { ...cur, [from]: cur[from].filter((x) => x !== a), [to]: [...target.slice(0, idx), a, ...target.slice(idx)] } as Record<Col, string[]>;
    });
  };
  const onEnd = (e: DragEndEvent) => {
    const a = String(e.active.id);
    const o = e.over ? String(e.over.id) : null;
    if (!o) { setActiveId(null); return; }
    let next = items;
    const col = colOf(a);
    if (col && !o.startsWith("col:") && colOf(o) === col) {
      const list = items[col];
      next = { ...items, [col]: arrayMove(list, list.indexOf(a), list.indexOf(o)) };
    }
    prev.current = next;
    setItems(next);
    setActiveId(null);
    if (queue && (next.waiting.join("\u0000") !== queue.waiting.join("\u0000") || next.stopped.join("\u0000") !== queue.stopped.join("\u0000"))) {
      updateQueue(inst, { ...queue, waiting: next.waiting, stopped: next.stopped });
    }
  };

  const moveAll = (to: Col) => {
    if (!queue) return;
    updateQueue(inst, to === "stopped"
      ? { ...queue, waiting: [], stopped: [...queue.stopped, ...queue.waiting] }
      : { ...queue, waiting: [...queue.waiting, ...queue.stopped], stopped: [] });
  };

  return (
    <div className="flex min-h-0 w-[264px] shrink-0 flex-col gap-3 max-[1060px]:w-[238px] max-[860px]:w-[216px] max-[700px]:w-full">
      <RunningCard inst={inst} label={label} />
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd} onDragCancel={() => setActiveId(null)}>
        <Card className="lift-hover flex min-h-[112px] flex-[1.15_1_0%] flex-col overflow-hidden max-[700px]:flex-none">
          <CardHead icon={<Hourglass size={17} strokeWidth={1.85} />} title={t("home.waiting")} count={items.waiting.length}>
            <IconButton tip={t("home.allToStopped")} onClick={() => moveAll("stopped")} disabled={!items.waiting.length} className="group text-accent-strong">
              <ArrowDown size={16} strokeWidth={1.9} className="motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-y-px motion-safe:group-focus-visible:translate-y-px" />
            </IconButton>
            <IconButton tip={t("home.resetQueue")} onClick={() => resetQueue(inst)} disabled={busy} className="group text-accent-strong">
              <RotateCcw size={16} strokeWidth={1.9} className="motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:-rotate-180 motion-safe:group-focus-visible:-rotate-180" />
            </IconButton>
          </CardHead>
          <DropList col="waiting" ids={items.waiting} inst={inst} label={label} entering={entering} />
        </Card>
        <Card className="lift-hover flex min-h-[112px] flex-[1_1_0%] flex-col overflow-hidden max-[700px]:flex-none">
          <CardHead icon={<Ban size={17} strokeWidth={1.85} />} title={t("home.stopped")} count={items.stopped.length}>
            <IconButton tip={t("home.allToWaiting")} onClick={() => moveAll("waiting")} disabled={!items.stopped.length} className="group text-accent-strong">
              <ArrowUp size={16} strokeWidth={1.9} className="motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:-translate-y-px motion-safe:group-focus-visible:-translate-y-px" />
            </IconButton>
          </CardHead>
          <DropList col="stopped" ids={items.stopped} inst={inst} label={label} entering={entering} />
        </Card>
        <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}>
          {activeId ? <TaskRow label={label(activeId)} lifted /> : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

export function HomeView({ inst }: { inst: string }) {
  return (
    <div className="scroll-quiet flex h-full min-h-0 gap-3 max-[700px]:flex-col max-[700px]:overflow-y-auto">
      <QueueColumn inst={inst} />
      <LogPanel inst={inst} />
    </div>
  );
}
