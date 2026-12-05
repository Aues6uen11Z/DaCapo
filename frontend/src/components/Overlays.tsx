import { useEffect, useId, useRef } from "react";
import { Events } from "@wailsio/runtime";
import { AnimatePresence, motion } from "framer-motion";
import { CircleAlert, CircleCheck, Plus, X } from "lucide-react";
import { useApp, useT } from "@/store/app";
import { inWails } from "@/lib/backend";
import { Button, IconButton, Spinner, spring } from "./ui";
import { Logo, StarGlint } from "./brand";
import { cn } from "@/utils/cn";

/* ───────── Toaster: a capsule that grows out of the top edge ───────── */
export function Toaster() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-12 z-[150] flex flex-col items-center gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((x) => (
          <motion.div
            key={x.id}
            layout
            initial={{ opacity: 0, y: -24, scale: 0.6, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -16, scale: 0.8, filter: "blur(4px)", transition: { duration: 0.2 } }}
            transition={{ type: "spring", stiffness: 480, damping: 28, mass: 0.9 }}
            onClick={() => dismiss(x.id)}
            className="pointer-events-auto flex max-w-[460px] items-center gap-2.5 rounded-full border border-white/10 bg-[#17151d]/92 py-2 pl-2.5 pr-4 text-white shadow-[0_12px_40px_-10px_rgba(10,5,30,.55)] backdrop-blur-xl dark:bg-[#262330]/95"
          >
            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
              x.kind === "success" && "bg-[#30b85a]/20 text-[#5fe08a]", x.kind === "error" && "bg-[#ff453a]/20 text-[#ff7a72]",
              (x.kind === "info" || x.kind === "loading") && "bg-white/10 text-[#c9b8ff]")}>
              {x.kind === "success" ? <CircleCheck size={15} /> : x.kind === "error" ? <CircleAlert size={15} /> : x.kind === "loading" ? <Spinner className="h-3.5 w-3.5" /> : <StarGlint size={11} />}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-semibold">{x.title}</div>
              {x.desc && <div className="line-clamp-2 text-[11.5px] text-white/60">{x.desc}</div>}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/* ───────── App update sheet (driven by WS update_* messages) ───────── */
export function AppUpdateDialog() {
  const t = useT();
  const u = useApp((s) => s.update);
  const setPhase = useApp((s) => s.setUpdatePhase);
  const send = useApp((s) => s.sendUpdate);
  const toast = useApp((s) => s.toast);
  const phase = u.phase;
  const pct = Math.round((u.progress || 0) * 100);
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phase) dialog.current?.focus();
  }, [phase]);
  useEffect(() => {
    if (phase !== "ask") return;
    const id = setTimeout(() => {
      send("update_confirm_response", { confirmed: false });
      setPhase(null);
    }, 30000);
    return () => clearTimeout(id);
  }, [phase, send, setPhase]);

  const answer = (confirmed: boolean) => {
    const type = phase === "restart" ? "restart_confirm_response" : "update_confirm_response";
    if (!send(type, { confirmed })) return;
    setPhase(null);
    if (phase === "ask" && confirmed) toast("info", t("appUpdate.updateStarted"));
    if (phase === "restart" && !confirmed) toast("success", t("appUpdate.updateComplete"));
  };
  const actions = phase === "ask" ? ["later", "updateNow"]
    : phase === "confirm" ? ["cancel", "confirm"]
    : phase === "restart" ? ["restartLater", "restartNow"] : [];

  const title = phase === "ask" ? t("appUpdate.title") : phase === "confirm" ? t("appUpdate.confirmUpgrade") : phase === "restart" ? t("appUpdate.restartTitle") : t("appUpdate.downloading");
  const body = phase === "ask" ? u.confirmMsg || t("appUpdate.message") : phase === "confirm" ? u.confirmMsg || t("appUpdate.confirmUpgradeMessage") : phase === "restart" ? t("appUpdate.restartMessage") : u.progressDesc;

  return (
    <AnimatePresence>
      {phase && (
        <motion.div className="fixed inset-0 z-[120] flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-[#1a1524]/25 backdrop-blur-[6px]" />
          <motion.div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} initial={{ scale: 0.92, y: 12, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="relative w-[360px] rounded-[22px] border border-line bg-elevated p-6 text-center shadow-pop backdrop-blur-3xl">
            <div className="mx-auto mb-3 flex h-[96px] w-[96px] items-center justify-center">
              <Logo size={64} />
            </div>
            <h2 id={id} className="text-[16px] font-semibold">{title}</h2>
            {phase === "progress" && <div role="progressbar" aria-labelledby={id} aria-valuenow={pct} className="tabular mt-0.5 text-[24px] font-semibold tracking-tight text-fg">{pct}%</div>}
            {body && <p className="mt-1.5 text-[12.5px] leading-relaxed text-fg-2">{body}</p>}
            {phase === "restart" && <p className="mt-1 text-[11.5px] text-fg-3">{t("appUpdate.restartNote")}</p>}
            {actions.length > 0 && (
              <div className="mt-5 flex justify-center gap-2">
                {actions.map((action, i) => <Button key={action} variant={i ? "primary" : "ghost"} onClick={() => answer(i === 1)}>{t(`appUpdate.${action}`)}</Button>)}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ───────── Windows close prompt (driven by the Go close:ask event) ───────── */
export function ClosePrompt() {
  const t = useT();
  const open = useApp((s) => s.closePrompt);
  const resolve = useApp((s) => s.resolveClose);
  const id = useId();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!inWails()) return;
    // Go emits once per prompt; repeated close requests never stack dialogs.
    return Events.On("close:ask", () => useApp.setState({ closePrompt: true }));
  }, []);
  useEffect(() => { if (open) dialog.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) resolve("cancel"); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, resolve]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[140] flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-[#1a1524]/25 backdrop-blur-[6px]" onClick={() => resolve("cancel")} />
          <motion.div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} initial={{ scale: 0.92, y: 12, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="relative w-[380px] rounded-[22px] border border-line bg-elevated p-6 text-center shadow-pop backdrop-blur-3xl">
            <IconButton tip={t("workspace.close")} onClick={() => resolve("cancel")} className="absolute right-3 top-3"><X size={15} strokeWidth={1.75} /></IconButton>
            <div className="mx-auto mb-3 flex h-[72px] w-[72px] items-center justify-center">
              <Logo size={52} />
            </div>
            <h2 id={id} className="text-[16px] font-semibold">{t("closePrompt.title")}</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-fg-2">{t("closePrompt.message")}</p>
            <div className="mt-5 flex justify-center gap-2">
              <Button variant="primary" onClick={() => resolve("background")}>{t("closePrompt.background")}</Button>
              <Button onClick={() => resolve("quit")}>{t("closePrompt.quit")}</Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ───────── Welcome (no instances) ───────── */
export function Welcome() {
  const t = useT();
  const openSettings = useApp((s) => s.openSettings);
  const ease = [0.22, 1, 0.36, 1] as const;
  return (
    <div className="flex h-full flex-col items-center justify-center p-8 text-center">
      <motion.div
        className="relative"
        initial={{ opacity: 0, scale: 0.9, filter: "blur(6px)" }}
        animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
        transition={{ duration: 0.6, ease }}
      >
        <span aria-hidden="true" className="welcome-glow pointer-events-none" />
        <motion.div animate={{ y: [0, -3, 0] }} transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}>
          <Logo size={64} className="relative" />
        </motion.div>
      </motion.div>
      <motion.h1 initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12, ...spring }} className="mt-8 text-[34px] font-semibold tracking-[-0.04em]">
        DaCapo
      </motion.h1>
      <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18, ...spring }} className="mt-2 max-w-[380px] text-[14px] text-fg-2">
        {t("welcome.description")}
      </motion.p>
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.24, ...spring }} className="mt-6 flex flex-col items-center gap-3">
        <Button variant="primary" className="h-9 px-5 text-[13.5px]" icon={<Plus size={16} />} onClick={() => openSettings("instance", true)}>{t("welcome.cta")}</Button>
      </motion.div>
    </div>
  );
}

/* ───────── Splash ───────── */
export function Splash() {
  const t = useT();
  const ease = [0.22, 1, 0.36, 1] as const;
  return (
    <motion.div
      role="status"
      aria-label={t("workspace.starting")}
      className="fixed inset-0 z-[300] flex flex-col items-center justify-center bg-bg"
      exit={{ opacity: 0, scale: 1.02, filter: "blur(4px)", transition: { duration: 0.32, ease: "easeOut" } }}
    >
      <motion.div className="relative" initial={{ opacity: 0, scale: 0.86 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5, ease }}>
        <span aria-hidden="true" className="welcome-glow pointer-events-none" />
        <Logo size={56} className="relative" />
      </motion.div>
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12, duration: 0.4, ease }} className="mt-6 text-[21px] font-[690] tracking-[-0.05em] text-fg">
        DaCapo
      </motion.div>
      <motion.div aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3, duration: 0.6 }} className="splash-tagline mt-2 text-[9.5px] font-semibold">
        FROM THE BEGINNING
      </motion.div>
      <motion.div aria-hidden="true" initial={{ opacity: 0, scaleX: 0.4 }} animate={{ opacity: 1, scaleX: 1 }} transition={{ delay: 0.4, duration: 0.5, ease }} className="splash-track mt-6 h-[2px] w-24 rounded-full" />
    </motion.div>
  );
}
