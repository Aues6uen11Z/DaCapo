import { useMemo } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Play, Plus, Square } from "lucide-react";
import { Button, Chip, Monogram, Star, springSoft } from "./ui";
import { useNow } from "./Chrome";
import { useAppStore, useT } from "../store/useAppStore";
import { cn } from "../utils/cn";
import type { InstanceData } from "../types";

const LINE = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2}:\d{2})\.\d{3} \| (\w+)\s*\| (.+?) - (.*)$/;

function MiniProgress({ total, done, active }: { total: number; done: number; active: boolean }) {
  const progress = total ? Math.min(1, done / total) : 0;
  return (
    <span className="h-[2px] min-w-0 flex-1 overflow-hidden rounded-full bg-surface-3">
      <motion.span className="bg-star block h-full rounded-full" initial={false} animate={{ width: `${Math.max(progress, active ? 0.025 : 0) * 100}%` }} transition={springSoft} />
    </span>
  );
}

function InstanceCard({ inst, delay }: { inst: InstanceData; delay: number }) {
  const t = useT();
  const state = useAppStore((s) => s.states[inst.name] ?? "idle");
  const queue = useAppStore((s) => s.queues[inst.name]);
  const stats = useAppStore((s) => s.runStats[inst.name]);
  const setActive = useAppStore((s) => s.setActiveInstance);
  const startInstance = useAppStore((s) => s.startInstance);
  const stopInstance = useAppStore((s) => s.stopInstance);
  const it = useTaskNames(inst.name);
  const now = useNow(1000);

  const running = state === "running";
  const done = state === "done";
  const task = queue?.running ?? null;
  const total = stats?.total || (queue ? queue.waiting.length + queue.stopped.length : 0);
  const finished = stats?.done ?? 0;
  const elapsed = stats && (running || done) ? Math.max(0, Math.floor((now - stats.startedAt) / 1000)) : 0;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springSoft, delay }}
      whileTap={{ scale: 0.99 }}
      onClick={() => setActive(inst.name)}
      className={cn("group relative flex cursor-pointer flex-col rounded-[16px] bg-surface p-4 shadow-sm outline-none transition-shadow hover:shadow-md", running && "edge-star")}
    >
      <div className="flex items-center gap-2.5">
        <Monogram name={inst.name} active={running || done} size={27} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-fg">{inst.name}</div>
          <div className="truncate text-[10.5px] text-fg-3">{inst.template}</div>
        </div>
        <Chip tone={running ? "run" : done ? "fine" : "neutral"}>
          {running && <Star size={7} twinkle />}
          {t(`state.${state}`)}
        </Chip>
      </div>

      <div className="relative mt-3 flex h-[26px] items-center gap-2 overflow-hidden">
        <motion.span
          key={task ?? `s-${state}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className={cn("min-w-0 truncate", task ? "text-[14px] font-semibold tracking-[-0.01em] text-fg" : "text-[12.5px] text-fg-3")}
        >
          {task ? it(task) : done ? t("home.doneHint") : t("home.idleIdle")}
        </motion.span>
      </div>

      <div className="mt-2 flex items-center gap-3">
        <MiniProgress total={total} done={finished} active={running} />
        <span className="numeral text-[15px] tabular-nums text-fg-2">
          {finished}
          <span className="text-fg-3">/{total}</span>
        </span>
        <span className="ml-auto text-[10.5px] tabular-nums text-fg-3">
          {running || done ? `${mm}:${ss}` : "\u00a0"}
        </span>
      </div>

      <div className="mt-3 flex items-center gap-3 border-t border-line pt-2.5 text-[11px] text-fg-3">
        <span>
          {t("home.waiting")} <span className="numeral text-[13px] text-fg-2">{queue?.waiting.length ?? 0}</span>
        </span>
        <span>
          {t("home.stopped")} <span className="numeral text-[13px] text-fg-2">{queue?.stopped.length ?? 0}</span>
        </span>
        <span className="flex-1" />
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={(e) => {
            stop(e);
            if (running) stopInstance(inst.name); else startInstance(inst.name);
          }}
        >
          {running ? <Square size={11} fill="currentColor" /> : <Play size={12} fill="currentColor" className="text-accent" />}
        </Button>
        <span className="flex items-center gap-0.5 text-fg-3 opacity-0 transition-opacity group-hover:opacity-100">
          {t("home.open")} <ChevronRight size={12} />
        </span>
      </div>
    </motion.div>
  );
}

/* translated task name for a global (instance-agnostic) row */
function useTaskNames(instanceName: string) {
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instanceName));
  const lang = String(inst?.layout.Project?.General?._Base?.language?.value ?? "中文");
  const dict = inst?.i18n?.[lang] ?? {};
  return (task: string) => {
    const entry = Object.entries(dict).find(([, v]) => v?.tasks && task in v.tasks);
    return entry?.[1]?.tasks?.[task]?.name ?? task;
  };
}

function ActivityFeed() {
  const t = useT();
  const logs = useAppStore((s) => s.logs);
  const instances = useAppStore((s) => s.instances);

  const rows = useMemo(() => {
    const all: { id: number; inst: string; text: string }[] = [];
    for (const inst of instances) for (const line of logs[inst.name] ?? []) all.push({ id: line.id, inst: inst.name, text: line.text });
    all.sort((a, b) => b.id - a.id);
    return all.slice(0, 40).map((r) => {
      const m = r.text.match(LINE);
      return {
        ...r,
        level: m?.[2] ?? "",
        msg: m ? m[4] : r.text,
      };
    });
  }, [logs, instances]);

  return (
    <section className="hidden min-h-0 w-[336px] shrink-0 flex-col min-[1180px]:flex">
      <div className="mb-2 flex h-6 items-center gap-2 px-1">
        <h3 className="text-[13px] font-semibold tracking-wide text-fg">{t("app.activity")}</h3>
        <span className="numeral text-[15px] leading-none tabular-nums text-fg-3">{rows.length}</span>
        <span className="flex-1" />
        <span className="text-[10.5px] text-fg-3">{t("app.overviewSub")}</span>
      </div>
      <div className="scroll-area min-h-0 flex-1 overflow-y-auto rounded-[14px] bg-surface shadow-sm">
        {rows.length === 0 && <div className="flex h-32 items-center justify-center text-[12px] text-fg-3">{t("app.noActivity")}</div>}
        {rows.map((r) => {
          const warn = /^(WARNING|ERROR|CRITICAL|SUCCESS)$/.test(r.level);
          return (
            <div key={r.id} className="log-line flex items-baseline gap-2 border-b border-line/70 px-3.5 py-[5px] last:border-b-0">
              <span className="w-[52px] shrink-0 truncate rounded bg-surface-3/80 px-1.5 py-px text-center text-[9.5px] font-medium text-fg-3">{r.inst}</span>
              <span className={cn("min-w-0 flex-1 truncate font-mono text-[11px] leading-[1.6]", /^(ERROR|CRITICAL)$/.test(r.level) ? "text-danger" : warn ? "text-fg-2" : "text-fg-3")} title={r.msg}>
                {r.msg}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function CreateCard() {
  const t = useT();
  const openSettings = useAppStore((s) => s.openSettings);
  const instances = useAppStore((s) => s.instances);
  return (
    <motion.button
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...springSoft, delay: instances.length * 0.05 }}
      whileTap={{ scale: 0.99 }}
      onClick={() => openSettings("instance")}
      className="flex min-h-[148px] flex-col items-center justify-center gap-3 rounded-[14px] border border-dashed border-line-strong text-fg-3 outline-none transition-[border-color,color] duration-300 hover:border-accent/50 hover:text-fg-2"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line-strong">
        <Plus size={16} />
      </span>
      <span className="text-[12px]">{t("settings.createNew")}</span>
    </motion.button>
  );
}

export function OverviewPage() {
  const t = useT();
  const instances = useAppStore((s) => s.instances);
  const states = useAppStore((s) => s.states);
  const queues = useAppStore((s) => s.queues);
  const running = instances.filter((i) => states[i.name] === "running").length;
  const waiting = instances.reduce((n, i) => n + (queues[i.name]?.waiting.length ?? 0), 0);

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="mx-auto flex h-full max-w-[1120px] flex-col gap-5 px-7 pb-6 pt-6">
        <div className="flex items-end justify-between px-1">
          <div>
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight text-fg">{t("app.overview")}</h1>
            <div className="mt-3 h-px w-9 bg-line-strong" />
          </div>
          <div className="flex items-center gap-5 text-[11.5px] text-fg-3">
            <span>
              {t("app.instances")} <span className="numeral text-[15px] text-fg-2">{instances.length}</span>
            </span>
            <span className="h-3 w-px bg-line-strong" />
            <span className="flex items-center gap-1.5">
              <Star size={8} twinkle={running > 0} className={running ? "" : "opacity-40"} />
              {t("app.runningState")} <span className="numeral text-[15px] text-fg-2">{running}</span>
            </span>
            <span className="h-3 w-px bg-line-strong" />
            <span>
              {t("home.waiting")} <span className="numeral text-[15px] text-fg-2">{waiting}</span>
            </span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 gap-5">
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-1 gap-4 min-[720px]:grid-cols-2 xl:grid-cols-3">
            {instances.map((inst, i) => (
              <InstanceCard key={inst.name} inst={inst} delay={i * 0.05} />
            ))}
            <CreateCard />
          </div>
          <ActivityFeed />
        </div>
      </div>
    </div>
  );
}

