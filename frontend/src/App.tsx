import { useEffect, useState } from "react";
import { Events } from "@wailsio/runtime";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useApp, useT } from "@/store/app";
import { inWails } from "@/lib/backend";
import { Button } from "@/components/ui";
import { Rail } from "@/components/Rail";
import { InstanceView } from "@/components/InstanceView";
import { WindowChrome } from "@/components/TitleBar";
import { SettingsWindow } from "@/components/settings/SettingsWindow";
import { AppUpdateDialog, Splash, Toaster, Welcome } from "@/components/Overlays";

let booting = false;

const isHome = () => ["/", "/index.html"].includes(window.location.pathname)
  && ["", "/"].includes(window.location.hash.slice(1).split("?")[0]);

function useThemeClass() {
  const theme = useApp((s) => s.theme);
  const reduce = useApp((s) => s.reduceMotion);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "auto" && mq.matches));
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => { document.documentElement.classList.toggle("reduce-motion", reduce); }, [reduce]);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const s = useApp.getState();
      if (!s.booted || s.update.phase) return;
      if (e.key === ",") { e.preventDefault(); s.settingsOpen ? s.closeSettings() : s.openSettings(); }
      else if (/^[1-9]$/.test(e.key) && !s.settingsOpen) {
        const name = s.order[Number(e.key) - 1];
        if (name) { e.preventDefault(); s.setActive(name); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export default function App() {
  const t = useT();
  const [home, setHome] = useState(isHome);
  const booted = useApp((s) => s.booted);
  const active = useApp((s) => s.active);
  const hasInstances = useApp((s) => s.order.length > 0);
  const reduce = useApp((s) => s.reduceMotion);
  const lang = useApp((s) => s.lang);
  const dialog = useApp((s) => s.settingsOpen || Boolean(s.update.phase));
  useThemeClass();
  useShortcuts();

  useEffect(() => {
    if (!home || booting) return;
    booting = true;
    void useApp.getState().boot();
  }, [home]);
  useEffect(() => {
    const onHashChange = () => setHome(isHome());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  // The system tray menu's "Settings" entry asks the UI to open the settings window.
  useEffect(() => {
    if (!inWails()) return;
    const off = Events.On("tray:open-settings", () => useApp.getState().openSettings());
    return () => { off(); };
  }, []);

  if (!home) return (
    <div className="flex h-full min-h-0 flex-col">
      <WindowChrome />
      <main className="grid min-h-0 flex-1 place-items-center text-center">
        <div>
          <p className="text-5xl font-semibold">404</p>
          <h1 className="my-4 text-xl">{t("errors.notFound")}</h1>
          <Button onClick={() => { window.location.href = `/${window.location.search}#/`; }}>{t("errors.goHome")}</Button>
        </div>
      </main>
    </div>
  );

  return (
    <MotionConfig reducedMotion={reduce ? "always" : "user"}>
      <div className="flex h-full min-h-0" inert={dialog || !booted}>
        <Rail />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <WindowChrome />
          <main className="relative min-h-0 flex-1">
            <AnimatePresence mode="wait" initial={false}>
              {booted && (hasInstances && active ? (
                <motion.div
                  key={active}
                  className="absolute inset-0"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.09 } }}
                  transition={{ duration: 0.18 }}
                >
                  <InstanceView inst={active} />
                </motion.div>
              ) : (
                <motion.div key="welcome" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Welcome />
                </motion.div>
              ))}
            </AnimatePresence>
          </main>
        </div>
      </div>
      <SettingsWindow />
      <AppUpdateDialog />
      <Toaster />
      <AnimatePresence>{!booted && <Splash key="splash" />}</AnimatePresence>
    </MotionConfig>
  );
}
