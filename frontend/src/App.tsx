import { useEffect } from "react";
import { Events } from "@wailsio/runtime";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { InstanceNav, Sidebar, Toolbar, ThemeToggle, WindowControls } from "./components/Chrome";
import { HomePage } from "./components/HomePage";
import { OverviewPage } from "./components/OverviewPage";
import { GeneralPage, TaskPage, UpdatePage } from "./components/ConfigPages";
import { SettingsDialog } from "./components/SettingsDialog";
import { UpdateDialog } from "./components/UpdateDialog";
import { BootSplash, Toaster, WelcomePage } from "./components/Overlays";
import { springSoft } from "./components/ui";
import { findMenuOfTask, useAppStore } from "./store/useAppStore";
import { applyThemeClass, watchSystemTheme } from "./utils/theme";

function PageView({ instanceName }: { instanceName: string }) {
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instanceName));
  const tab = useAppStore((s) => s.tabs[instanceName] ?? "Home");
  if (!inst) return null;
  let page: React.ReactNode;
  if (tab === "Home") page = <HomePage instanceName={instanceName} />;
  else if (tab === "General") page = <GeneralPage instance={instanceName} />;
  else if (tab === "Update") page = <UpdatePage instance={instanceName} />;
  else {
    const menu = findMenuOfTask(inst.layout, tab);
    page = menu ? <TaskPage instance={instanceName} menu={menu} task={tab} /> : <HomePage instanceName={instanceName} />;
  }
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -3, transition: { duration: 0.12 } }}
        transition={springSoft}
        className="h-full"
      >
        {page}
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  const booted = useAppStore((s) => s.booted);
  const boot = useAppStore((s) => s.boot);
  const theme = useAppStore((s) => s.settings.theme);
  const instances = useAppStore((s) => s.instances);
  const active = useAppStore((s) => s.activeInstance);

  useEffect(() => applyThemeClass(theme), [theme]);
  useEffect(() => watchSystemTheme(), []);
  useEffect(() => {
    const id = setTimeout(boot, 1100);
    return () => clearTimeout(id);
  }, [boot]);

  useEffect(() => Events.On("tray:open-settings", () => useAppStore.getState().openSettings("instance")), []);

  const hasInstance = instances.length > 0;

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative h-full w-full bg-bg">
      <motion.div
        key="window"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
        className="app-canvas absolute inset-0 flex overflow-hidden text-fg"
      >
        <Sidebar />
        <div className="relative flex min-w-0 flex-1 flex-col bg-transparent">
          {hasInstance ? (
            <Toolbar />
          ) : (
            <header className="drag-region flex h-[52px] shrink-0 items-center justify-end gap-1 pl-3">
              <ThemeToggle />
              <div className="mx-1 h-4 w-px bg-line-strong" />
              <WindowControls />
            </header>
          )}
          <div className="relative flex min-h-0 flex-1">
            {hasInstance ? (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={active || "overview"}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -6, transition: { duration: 0.1 } }}
                  transition={springSoft}
                  className="flex min-w-0 flex-1"
                >
                  {active ? (
                    <>
                      <InstanceNav instanceName={active} />
                      <main className="relative min-w-0 flex-1">
                        <PageView instanceName={active} />
                      </main>
                    </>
                  ) : (
                    <main className="relative min-w-0 flex-1">
                      <OverviewPage />
                    </main>
                  )}
                </motion.div>
              </AnimatePresence>
            ) : (
              <WelcomePage />
            )}
          </div>
        </div>
        <SettingsDialog />
        <UpdateDialog />
        <Toaster />
        <AnimatePresence>{!booted && <BootSplash />}</AnimatePresence>
      </motion.div>
    </div>
    </MotionConfig>
  );
}

