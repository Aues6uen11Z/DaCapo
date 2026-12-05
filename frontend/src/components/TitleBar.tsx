import { useEffect, useState } from "react";
import { Events, Window } from "@wailsio/runtime";
import { Copy, Minus, Square, X } from "lucide-react";
import { useApp, useT } from "@/store/app";
import { inWails } from "@/lib/backend";
import { platform, trafficLightRect } from "@/lib/platform";
import { cn } from "@/utils/cn";

function MacDragArea() {
  useEffect(() => {
    let alive = true;
    trafficLightRect().then((r) => {
      if (alive && r) document.documentElement.style.setProperty("--traffic-lights-bottom", `${r.Y + r.H}px`);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  return <div data-window-drag aria-hidden="true" className="title-bar-drag h-4 shrink-0" />;
}

export function WindowChrome() {
  const os = platform();
  return os === "mac" ? <MacDragArea /> : <TitleBar integrated={os === "windows"} />;
}

function TitleBar({ integrated }: { integrated: boolean }) {
  const t = useT();
  const active = useApp((s) => (s.order.length && s.active ? s.active : ""));
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!inWails()) return;
    Window.IsMaximised().then(setMaximized).catch(() => {});
    const offs = [
      Events.On("common:WindowMaximise", () => setMaximized(true)),
      Events.On("common:WindowUnMaximise", () => setMaximized(false)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const run = (action: () => Promise<unknown>) => { if (inWails()) void action().catch(() => {}); };
  const btn = "focus-ring flex h-full w-[46px] items-center justify-center text-fg-2 outline-none transition-colors duration-150 hover:bg-black/[0.045] hover:text-fg dark:hover:bg-white/[0.07]";
  // Windows routes the caption button through the close preference, the same
  // path as Alt+F4; other platforms hide to the tray directly.
  const close = () => run(() => (platform() === "windows" ? Window.Close() : Window.Hide()));

  return (
    <header
      data-title-bar
      onDoubleClick={() => run(() => Window.ToggleMaximise())}
      className={cn("title-bar-drag relative z-[130] flex shrink-0 items-center", integrated ? "h-[var(--windows-title-height)]" : "h-10 bg-bg pl-3.5")}
    >
      {!integrated && (
        <span className="min-w-0 truncate text-[13px] font-medium text-fg-2">
          {active || "DaCapo"}
        </span>
      )}
      <div className={cn("no-drag ml-auto flex items-stretch", integrated ? "h-6 self-start" : "h-full")}>
        <button type="button" aria-label={t("window.minimize")} title={t("window.minimize")} onClick={() => run(() => Window.Minimise())} className={btn}>
          <Minus size={14} strokeWidth={1.5} />
        </button>
        <button type="button" aria-label={maximized ? t("window.restore") : t("window.maximize")} title={maximized ? t("window.restore") : t("window.maximize")} onClick={() => run(() => Window.ToggleMaximise())} className={btn}>
          {maximized ? <Copy size={11.5} strokeWidth={1.5} className="-scale-x-100" /> : <Square size={11} strokeWidth={1.5} />}
        </button>
        <button type="button" aria-label={t("window.close")} title={t("window.close")} onClick={close} className={cn(btn, "hover:bg-[#e81123] hover:text-white dark:hover:bg-[#e81123] dark:hover:text-white")}>
          <X size={15} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
