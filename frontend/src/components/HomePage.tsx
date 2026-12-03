import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { ArrowDown, ChevronRight, Eraser, FolderOpen, Minus, Plus } from "lucide-react";
import { Button, DialRing, Empty, Heading, Segmented, Tooltip, spring, springSoft } from "./ui";
import { useNow } from "./Chrome";
import { findMenuOfTask, useAppStore, useInstanceT, useT } from "../store/useAppStore";
import { highlightLog, type Segment } from "../utils/logHighlighter";
import { App } from "../../bindings/dacapo/backend/app";
import { cn } from "../utils/cn";

type ListKey = "waiting" | "stopped";

const COLS = "grid-cols-[64px_54px_112px_minmax(0,1fr)] max-[1300px]:grid-cols-[58px_48px_80px_minmax(0,1fr)] max-[1100px]:grid-cols-[58px_48px_minmax(0,1fr)]";

/* ---------------- queue progress ---------------- */
function ProgressLine({ total, done, active }: { total: number; done: number; active: boolean }) {
  const progress = total ? Math.min(1, done / total) : 0;
  return (
    <div className="mt-4 h-[2px] w-full overflow-hidden rounded-full bg-surface-3/80">
      <motion.div
        className="bg-star h-full origin-left rounded-full"
        initial={false}
        animate={{ width: `${Math.max(progress, active ? 0.025 : 0) * 100}%` }}
        transition={springSoft}
      />
    </div>
  );
}

/* ---------------- hero: the current run ---------------- */
function Hero({ instanceName }: { instanceName: string }) {
  const t = useT();
  const it = useInstanceT(instanceName);
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instanceName));
  const queue = useAppStore((s) => s.queues[instanceName]);
  const state = useAppStore((s) => s.states[instanceName] ?? "idle");
  const stats = useAppStore((s) => s.runStats[instanceName]);
  const now = useNow(1000);
  const running = state === "running";
  const done = state === "done";

  const nameOf = (task?: string | null) => {
    if (!task || !inst) return "";
    const menu = findMenuOfTask(inst.layout, task);
    return menu ? it.taskName(menu, task) : task;
  };
  const task = queue?.running ?? null;
  const nextTask = queue?.waiting[0];
  const total = stats?.total || (queue ? queue.waiting.length + queue.stopped.length : 0);
  const finished = stats?.done ?? 0;
  const elapsed = stats && (running || done) ? Math.max(0, Math.floor((now - stats.startedAt) / 1000)) : 0;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const headline = task ? nameOf(task) : done ? t("state.done") : t("home.noRunning");
  const sub = task ? (nextTask ? `${t("home.next")} — ${nameOf(nextTask)}` : "") : done ? t("home.doneHint") : t("home.idleHint");

  const stats3 = [
    { k: t("home.elapsed"), v: `${mm}:${ss}` },
    { k: t("home.progress"), v: `${finished}/${total}` },
    { k: t("home.waiting"), v: String(queue?.waiting.length ?? 0) },
  ];

  return (
    <section className={cn("hero-panel edge-star relative shrink-0 overflow-hidden rounded-[18px] shadow-sm", running && "edge-live")}>
      <div className="relative grid min-h-[132px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-6 px-6 py-5 max-[1300px]:gap-4 max-[1300px]:px-5">
        <DialRing size={88} progress={total ? finished / total : 0} active={running} done={done} />
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10.5px] font-medium text-fg-3">
            <span className={cn("h-1.5 w-1.5 rounded-full", running ? "bg-accent shadow-[0_0_0_3px_var(--accent-soft)]" : "bg-fg-3/40")} />
            {t("home.running")}
          </div>
          <div className="relative mt-1.5 h-[32px] overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.h2
                key={headline}
                initial={{ y: 16, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -14, opacity: 0 }}
                transition={springSoft}
                className={cn("truncate text-[24px] font-semibold leading-8 tracking-[-0.025em] max-[1300px]:text-[21px]", task ? "text-fg" : "text-fg-2")}
              >
                {headline}
              </motion.h2>
            </AnimatePresence>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={sub} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="mt-1 truncate text-[12px] text-fg-3">
              {sub || " "}
            </motion.p>
          </AnimatePresence>
          {total > 0 && <ProgressLine total={total} done={finished} active={running} />}
        </div>
        <dl className="flex items-stretch self-center">
          {stats3.map((x, i) => (
            <div key={x.k} className={cn("flex min-w-[78px] flex-col items-end justify-center px-5 max-[1300px]:min-w-[66px] max-[1300px]:px-3", i > 0 && "border-l border-line")}>
              <dd className="text-[23px] font-medium leading-none tracking-[-0.035em] tabular-nums text-fg">{x.v}</dd>
              <dt className="mt-2 text-[10.5px] text-fg-3">{x.k}</dt>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ---------------- queue rows ---------------- */
function TaskRow({ instanceName, task, index, kind, overlay, dragging }: { instanceName: string; task: string; index: number; kind: ListKey; overlay?: boolean; dragging?: boolean }) {
  const t = useT();
  const it = useInstanceT(instanceName);
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instanceName));
  const toggleTask = useAppStore((s) => s.toggleTask);
  const setTab = useAppStore((s) => s.setTab);
  const menu = inst ? findMenuOfTask(inst.layout, task) : undefined;
  const label = menu ? it.taskName(menu, task) : task;
  const waiting = kind === "waiting";

  return (
    <motion.div
      layoutId={overlay ? undefined : `task-${instanceName}-${task}`}
      layout={overlay ? false : "position"}
      transition={springSoft}
      className={cn(
        "group relative flex h-[38px] items-center gap-2.5 bg-surface pl-3.5 pr-2 transition-colors hover:bg-surface-2/45",
        overlay && "rounded-[12px] shadow-lg ring-1 ring-accent/25",
        dragging && "opacity-0",
      )}
    >
      <span className={cn("w-5 shrink-0 font-mono text-[10px] tabular-nums", waiting ? "text-fg-3" : "text-fg-3/50")}>{String(index + 1).padStart(2, "0")}</span>
      <span className={cn("min-w-0 flex-1 truncate text-[13px] transition-colors duration-200", waiting ? "text-fg" : "text-fg-3")}>{label}</span>
      <Tooltip label={waiting ? t("home.toStopped") : t("home.toWaiting")} side="left">
        <motion.button
          whileTap={{ scale: 0.8 }}
          transition={spring}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => toggleTask(instanceName, task)}
          className="flex h-[20px] w-[20px] items-center justify-center rounded-full border border-line-strong text-fg-3 opacity-0 outline-none transition-[opacity,background-color,border-color,color] duration-200 hover:border-accent hover:bg-accent hover:text-white group-hover:opacity-100"
        >
          {waiting ? <Minus size={10} strokeWidth={2.6} /> : <Plus size={10} strokeWidth={2.6} />}
        </motion.button>
      </Tooltip>
      <Tooltip label={t("home.gotoTask")} side="left">
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setTab(instanceName, task)}
          className="flex h-6 w-6 items-center justify-center rounded-md text-fg-3 opacity-0 outline-none transition-[opacity,background-color,color] duration-200 hover:bg-surface-3 hover:text-fg group-hover:opacity-100"
        >
          <ChevronRight size={14} />
        </button>
      </Tooltip>
      <span className="pointer-events-none absolute bottom-0 left-[46px] right-3 h-px bg-line" />
    </motion.div>
  );
}

function SortableRow({ instanceName, task, index, kind }: { instanceName: string; task: string; index: number; kind: ListKey }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} {...attributes} {...listeners} className="outline-none">
      <TaskRow instanceName={instanceName} task={task} index={index} kind={kind} dragging={isDragging} />
    </div>
  );
}

function QueueSection({ id, title, items, instanceName, emptyText, action, className }: { id: ListKey; title: string; items: string[]; instanceName: string; emptyText: string; action: React.ReactNode; className?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section className={cn("flex min-h-0 flex-col", className)}>
      <Heading
        title={title}
        meta={
          <motion.span key={items.length} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring} className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-fg-3">
            {items.length}
          </motion.span>
        }
        action={action}
      />
      <div
        ref={setNodeRef}
        className={cn("scroll-area min-h-0 flex-1 overflow-y-auto rounded-[14px] bg-surface shadow-sm transition-shadow duration-300", isOver && "shadow-[0_0_0_2px_var(--accent-ring)]")}
      >
        <SortableContext id={id} items={items} strategy={verticalListSortingStrategy}>
          {items.map((task, i) => (
            <SortableRow key={task} instanceName={instanceName} task={task} index={i} kind={id} />
          ))}
        </SortableContext>
        {items.length === 0 && <Empty text={emptyText} />}
      </div>
    </section>
  );
}

function Queues({ instanceName }: { instanceName: string }) {
  const t = useT();
  const queue = useAppStore((s) => s.queues[instanceName]);
  const updateQueue = useAppStore((s) => s.updateQueue);
  const moveAll = useAppStore((s) => s.moveAll);
  const [lists, setLists] = useState<Record<ListKey, string[]>>({ waiting: queue?.waiting ?? [], stopped: queue?.stopped ?? [] });
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    setLists({ waiting: queue?.waiting ?? [], stopped: queue?.stopped ?? [] });
  }, [queue?.waiting, queue?.stopped]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const findContainer = (id: string): ListKey | undefined => {
    if (id === "waiting" || id === "stopped") return id;
    if (lists.waiting.includes(id)) return "waiting";
    if (lists.stopped.includes(id)) return "stopped";
    return undefined;
  };
  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragOver = (e: DragOverEvent) => {
    const { active, over } = e;
    if (!over) return;
    const from = findContainer(String(active.id));
    const to = findContainer(String(over.id));
    if (!from || !to || from === to) return;
    setLists((prev) => {
      const id = String(active.id);
      const toItems = [...prev[to]];
      const overIndex = toItems.indexOf(String(over.id));
      toItems.splice(overIndex >= 0 ? overIndex : toItems.length, 0, id);
      return { ...prev, [from]: prev[from].filter((x) => x !== id), [to]: toItems };
    });
  };
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    setActiveId(null);
    let next = lists;
    if (over) {
      const from = findContainer(String(active.id));
      const to = findContainer(String(over.id));
      if (from && to && from === to && active.id !== over.id) {
        const l = lists[from];
        next = { ...lists, [from]: arrayMove(l, l.indexOf(String(active.id)), l.indexOf(String(over.id))) };
        setLists(next);
      }
    }
    updateQueue(instanceName, { waiting: next.waiting, stopped: next.stopped });
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <LayoutGroup id={`queues-${instanceName}`}>
        <div className="flex h-full min-h-0 flex-col gap-4">
          <QueueSection
            id="waiting"
            title={t("home.waiting")}
            items={lists.waiting}
            instanceName={instanceName}
            emptyText={t("home.emptyWaiting")}
            className="flex-[3]"
            action={
              <Button size="sm" variant="ghost" disabled={!lists.waiting.length} onClick={() => moveAll(instanceName, "stopped")}>
                {t("home.moveAllDown")}
              </Button>
            }
          />
          <QueueSection
            id="stopped"
            title={t("home.stopped")}
            items={lists.stopped}
            instanceName={instanceName}
            emptyText={t("home.emptyStopped")}
            className="flex-[2]"
            action={
              <Button size="sm" variant="ghost" disabled={!lists.stopped.length} onClick={() => moveAll(instanceName, "waiting")}>
                {t("home.moveAllUp")}
              </Button>
            }
          />
        </div>
      </LayoutGroup>
      <DragOverlay dropAnimation={{ duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}>
        {activeId ? <TaskRow instanceName={instanceName} task={activeId} index={Math.max(0, lists.waiting.indexOf(activeId))} kind={findContainer(activeId) ?? "waiting"} overlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}

/* ---------------- console: aligned columns ---------------- */
type LogFilter = "all" | "warn" | "error";

const LINE = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2}:\d{2})\.\d{3} \| (\w+)\s*\| (.+?) - (.*)$/;

function parseLog(text: string) {
  const m = text.match(LINE);
  if (!m) return { parsed: false, time: "", level: "", source: "", msg: text };
  return { parsed: true, time: m[1], level: m[2], source: m[3], msg: m[4] };
}

const levelClass = (level: string) => {
  switch (level) {
    case "INFO":
      return "log-level-info";
    case "DEBUG":
      return "log-level-debug";
    case "WARNING":
      return "log-level-warning";
    case "ERROR":
    case "CRITICAL":
      return "log-level-error";
    case "SUCCESS":
      return "log-level-success";
    default:
      return "text-fg-3";
  }
};

const renderSegs = (segs: Segment[]) =>
  segs.map((s, i) =>
    s.isLink ? (
      <a key={i} href={s.text} target="_blank" rel="noreferrer" className={s.className}>
        {s.text}
      </a>
    ) : (
      <span key={i} className={s.className}>
        {s.text}
      </span>
    ),
  );

function LogConsole({ instanceName }: { instanceName: string }) {
  const t = useT();
  const logs = useAppStore((s) => s.logs[instanceName] ?? []);
  const clearLog = useAppStore((s) => s.clearLog);
  const toast = useAppStore((s) => s.toast);
  const instance = useAppStore((s) => s.instances.find((item) => item.name === instanceName));
  const openLog = async () => {
    const workDir = String(instance?.layout.Project?.General?._Base?.work_dir?.value ?? ".");
    const logPath = String(instance?.layout.Project?.General?._Base?.log_path?.value ?? "logs");
    try {
      await App.OpenFileExplorer(workDir, logPath, instanceName);
    } catch {
      toast("info", t("app.browseDesktop"));
    }
  };
  const [filter, setFilter] = useState<LogFilter>("all");
  const [follow, setFollow] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  const rows = useMemo(() => {
    const parsed = logs.map((l) => ({ id: l.id, ...parseLog(l.text) }));
    const keep = parsed.filter((r) => {
      if (filter === "all") return true;
      if (filter === "warn") return /^(WARNING|ERROR|CRITICAL)$/.test(r.level);
      return /^(ERROR|CRITICAL)$/.test(r.level);
    });
    return keep.map((r) => ({ ...r, segs: highlightLog(r.msg) }));
  }, [logs, filter]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !follow) return;
    el.scrollTo({ top: el.scrollHeight, behavior: first.current ? "auto" : "smooth" });
    first.current = false;
  }, [rows.length, follow]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    if (atBottom !== follow) setFollow(atBottom);
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <Heading
        title={t("home.logs")}
        meta={<span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-fg-3">{logs.length}</span>}
        action={
          <div className="flex items-center gap-1.5">
            <Segmented<LogFilter>
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: t("home.all") },
                { value: "warn", label: t("home.warn") },
                { value: "error", label: t("home.error") },
              ]}
            />
            <Tooltip label={t("home.clearLog")} side="bottom">
              <Button size="icon-sm" variant="ghost" onClick={() => clearLog(instanceName)}>
                <Eraser size={14} />
              </Button>
            </Tooltip>
            <Tooltip label={t("home.openLog")} side="bottom">
              <Button size="icon-sm" variant="ghost" onClick={openLog}>
                <FolderOpen size={14} />
              </Button>
            </Tooltip>
          </div>
        }
      />
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[15px] bg-console text-console-fg shadow-console">
        <div ref={ref} onScroll={onScroll} className="scroll-area selectable h-full overflow-y-auto font-mono">
          <div className={cn("sticky top-0 z-10 grid gap-x-3 border-b border-console-line bg-console/95 px-4 py-2.5 font-sans text-[9.5px] font-medium tracking-[0.08em] text-console-fg-3 backdrop-blur-md", COLS)}>
            <span>{t("home.colTime")}</span>
            <span>{t("home.colLevel")}</span>
            <span className="max-[1100px]:hidden">{t("home.colSource")}</span>
            <span>{t("home.colMessage")}</span>
          </div>
          <div className="py-1.5">
            {rows.length === 0 && (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 font-sans text-[12px] text-console-fg-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-console-line"><span className="h-1.5 w-1.5 rounded-full bg-console-fg-3/60" /></span>
                {t("home.noLogs")}
              </div>
            )}
            {rows.map((r) =>
              r.parsed ? (
                <div key={r.id} className={cn("log-line grid items-baseline gap-x-3 px-4 py-[4px] text-[11.5px] leading-[1.6] transition-colors hover:bg-white/[0.025]", COLS)}>
                  <span className="tabular-nums text-console-fg-3">{r.time}</span>
                  <span className={cn("text-[10px] font-semibold tracking-wider", levelClass(r.level))}>{r.level}</span>
                  <span className="truncate text-console-fg-3 max-[1100px]:hidden" title={r.source}>
                    {r.source}
                  </span>
                  <span className="min-w-0 whitespace-pre-wrap break-words text-console-fg-2">{renderSegs(r.segs)}</span>
                </div>
              ) : (
                <div key={r.id} className="log-line whitespace-pre-wrap break-words px-4 py-[4px] text-[11.5px] leading-[1.6] text-console-fg-3">
                  {renderSegs(r.segs)}
                </div>
              ),
            )}
          </div>
        </div>
        <AnimatePresence>
          {!follow && (
            <motion.button
              initial={{ opacity: 0, y: 12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.9 }}
              transition={spring}
              whileTap={{ scale: 0.95 }}
              onClick={() => setFollow(true)}
              className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[12px] font-medium text-ink-fg shadow-md outline-none"
            >
              <ArrowDown size={13} />
              {t("home.autoScroll")}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

export function HomePage({ instanceName }: { instanceName: string }) {
  return (
    <div className="flex h-full flex-col gap-5 px-5 pb-5 pt-5">
      <Hero instanceName={instanceName} />
      <div className="flex min-h-0 flex-1 gap-5">
        <div className="flex w-[300px] shrink-0 flex-col max-[1300px]:w-[276px]">
          <Queues instanceName={instanceName} />
        </div>
        <LogConsole instanceName={instanceName} />
      </div>
    </div>
  );
}



