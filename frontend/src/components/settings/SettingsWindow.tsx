import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Boxes, CalendarClock, Info, Search, Settings2, SlidersHorizontal, X } from "lucide-react";
import { useApp, useT, type SettingsSection } from "@/store/app";
import { IconButton, spring } from "../ui";
import { CreatePane, InstancesPane } from "./InstancesPane";
import { AboutPane, GeneralPane, NotificationPane, SchedulerPane } from "./OtherPanes";
import { cn } from "@/utils/cn";

const SECTIONS: { id: SettingsSection; icon: ReactNode; keywords: string[] }[] = [
  { id: "instance", icon: <Boxes size={16} strokeWidth={1.65} />, keywords: ["createNew", "templates", "selectAll"] },
  { id: "scheduler", icon: <CalendarClock size={16} strokeWidth={1.65} />, keywords: ["schedulerShortcut", "stopForegroundShortcut", "runOnStartup", "autoStart", "maxConcurrent", "autoAction"] },
  { id: "notification", icon: <Bell size={16} strokeWidth={1.65} />, keywords: ["serverChan", "serverChanPlaceholder"] },
  { id: "general", icon: <SlidersHorizontal size={16} strokeWidth={1.65} />, keywords: ["appearance", "language", "motion", "light", "dark", "closeWindow", "log", "network", "listenRange", "accessToken", "connectAgent", "copyAgentPrompt", "agentAdvanced", "agentPrompt"] },
  { id: "about", icon: <Info size={16} strokeWidth={1.65} />, keywords: ["version", "checkUpdates", "license"] },
];

export function SettingsWindow() {
  const t = useT();
  const open = useApp((s) => s.settingsOpen);
  const close = useApp((s) => s.closeSettings);
  const section = useApp((s) => s.settingsSection);
  const setSection = useApp((s) => s.setSection);
  const createOpen = useApp((s) => s.createOpen);
  const updateOpen = useApp((s) => Boolean(s.update.phase));
  const backend = useApp((s) => s.backend);
  const toast = useApp((s) => s.toast);
  const [q, setQ] = useState("");
  const [templates, setTemplates] = useState<string[]>([]);
  const content = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const resetContent = useCallback((node: HTMLDivElement | null) => {
    if (node && content.current) content.current.scrollTop = 0;
  }, []);

  const reloadTemplates = useCallback(async () => {
    if (!backend) return;
    try { setTemplates(await backend.fetchTemplates()); }
    catch (e) { toast("error", useApp.getState().t("errors.loadTemplates"), e instanceof Error ? e.message : String(e)); }
  }, [backend, toast]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !useApp.getState().update.phase && !useApp.getState().closePrompt) close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      requestAnimationFrame(() => {
        if (useApp.getState().settingsOpen) return;
        const target = previous && previous !== document.body && previous.isConnected ? previous : document.querySelector<HTMLElement>("[data-settings-trigger]");
        target?.focus({ preventScroll: true });
      });
    };
  }, [open, close]);
  useEffect(() => { if (open) { setQ(""); void reloadTemplates(); } }, [open, reloadTemplates]);

  const visible = SECTIONS.filter((s) => {
    if (!q.trim()) return true;
    const hay = [s.id, ...[s.id, `${s.id}Desc`, ...s.keywords].map((key) => t(`settings.${key}`)), s.id === "scheduler" ? "cron" : ""].join(" ").toLowerCase();
    return hay.includes(q.trim().toLowerCase());
  });
  const paneKey = section === "instance" && createOpen ? "create" : section;
  const select = (next: SettingsSection) => { setSection(next); setQ(""); };

  return (
    <AnimatePresence>
      {open && (
        <motion.div inert={updateOpen} className="fixed inset-0 z-[100] flex items-center justify-center p-5 max-[650px]:p-2.5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.14 } }}>
          <div className="absolute inset-0 bg-[#1a1524]/24 backdrop-blur-[5px] dark:bg-black/50" onClick={close} />
          <motion.div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-window-title"
            tabIndex={-1}
            className="relative flex h-[min(680px,100%)] w-full max-w-[880px] flex-col overflow-hidden rounded-[17px] border border-line-strong bg-elevated shadow-pop outline-none"
            initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.985, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 420, damping: 34, mass: 0.9 }}
          >
            <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-chrome px-4">
              <Settings2 size={16} strokeWidth={1.7} className="text-fg-3" />
              <h2 className="flex-1 text-[14px] font-semibold" id="settings-window-title">{t("settings.title")}</h2>
              <IconButton tip={t("workspace.close")} onClick={close}><X size={16} strokeWidth={1.75} /></IconButton>
            </header>
            <div className="flex min-h-0 flex-1">
            <aside className="flex w-[188px] shrink-0 flex-col border-r border-line bg-nav p-3.5 max-[620px]:w-[54px] max-[620px]:px-2.5">
              <div className="field mb-4 flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface-solid px-2.5 max-[620px]:hidden">
                <Search size={14} className="shrink-0 text-fg-3" />
                <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("settings.search")} placeholder={t("settings.search")} className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-fg-3" onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && visible[0]) select(visible[0].id); }} />
                {q && <button type="button" aria-label={t("workspace.close")} onClick={() => setQ("")} className="focus-ring rounded text-fg-3 hover:text-fg"><X size={13} /></button>}
              </div>
              <nav aria-label={t("settings.title")} className="flex flex-col gap-1">
                {visible.map((s) => {
                  const sel = section === s.id;
                  return (
                    <button key={s.id} type="button" aria-current={sel ? "page" : undefined} aria-label={t(`settings.${s.id}`)} title={t(`settings.${s.id}`)} onClick={() => select(s.id)} className={cn("focus-ring relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors max-[620px]:justify-center max-[620px]:px-0", sel ? "font-semibold text-fg" : "text-fg-2 hover:bg-bg-2/70 hover:text-fg")}>
                      {sel && <motion.span layoutId="settings-pill" className="absolute inset-0 rounded-lg bg-bg-2 bg-linear-to-r from-accent/[0.08] to-transparent" transition={spring} />}
                      <span className={cn("relative shrink-0 transition-colors duration-200", sel && "text-accent-strong")}>{s.icon}</span>
                      <span className="relative truncate max-[620px]:hidden">{t(`settings.${s.id}`)}</span>
                    </button>
                  );
                })}
                {visible.length === 0 && <div className="px-2 py-3 text-[12px] text-fg-3">{t("settings.noMatches")}</div>}
              </nav>
              <div className="flex-1" />
              {backend?.mode === "demo" && (
                <div className="px-1 pt-2 text-[11px] leading-relaxed text-fg-3 max-[620px]:hidden">
                  <span className="font-semibold text-fg-2">{t("settings.demo")}</span><br />{t("settings.demoDesc")}
                </div>
              )}
            </aside>

            <section className="settings-content relative min-w-0 flex-1">
              <div ref={content} className="scroll-quiet h-full overflow-y-auto">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={paneKey}
                    ref={resetContent}
                    className="px-8 pb-8 pt-[26px] max-[720px]:px-5 max-[560px]:px-3.5"
                    initial={paneKey === "create" ? { opacity: 0, x: 12 } : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, x: 0, y: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.085 } }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {paneKey === "instance" && <InstancesPane templates={templates} setTemplates={setTemplates} />}
                    {paneKey === "create" && <CreatePane templates={templates} onCreated={(tp) => setTemplates((items) => items.includes(tp) ? items : [...items, tp])} />}
                    {paneKey === "scheduler" && <SchedulerPane />}
                    {paneKey === "notification" && <NotificationPane />}
                    {paneKey === "general" && <GeneralPane />}
                    {paneKey === "about" && <AboutPane />}
                  </motion.div>
                </AnimatePresence>
              </div>
            </section>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
