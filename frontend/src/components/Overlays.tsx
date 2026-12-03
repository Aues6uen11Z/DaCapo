import { AnimatePresence, motion, type Variants } from "framer-motion";
import { AlertCircle, CheckCircle2, Plus } from "lucide-react";
import { Button, Logo, Star, springSoft } from "./ui";
import { useAppStore, useT } from "../store/useAppStore";
import { cn } from "../utils/cn";

const stagger: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } } };
const rise: Variants = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: springSoft } };

/* ---------------- Welcome ---------------- */
function Orbit({ size = 320 }: { size?: number }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ width: size, height: size }}>
      <svg viewBox="0 0 320 320" className="absolute inset-0 h-full w-full" fill="none" aria-hidden>
        <circle cx="160" cy="160" r="158" stroke="var(--line-strong)" strokeWidth="0.75" />
        <circle cx="160" cy="160" r="128" stroke="var(--line)" strokeWidth="0.75" strokeDasharray="1.5 6" />
        <circle cx="160" cy="160" r="96" stroke="var(--line)" strokeWidth="0.75" />
        {Array.from({ length: 24 }).map((_, i) => (
          <line
            key={i}
            x1="160"
            y1="1.5"
            x2="160"
            y2={i % 2 === 0 ? 8 : 5}
            stroke="var(--fg-3)"
            strokeOpacity={i % 2 === 0 ? 0.42 : 0.2}
            strokeWidth="0.8"
            transform={`rotate(${i * 15} 160 160)`}
          />
        ))}
      </svg>
      <div className="absolute inset-0 animate-orbit">
        <span className="absolute left-1/2 top-[1.5px] -translate-x-1/2 -translate-y-1/2">
          <Star size={11} />
        </span>
      </div>
    </div>
  );
}

export function WelcomePage() {
  const t = useT();
  const openSettings = useAppStore((s) => s.openSettings);
  return (
    <div className="app-canvas flex h-full w-full items-center justify-center overflow-hidden">
      <motion.div variants={stagger} initial="hidden" animate="show" className="flex flex-col items-center text-center">
        <motion.div variants={rise} className="relative flex h-[320px] w-[320px] items-center justify-center">
          <Orbit />
          <span className="bg-star absolute h-40 w-40 rounded-full opacity-[0.22] blur-3xl animate-breathe" />
          <motion.div animate={{ y: [0, -4, 0] }} transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}>
            <Logo size={120} className="relative" />
          </motion.div>
        </motion.div>
        <motion.h1 variants={rise} className="-mt-3 font-serif text-[54px] font-medium italic leading-none tracking-[-0.01em] text-fg">
          Da Capo
        </motion.h1>
        <motion.p variants={rise} className="mt-4 text-[10.5px] uppercase tracking-[0.42em] text-fg-3">
          {t("app.tagline")}
        </motion.p>
        <motion.h2 variants={rise} className="mt-12 font-display text-[18px] font-semibold text-fg">
          {t("welcome.title")}
        </motion.h2>
        <motion.p variants={rise} className="mt-2 max-w-[340px] text-[13px] leading-[1.7] text-fg-2">
          {t("welcome.description")}
        </motion.p>
        <motion.div variants={rise} className="mt-8">
          <Button variant="primary" size="lg" onClick={() => openSettings("instance")}>
            <Plus size={15} />
            {t("welcome.action")}
          </Button>
        </motion.div>
      </motion.div>
    </div>
  );
}

/* ---------------- Notifications (drop from the top) ---------------- */
export function Toaster() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none absolute left-1/2 top-14 z-[70] flex w-[360px] -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((tst) => (
          <motion.button
            key={tst.id}
            layout
            initial={{ opacity: 0, y: -24, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92, y: -10, transition: { duration: 0.2 } }}
            transition={springSoft}
            onClick={() => dismiss(tst.id)}
            className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full bg-surface/85 py-2 pl-3 pr-4 text-left shadow-lg backdrop-blur-2xl backdrop-saturate-150 outline-none dark:bg-surface-2/85"
          >
            <span className={cn("shrink-0", tst.type === "positive" ? "text-ok" : tst.type === "negative" ? "text-danger" : "text-accent")}>
              {tst.type === "positive" ? <CheckCircle2 size={15} /> : tst.type === "negative" ? <AlertCircle size={15} /> : <Star size={13} />}
            </span>
            <span className="truncate text-[12.5px] font-medium text-fg">{tst.message}</span>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- Boot splash ---------------- */
export function BootSplash() {
  const t = useT();
  return (
    <motion.div key="splash" exit={{ opacity: 0, scale: 1.02 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} className="app-canvas absolute inset-0 z-[90] flex flex-col items-center justify-center">
      <motion.div initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={springSoft}>
        <Logo size={76} />
      </motion.div>
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...springSoft, delay: 0.12 }} className="mt-5 font-serif text-[30px] font-semibold italic leading-none tracking-tight text-fg">
        Da Capo
      </motion.div>
      <motion.div initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ ...springSoft, delay: 0.25 }} className="hairline-star mt-4 w-28" />
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }} className="mt-3 text-[11.5px] tracking-[0.3em] text-fg-3">
        {t("app.tagline")}
      </motion.div>
    </motion.div>
  );
}



