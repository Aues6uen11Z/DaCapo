import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type Modifier,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Play, Plus, Settings, Square } from "lucide-react";
import { useApp, useT } from "@/store/app";
import { platform } from "@/lib/platform";
import { InstanceGlyph } from "./brand";
import { Spinner, Tooltip, spring } from "./ui";
import { cn } from "@/utils/cn";

const lockX: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function RailTile({ name }: { name: string }) {
  const t = useT();
  const active = useApp((s) => s.active === name);
  const ready = useApp((s) => !!s.ready[name]);
  const state = useApp((s) => s.states[name]);
  const setActive = useApp((s) => s.setActive);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: name });

  const stateLabel = state === "running" ? t("state.running") : state === "updating" ? t("state.updating") : state === "failed" ? t("state.failed") : ready ? t("state.pending") : t("state.notReady");

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined }}
      className="relative px-1.5 max-[700px]:px-1"
    >
      <Tooltip label={`${name} · ${stateLabel}`} side="right">
        <motion.button
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          aria-label={`${name} · ${stateLabel}`}
          aria-current={active ? "true" : undefined}
          onClick={() => setActive(name)}
          whileTap={{ scale: 0.95 }}
          transition={spring}
          className={cn(
            "rail-tile focus-ring group relative flex w-full touch-none flex-col items-center gap-1 rounded-[10px] px-0.5 py-1.5 transition-colors duration-150",
            active ? "text-fg" : ready ? "text-fg-2 hover:text-fg" : "text-fg-3 hover:text-fg-2",
            isDragging && "bg-surface-solid shadow-pop",
          )}
        >
          {active && <motion.span layoutId="rail-selection" transition={spring} className="absolute -left-1.5 top-3 h-5 w-[3px] rounded-r-full bg-fg max-[700px]:-left-1" />}
          <InstanceGlyph ready={ready} state={state} className={cn("rail-tile-glyph rounded-[10px] transition-[background-color,box-shadow,transform] duration-200 ease-out", active ? "bg-accent-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_22%,transparent)]" : "group-hover:bg-bg-2/70 group-hover:-translate-y-px")} />
          <span className={cn("w-full truncate text-center text-[12px] leading-[15px] tracking-[-0.01em]", active ? "font-semibold" : "font-medium")}>{name}</span>
        </motion.button>
      </Tooltip>
    </div>
  );
}

export function Rail() {
  const t = useT();
  const order = useApp((s) => s.order);
  const reorder = useApp((s) => s.reorderInstances);
  const running = useApp((s) => s.schedulerRunning);
  const busy = useApp((s) => !s.schedulerRunning && Object.values(s.states).some((x) => x === "running"));
  const demo = useApp((s) => s.backend?.mode === "demo");
  const toggle = useApp((s) => s.toggleScheduler);
  const openSettings = useApp((s) => s.openSettings);
  const [pending, setPending] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = order.indexOf(String(e.active.id));
    const to = order.indexOf(String(e.over.id));
    if (from >= 0 && to >= 0) void reorder(arrayMove(order, from, to));
  };

  const onToggle = async () => {
    setPending(true);
    try { await toggle(); }
    finally { setPending(false); }
  };
  const schedulerLabel = busy ? t("rail.busy") : t(running ? "rail.stopScheduler" : "rail.startScheduler");
  // The rail runs to the top of the frameless window; on macOS the native
  // traffic lights sit over it (19-79px from the left on macOS 26), so the rail
  // is widened and the tiles start below them.
  const os = platform();
  const mac = os === "mac";
  const windows = os === "windows";
  const topPad = mac ? "calc(var(--traffic-lights-bottom) + 10px)" : "10px";

  return (
    <aside aria-label={t("workspace.instances")} data-live={running} className={cn("rail-live relative z-10 flex h-full w-[72px] shrink-0 flex-col border-r border-line bg-rail max-[700px]:w-[60px]", mac && "min-[701px]:w-[88px]")}>
      <div
        aria-hidden="true"
        className={cn("title-bar-drag z-[2]", windows ? "relative shrink-0" : "absolute inset-x-0 top-0")}
        style={{ height: windows ? "var(--windows-title-height)" : topPad }}
      />
      <div className="scroll-quiet relative z-[1] flex-1 overflow-y-auto overflow-x-hidden pb-2" style={{ paddingTop: topPad }}>
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[lockX]} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <div className="rail-tile-list flex flex-col gap-0.5">
              {order.map((name) => <RailTile key={name} name={name} />)}
            </div>
          </SortableContext>
        </DndContext>
        <div className="mt-1.5 flex justify-center">
          <Tooltip label={t("settings.createNew")} side="right">
            <motion.button
              type="button"
              aria-label={t("settings.createNew")}
              whileTap={{ scale: 0.92 }}
              transition={spring}
              onClick={() => openSettings("instance", true)}
              className="focus-ring grid size-8 place-items-center rounded-[9px] text-fg-3 transition-colors hover:bg-bg-2 hover:text-fg"
            >
              <Plus size={16} strokeWidth={1.75} />
            </motion.button>
          </Tooltip>
        </div>
      </div>

      {/* Two tactile circular discs at the foot of the rail, echoing the original DaCapo controls. */}
      <div className="relative z-[1] flex flex-col items-center gap-2.5 pb-3.5 pt-2">
        {demo && (
          <Tooltip label={t("settings.demoDesc")} side="right">
            <span className="demo-tag rounded-full border border-line bg-surface-2 px-2 py-px text-[10px] font-medium text-fg-3">{t("rail.demo")}</span>
          </Tooltip>
        )}
        <Tooltip label={schedulerLabel} side="right">
          <motion.button
            type="button" data-scheduler aria-label={schedulerLabel} title={schedulerLabel}
            disabled={pending || busy || !order.length} onClick={onToggle}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.92, y: 0 }} transition={spring}
            className={cn(
              "btn-raised focus-ring group relative grid size-10 place-items-center rounded-full text-fg transition-colors duration-150 hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-surface-solid",
              running ? "live-ring" : !busy && order.length > 0 && "idle-pulse",
            )}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={pending ? "wait" : running ? "stop" : "play"} className="flex" initial={{ opacity: 0, scale: 0.78, rotate: -10 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: 0.78 }} transition={{ duration: 0.14 }}>
                {pending ? <Spinner className="size-4" /> : running
                  ? <Square size={11.5} fill="currentColor" strokeWidth={0} />
                  : <Play size={14.5} fill="currentColor" strokeWidth={0} className="translate-x-[1px] transition-transform duration-200 group-hover:translate-x-[2px]" />}
              </motion.span>
            </AnimatePresence>
          </motion.button>
        </Tooltip>
        <Tooltip label={t("rail.settings")} side="right">
          <motion.button
            type="button"
            data-settings-trigger
            aria-label={t("rail.settings")}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.92, y: 0 }}
            transition={spring}
            onClick={() => openSettings()}
            className="btn-raised focus-ring group grid size-10 place-items-center rounded-full text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Settings size={17.5} strokeWidth={1.75} className="transition-transform duration-300 ease-out group-hover:rotate-45" />
          </motion.button>
        </Tooltip>
      </div>
    </aside>
  );
}
