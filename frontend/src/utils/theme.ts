import { flushSync } from "react-dom";
import type { ThemeMode } from "../types";
import { useAppStore } from "../store/useAppStore";

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "system") return media().matches ? "dark" : "light";
  return mode;
}

export function applyThemeClass(mode: ThemeMode) {
  document.documentElement.classList.toggle("dark", resolveTheme(mode) === "dark");
}

type VTDocument = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void> };
};

/**
 * Switch theme with a circular reveal expanding from the pointer,
 * using the View Transitions API when available.
 */
export function switchTheme(mode: ThemeMode, origin?: { x: number; y: number }) {
  const current = resolveTheme(useAppStore.getState().settings.theme);
  const next = resolveTheme(mode);
  const apply = () => {
    flushSync(() => useAppStore.getState().setTheme(mode));
    applyThemeClass(mode);
  };
  const doc = document as VTDocument;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || reduce || current === next) {
    apply();
    return;
  }
  const x = origin?.x ?? window.innerWidth - 120;
  const y = origin?.y ?? 20;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const vt = doc.startViewTransition(apply);
  vt.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  });
}

export function watchSystemTheme() {
  const m = media();
  const onChange = () => {
    if (useAppStore.getState().settings.theme === "system") applyThemeClass("system");
  };
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}
