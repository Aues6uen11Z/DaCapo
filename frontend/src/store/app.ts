import { useCallback } from "react";
import { create } from "zustand";
import { App } from "../../bindings/dacapo/backend/app";
import type { Backend } from "@/lib/backend";
import { createBackend } from "@/lib/backend";
import type { CloseAction, Layout, RspSettings, RspWSMessage, TaskQueue, Translation, UpdateProgressData } from "@/lib/types";
import { detectLang, translate, type Lang } from "@/lib/i18n";
import { platform } from "@/lib/platform";

export type Theme = "light" | "dark" | "auto";
export type ToastKind = "success" | "error" | "info" | "loading";
export interface Toast { id: number; kind: ToastKind; title: string; desc?: string }
export type SettingsSection = "instance" | "scheduler" | "notification" | "general" | "about";
export type UpdatePhase = null | "ask" | "confirm" | "progress" | "restart";
/** Answer to the Windows close prompt; "cancel" keeps the window open. */
export type CloseResolution = CloseAction | "cancel";

const MAX_LOG_LINES = 5000;
const TRUNCATE_NOTICE = "--- Log truncated. Check local log file for full output. ---";
const LS = { theme: "dacapo.theme", motion: "dacapo.reduceMotion" };

interface AppState {
  backend: Backend | null;
  booted: boolean;
  lang: Lang;
  // instances
  layout: Layout;
  translation: Record<string, Translation>;
  ready: Record<string, boolean>;
  workingTemplate: string[];
  instanceErrors: Record<string, string>;
  order: string[];
  // scheduler
  queues: Record<string, TaskQueue>;
  states: Record<string, string>;
  logs: Record<string, string[]>;
  /** Lines dropped from the front of each instance's log by the MAX_LOG_LINES cap; keys rows stably. */
  logBase: Record<string, number>;
  runningSince: Record<string, number>;
  schedulerRunning: boolean;
  updating: Record<string, boolean>;
  updated: Record<string, boolean>;
  // settings
  settings: Omit<RspSettings, "language">;
  // app update
  update: {
    status: "unknown" | "checking" | "available" | "up-to-date" | "error";
    error: string; current: string; latest: string; confirmed: boolean;
    phase: UpdatePhase; manual: boolean; progress: number; progressDesc: string; confirmMsg: string;
  };
  // ui
  active: string;
  tabs: Record<string, string>;
  settingsOpen: boolean;
  settingsSection: SettingsSection;
  createOpen: boolean;
  /** The Windows close prompt is showing. */
  closePrompt: boolean;
  theme: Theme;
  reduceMotion: boolean;
  toasts: Toast[];

  t: (key: string, vars?: Record<string, string | number>) => string;
  boot: () => Promise<void>;
  loadInstance: (name?: string) => Promise<void>;
  updateItem: (ist: string, menu: string, task: string, group: string, item: string, value: unknown) => Promise<boolean>;
  updateReady: (value: boolean, name?: string) => Promise<void>;
  removeInstance: (name: string) => Promise<void>;
  reorderInstances: (names: string[]) => Promise<void>;
  updateQueue: (name: string, q: TaskQueue) => Promise<void>;
  toggleScheduler: () => Promise<void>;
  resetQueue: (name?: string) => Promise<void>;
  toggleInstance: (name: string) => Promise<void>;
  updateRepoFor: (name: string, silent?: boolean) => Promise<void>;
  saveSettings: (patch: Partial<Omit<RspSettings, "language">>) => Promise<void>;
  setLang: (l: Lang) => Promise<void>;
  checkForAppUpdates: (manual?: boolean) => Promise<void>;
  setUpdatePhase: (p: UpdatePhase) => void;
  sendUpdate: (type: string, data: unknown) => boolean;
  toast: (kind: ToastKind, title: string, desc?: string, ms?: number) => number;
  patchToast: (id: number, t: Partial<Toast>, ms?: number) => void;
  dismissToast: (id: number) => void;
  setActive: (name: string) => void;
  setTab: (inst: string, tab: string) => void;
  openSettings: (section?: SettingsSection, create?: boolean) => void;
  closeSettings: () => void;
  setSection: (s: SettingsSection) => void;
  setCreateOpen: (v: boolean) => void;
  resolveClose: (action: CloseResolution) => Promise<void>;
  setTheme: (t: Theme) => void;
  setReduceMotion: (v: boolean) => void;
  clearLogs: (name: string) => void;
}

let toastSeq = 1;
let settingsSave = Promise.resolve();
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e ?? "Unknown error"));

export const useApp = create<AppState>((set, get) => ({
  backend: null,
  booted: false,
  lang: detectLang(),
  layout: {},
  translation: {},
  ready: {},
  workingTemplate: [],
  instanceErrors: {},
  order: [],
  queues: {},
  states: {},
  logs: {},
  logBase: {},
  runningSince: {},
  schedulerRunning: false,
  updating: {},
  updated: {},
  settings: {
    runOnStartup: false, schedulerCron: "", schedulerShortcut: "F8", stopForegroundShortcut: "F9", shortcutErrors: {}, autoActionTrigger: "scheduler_end", autoActionCron: "",
    autoActionType: "none", maxBgConcurrent: 0, serverChanSendKey: "",
    listenRemote: false, accessToken: "", autoStart: false, closeAction: "ask",
  },
  update: { status: "unknown", error: "", current: "", latest: "", confirmed: false, phase: null, manual: false, progress: 0, progressDesc: "", confirmMsg: "" },
  active: "",
  tabs: {},
  settingsOpen: false,
  settingsSection: "instance",
  createOpen: false,
  closePrompt: false,
  theme: (localStorage.getItem(LS.theme) as Theme) || "light",
  reduceMotion: localStorage.getItem(LS.motion) === "1",
  toasts: [],

  t: (key, vars) => translate(get().lang, key, vars),

  async boot() {
    const backend = await createBackend();
    set({ backend });

    const onMsg = (d: RspWSMessage) => {
      const s = get();
      if (d.type === "queue" && d.queue) {
        const prev = s.queues[d.instance_name];
        const q = { running: d.queue.running || "", waiting: d.queue.waiting || [], stopped: d.queue.stopped || [] };
        const since = { ...s.runningSince };
        if (q.running && prev?.running !== q.running) since[d.instance_name] = Date.now();
        if (!q.running) delete since[d.instance_name];
        set({ queues: { ...s.queues, [d.instance_name]: q }, runningSince: since });
      } else if (d.type === "state" && d.state) {
        if (d.instance_name) set({ states: { ...s.states, [d.instance_name]: d.state } });
        else set({ schedulerRunning: d.state === "running" });
      } else if (d.type === "log" && d.instance_name && d.content !== undefined) {
        const cur = s.logs[d.instance_name] ?? [];
        let next = [...cur, d.content.replace(/\x1b\[[0-9;]*m/g, "")];
        let base = s.logBase[d.instance_name] ?? 0;
        if (next.length > MAX_LOG_LINES) {
          base += next.length - MAX_LOG_LINES;
          next = next.slice(next.length - MAX_LOG_LINES);
          next[0] = TRUNCATE_NOTICE;
        }
        set({ logs: { ...s.logs, [d.instance_name]: next }, logBase: { ...s.logBase, [d.instance_name]: base } });
      } else if (d.type === "file_change" && d.instance_name) {
        get().loadInstance(d.instance_name).catch(console.error);
      } else if (d.type === "instances_changed") {
        // Sent when an instance is created or removed through the HTTP API,
        // so the list stays in sync without a manual reload.
        get().loadInstance().catch(console.error);
      }
    };

    const onUpd = (type: string, data: unknown) => {
      const u = get().update;
      const setU = (p: Partial<AppState["update"]>) => set({ update: { ...get().update, ...p } });
      switch (type) {
        case "update_check_complete": {
          const d = data as { has_update: boolean; current_version: string; latest_version: string };
          if (u.confirmed && !d.has_update) return;
          setU({ current: d.current_version || u.current, latest: d.latest_version || u.latest, status: d.has_update ? "available" : "up-to-date", confirmed: d.has_update });
          if (u.manual && !d.has_update) get().toast("success", get().t("settings.upToDate"), d.current_version);
          break;
        }
        case "update_confirm_upgrade":
          setU({ status: "available", confirmed: true, phase: u.manual ? "confirm" : "ask", confirmMsg: data ? String(data) : "" });
          break;
        case "update_progress": {
          const p = data as UpdateProgressData;
          setU({ status: "checking", phase: "progress", progress: p?.progress ?? 0, progressDesc: p?.description ?? "" });
          break;
        }
        case "update_confirm_restart":
          setU({ status: "up-to-date", phase: "restart" });
          break;
        case "update_complete":
          if (u.status === "available") break;
          setU({ phase: null, status: "up-to-date" });
          if (u.manual && u.status === "checking") get().toast("success", get().t("settings.upToDate"), u.current);
          break;
        case "update_error":
          setU({ phase: null, status: "error", error: String(data ?? "Update error"), confirmed: false });
          get().toast("error", get().t("appUpdate.error", { error: String(data ?? "") }));
          break;
        case "update_restart_started":
          get().toast("loading", get().t("appUpdate.restarting"));
          break;
      }
    };
    backend.connect(onMsg, onUpd);

    // Settings (language auto-detect when empty — same as before)
    try {
      const s = await backend.fetchSettings();
      const lang: Lang = s.language === "zh-CN" || s.language === "en-US" ? s.language : detectLang();
      const valid = (v: string, list: string[], d: string) => (list.includes(v) ? v : d);
      set({
        lang,
        settings: {
          runOnStartup: s.runOnStartup ?? false,
          schedulerCron: s.schedulerCron || "",
          schedulerShortcut: s.schedulerShortcut,
          stopForegroundShortcut: s.stopForegroundShortcut,
          shortcutErrors: s.shortcutErrors,
          autoActionTrigger: valid(s.autoActionTrigger, ["scheduler_end", "scheduled"], "scheduler_end"),
          autoActionCron: s.autoActionCron || "",
          autoActionType: valid(s.autoActionType, ["none", "close_app", "hibernate", "shutdown"], "none"),
          maxBgConcurrent: s.maxBgConcurrent ?? 0,
          serverChanSendKey: s.serverChanSendKey || "",
          listenRemote: s.listenRemote ?? false,
          accessToken: s.accessToken || "",
          autoStart: s.autoStart ?? false,
          closeAction: valid(s.closeAction, ["ask", "background", "quit"], "ask") as CloseAction,
        },
      });
      if (!s.language) await get().setLang(lang);
    } catch (e) {
      get().toast("error", get().t("errors.loadSettings"), errMsg(e));
    }

    backend.getVersion().then((v) => set({ update: { ...get().update, current: v } })).catch(() => {});
    try {
      await get().loadInstance();
    } catch (e) {
      get().toast("error", get().t("errors.loadInstances"), errMsg(e));
    }
    set({ booted: true });

    // Check for app updates independently of slow repository updates.
    setTimeout(() => {
      if (get().update.status === "unknown") void get().checkForAppUpdates(false);
    }, 1200);
    void (async () => {
      for (const name of Object.keys(get().layout)) {
        if (get().layout[name]?.Project?.Update?._Base?.auto_update?.value && backend.mode === "live") {
          await get().updateRepoFor(name, true);
        }
      }
    })();
  },

  async loadInstance(name) {
    const b = get().backend!;
    const r = await b.fetchInstance(name);
    const s = get();
    if (name) {
      const errors = { ...s.instanceErrors };
      if (r.errors?.[name]) errors[name] = r.errors[name];
      else delete errors[name];
      set({
        layout: { ...s.layout, ...r.layout },
        ready: { ...s.ready, ...r.ready },
        translation: { ...s.translation, ...r.translation },
        workingTemplate: Array.from(new Set([...s.workingTemplate, ...r.working_template])),
        instanceErrors: errors,
        order: s.order.includes(name) ? s.order : [...s.order, name],
      });
    } else {
      const order = Object.keys(r.layout);
      set({
        layout: r.layout, ready: r.ready, translation: r.translation, workingTemplate: r.working_template,
        instanceErrors: r.errors ?? {}, order,
        active: order.includes(s.active) ? s.active : order[0] ?? "",
      });
    }
    if (!get().active && get().order[0]) set({ active: get().order[0] });
  },

  async updateItem(ist, menu, task, group, item, value) {
    try {
      const tr = await get().backend!.updateInstance(ist, { menu, task, group, item, value });
      const layout = structuredClone(get().layout);
      const it = layout[ist]?.[menu]?.[task]?.[group]?.[item];
      if (it) it.value = value;
      set({ layout, ...(tr ? { translation: { ...get().translation, [ist]: tr } } : {}) });
      return true;
    } catch (e) {
      get().toast("error", `${get().t("field.saveFailed")} · ${item}`, errMsg(e));
      return false;
    }
  },

  async updateReady(value, name) {
    const b = get().backend!;
    const names = name ? [name] : Object.keys(get().ready);
    set({ ready: { ...get().ready, ...Object.fromEntries(names.map((n) => [n, value])) } });
    try {
      await Promise.all(names.map((n) => b.updateInstance(n, { menu: "Project", task: "General", group: "_Base", item: "ready", value })));
    } catch (e) {
      get().toast("error", get().t("errors.updateReady"), errMsg(e));
      await get().loadInstance().catch(console.error);
    }
  },

  async removeInstance(name) {
    try {
      await get().backend!.deleteInstance(name);
      const s = get();
      const layout = { ...s.layout }; delete layout[name];
      const ready = { ...s.ready }; delete ready[name];
      const order = s.order.filter((n) => n !== name);
      const { [name]: _state, ...states } = s.states;
      const { [name]: _queue, ...queues } = s.queues;
      const { [name]: _log, ...logs } = s.logs;
      const { [name]: _base, ...logBase } = s.logBase;
      const { [name]: _tab, ...tabs } = s.tabs;
      const { [name]: _updated, ...updated } = s.updated;
      set({ layout, ready, order, states, queues, logs, logBase, tabs, updated, active: s.active === name ? order[0] ?? "" : s.active });
      await get().loadInstance().catch((e) => get().toast("error", get().t("errors.loadInstances"), errMsg(e)));
    } catch (e) {
      get().toast("error", get().t("errors.deleteInstance"), errMsg(e));
    }
  },

  async reorderInstances(names) {
    const previous = get().order;
    set({ order: names });
    try {
      await get().backend!.updateInstanceOrder(names);
    } catch (e) {
      if (get().order === names) set({ order: previous });
      get().toast("error", get().t("errors.reorderInstances"), errMsg(e));
    }
  },

  async updateQueue(name, q) {
    const prev = get().queues[name];
    set({ queues: { ...get().queues, [name]: q } });
    try {
      await get().backend!.updateTaskQueue({ [name]: q });
    } catch (e) {
      if (prev) set({ queues: { ...get().queues, [name]: prev } });
      get().toast("error", get().t("errors.updateQueue"), errMsg(e));
    }
  },

  async toggleScheduler() {
    try {
      await get().backend!.updateSchedulerState(get().schedulerRunning ? "stop" : "start");
    } catch (e) {
      get().toast("error", get().t("errors.toggleScheduler"), errMsg(e));
    }
  },

  async resetQueue(name) {
    try {
      await get().backend!.resetQueue(name);
    } catch (e) {
      get().toast("error", get().t("errors.resetQueue"), errMsg(e));
    }
  },

  async toggleInstance(name) {
    try {
      await get().backend!.updateSchedulerState(get().states[name] === "running" ? "stop" : "start", name);
    } catch (e) {
      get().toast("error", get().t("errors.toggleInstance"), errMsg(e));
    }
  },

  async updateRepoFor(name, silent = false) {
    const s = get();
    if (s.updating[name]) return;
    set({ updating: { ...s.updating, [name]: true } });
    try {
      const changed = await s.backend!.updateRepo(name);
      if (changed) {
        await get().loadInstance(name);
        get().toast("success", `${name} · ${get().t("update.updated")}`);
      } else if (!silent) {
        get().toast("success", `${name} · ${get().t("update.upToDate")}`);
      }
      set({ updated: { ...get().updated, [name]: true } });
    } catch (e) {
      set({ updated: { ...get().updated, [name]: false } });
      get().toast("error", `${name} · ${get().t("update.failed")}`, errMsg(e));
    } finally {
      set({ updating: { ...get().updating, [name]: false } });
    }
  },

  async saveSettings(patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    const { shortcutErrors: _, ...savedSettings } = settings;
    const payload = { language: get().lang, ...savedSettings };
    settingsSave = settingsSave.then(async () => {
      try {
        await get().backend!.updateSettings(payload);
        if ("schedulerShortcut" in patch || "stopForegroundShortcut" in patch) {
          const { shortcutErrors } = await get().backend!.fetchSettings();
          set({ settings: { ...get().settings, shortcutErrors } });
        }
      } catch (e) {
        get().toast("error", get().t("errors.saveSettings"), errMsg(e));
      }
    });
    await settingsSave;
  },

  async setLang(lang) {
    set({ lang });
    await get().saveSettings({});
  },

  async checkForAppUpdates(manual = false) {
    if (platform() !== "windows" || get().update.status === "checking" || get().update.phase) return;
    set({ update: { ...get().update, confirmed: false, error: "", manual, status: "checking" } });
    // Never leave the UI stuck in "checking" if the backend stays silent
    const check = get().update;
    setTimeout(() => { if (get().update === check) set({ update: { ...check, status: "unknown" } }); }, 20000);
    try {
      await get().backend!.startAppUpdate(manual);
    } catch (e) {
      set({ update: { ...get().update, status: "error", error: errMsg(e) } });
    }
  },

  setUpdatePhase: (p) => set({ update: { ...get().update, phase: p } }),
  sendUpdate(type, data) {
    try {
      get().backend!.send(type, data);
      return true;
    } catch (e) {
      get().toast("error", get().t("errors.sendUpdate"), errMsg(e));
      return false;
    }
  },

  toast(kind, title, desc, ms) {
    const id = toastSeq++;
    set({ toasts: [...get().toasts, { id, kind, title, desc }].slice(-4) });
    const life = ms ?? (kind === "loading" ? 0 : kind === "error" ? 5200 : 3000);
    if (life) setTimeout(() => get().dismissToast(id), life);
    return id;
  },
  patchToast(id, t, ms = 3000) {
    set({ toasts: get().toasts.map((x) => (x.id === id ? { ...x, ...t } : x)) });
    if (ms) setTimeout(() => get().dismissToast(id), ms);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),

  setActive: (name) => set({ active: name }),
  setTab: (inst, tab) => set({ tabs: { ...get().tabs, [inst]: tab } }),
  openSettings: (section, create = false) =>
    set({ settingsOpen: true, settingsSection: section ?? get().settingsSection, createOpen: create }),
  closeSettings: () => set({ settingsOpen: false }),
  setSection: (s) => set({ settingsSection: s, createOpen: false }),
  setCreateOpen: (v) => set({ createOpen: v }),
  // The chosen action is saved before it runs, so the prompt never shows again
  // unless saving failed. "cancel" leaves the window and the preference alone.
  async resolveClose(action) {
    set({ closePrompt: false });
    if (action === "cancel") { void App.ResolveClose(action).catch(() => {}); return; }
    await get().saveSettings({ closeAction: action });
    try {
      await App.ResolveClose(action);
    } catch (e) {
      get().toast("error", get().t("errors.resolveClose"), errMsg(e));
    }
  },
  setTheme: (theme) => { localStorage.setItem(LS.theme, theme); set({ theme }); },
  setReduceMotion: (v) => { localStorage.setItem(LS.motion, v ? "1" : "0"); set({ reduceMotion: v }); },
  clearLogs: (name) => set({ logs: { ...get().logs, [name]: [] }, logBase: { ...get().logBase, [name]: 0 } }),
}));

/* ───── Translation helpers (port of i18n/useTranslation) ───── */
export function makeTr(tr: Translation | undefined) {
  return {
    menu: (m: string) => tr?.[m]?.name || m,
    task: (m: string, t: string) => tr?.[m]?.tasks?.[t]?.name || t,
    group: (m: string, t: string, g: string) => tr?.[m]?.tasks?.[t]?.groups?.[g]?.name || g,
    groupHelp: (m: string, t: string, g: string) => tr?.[m]?.tasks?.[t]?.groups?.[g]?.help || "",
    item: (m: string, t: string, g: string, i: string) => tr?.[m]?.tasks?.[t]?.groups?.[g]?.items?.[i]?.name || i,
    itemHelp: (m: string, t: string, g: string, i: string) => tr?.[m]?.tasks?.[t]?.groups?.[g]?.items?.[i]?.help || "",
    option: (m: string, t: string, g: string, i: string, o: string) => tr?.[m]?.tasks?.[t]?.groups?.[g]?.items?.[i]?.options?.[o] || o,
  };
}

/** Finds the menu that owns a task (skipping Project) */
export function menuOfTask(layout: Layout, inst: string, task: string) {
  const l = layout[inst];
  if (!l) return undefined;
  return Object.keys(l).find((m) => m !== "Project" && task in l[m]);
}

/** Subscribes to the language so callers re-render when it changes */
export const useT = () => {
  const lang = useApp((s) => s.lang);
  return useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
};
export const useLang = () => useApp((s) => s.lang);
