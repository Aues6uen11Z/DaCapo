import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Download, RefreshCw, RotateCw } from "lucide-react";
import { Button, Logo, Sheet, Star, springSoft } from "./ui";
import { useAppStore, useT } from "../store/useAppStore";
import { cn } from "../utils/cn";

export function UpdateDialog() {
  const t = useT();
  const open = useAppStore((s) => s.showUpdateDialog);
  const phase = useAppStore((s) => s.updatePhase);
  const progress = useAppStore((s) => s.updateProgress);
  const description = useAppStore((s) => s.updateDescription);
  const latestVersion = useAppStore((s) => s.latestVersion);
  const close = useAppStore((s) => s.closeUpdateDialog);
  const respondUpgrade = useAppStore((s) => s.respondToUpgrade);
  const respondRestart = useAppStore((s) => s.respondToRestart);
  const locked = phase === "progress" || phase === "restarting";

  return (
    <Sheet open={open} onClose={locked ? () => {} : close} width={420}>
      <div className="relative p-6">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={phase}
            initial={{ opacity: 0, y: 10, filter: "blur(3px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, filter: "blur(3px)", transition: { duration: 0.12 } }}
            transition={springSoft}
            className="flex flex-col items-center text-center"
          >
            <div className="relative flex h-16 w-16 items-center justify-center">
              {(phase === "checking" || phase === "progress" || phase === "restarting") && (
                <span className="bg-star absolute inset-2 rounded-full opacity-20 blur-xl animate-breathe" />
              )}
              {phase === "error" ? (
                <AlertCircle size={42} className="text-danger" />
              ) : phase === "up-to-date" ? (
                <CheckCircle2 size={42} className="text-ok" />
              ) : (
                <Logo size={58} className="relative" />
              )}
            </div>

            <h2 className="mt-4 font-display text-[18px] font-semibold text-fg">
              {phase === "confirm-upgrade"
                ? t("appUpdate.confirmUpgrade")
                : phase === "confirm-restart"
                  ? t("appUpdate.restartTitle")
                  : phase === "error"
                    ? t("appUpdate.title")
                    : t("appUpdate.title")}
            </h2>

            <p className="mt-2 max-w-[320px] text-[12.5px] leading-relaxed text-fg-2">
              {phase === "checking"
                ? t("appUpdate.updateStarted")
                : phase === "progress"
                  ? description || t("appUpdate.downloading")
                  : phase === "confirm-upgrade"
                    ? description || t("appUpdate.confirmUpgradeMessage")
                    : phase === "confirm-restart"
                      ? t("appUpdate.restartMessage")
                      : phase === "restarting"
                        ? t("appUpdate.restarting")
                        : phase === "error"
                          ? description || t("appUpdate.error", { error: "Unknown" })
                          : latestVersion
                            ? `${latestVersion}`
                            : t("settings.upToDate")}
            </p>

            {phase === "progress" && (
              <div className="mt-5 w-full">
                <div className="flex items-center justify-between text-[11px] text-fg-3">
                  <span>{t("appUpdate.downloading")}</span>
                  <span className="numeral text-[13px] text-fg-2">{Math.round(progress * 100)}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <motion.div className="bg-star h-full rounded-full" initial={false} animate={{ width: `${Math.max(1, progress * 100)}%` }} transition={springSoft} />
                </div>
              </div>
            )}

            {(phase === "checking" || phase === "progress" || phase === "restarting") && (
              <div className="mt-4 flex items-center gap-2 text-[11px] text-fg-3">
                <Star size={9} twinkle />
                {phase === "restarting" ? t("appUpdate.restarting") : t("app.tagline")}
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        <div className="mt-6 flex justify-center gap-2">
          {phase === "confirm-upgrade" && (
            <>
              <Button onClick={() => respondUpgrade(false)}>{t("appUpdate.later")}</Button>
              <Button variant="primary" onClick={() => respondUpgrade(true)}>
                <Download size={13} />
                {t("appUpdate.updateNow")}
              </Button>
            </>
          )}
          {phase === "confirm-restart" && (
            <>
              <Button onClick={() => respondRestart(false)}>{t("appUpdate.restartLater")}</Button>
              <Button variant="primary" onClick={() => respondRestart(true)}>
                <RotateCw size={13} />
                {t("appUpdate.restartNow")}
              </Button>
            </>
          )}
          {(phase === "up-to-date" || phase === "available" || phase === "error") && (
            <Button variant={phase === "error" ? "secondary" : "primary"} onClick={close}>
              {phase === "available" ? <RefreshCw size={13} /> : null}
              {phase === "error" ? t("appUpdate.cancel") : t("settings.upToDate")}
            </Button>
          )}
        </div>
        <span className={cn("pointer-events-none absolute inset-x-10 top-0 h-px", "hairline-star")} />
      </div>
    </Sheet>
  );
}

