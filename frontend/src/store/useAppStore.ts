import { create } from "zustand";
import type {
  AppLanguage,
  AppSettings,
  CreateInstanceRequest,
  InstanceData,
  InstanceState,
  InstanceTranslation,
  Layout,
  LogLine,
  Queue,
  RunStats,
  ThemeMode,
  Toast,
} from "../types";
import {
  connectWebSocket,
  createLocalInstance,
  createRemoteInstance,
  createTemplateInstance,
  deleteInstance,
  deleteTemplate,
  fetchInstance,
  fetchSettings,
  fetchTemplates,
  getTaskQueue,
  onUpdateMessage,
  sendUpdateMessage,
  setAccessToken,
  startAppUpdate,
  updateInstance,
  updateInstanceOrder,
  updateRepo as updateRepoApi,
  updateSchedulerState,
  updateSettings,
  updateTaskQueue,
} from "../services/api";
import type { RspWSMessage, TaskQueue } from "../services/response";
import { dictionaries, format, type Dictionary } from "../i18n";
import { App } from "../../bindings/dacapo/backend/app";
import { Window } from "@wailsio/runtime";
import { applyThemeClass } from "../utils/theme";

export const APP_VERSION = "DaCapo";

/* ---------- helpers ---------- */
export function buildQueue(layout: Layout): Queue {
  const entries: Array<{ task: string; active: boolean; priority: number; index: number }> = [];
  let index = 0;
  for (const [menuName, menu] of Object.entries(layout)) {
    if (menuName === "Project") continue;
    for (const [taskName, task] of Object.entries(menu)) {
      const base = task._Base ?? {};
      entries.push({
        task: taskName,
        active: Boolean(base.active?.value),
        priority: Number(base.priority?.value ?? 0),
        index: index++,
      });
    }
  }
  entries.sort((a, b) => b.priority - a.priority || a.index - b.index);
  return {
    running: null,
    waiting: entries.filter((entry) => entry.active).map((entry) => entry.task),
    stopped: entries.filter((entry) => !entry.active).map((entry) => entry.task),
  };
}

export function findMenuOfTask(layout: Layout, task: string): string | undefined {
  return Object.entries(layout).find(([menuName, menu]) => menuName !== "Project" && task in menu)?.[0];
}

export function isBackground(instance: InstanceData) {
  return Boolean(instance.layout.Project?.General?._Base?.background?.value);
}

const normalizeQueue = (queue?: TaskQueue): Queue => ({
  running: queue?.running || null,
  waiting: queue?.waiting ?? [],
  stopped: queue?.stopped ?? [],
});

const themeKey = "dacapo-theme";

const readTheme = (): ThemeMode => {
  const value = localStorage.getItem(themeKey);
  return value === "light" || value === "dark" || value === "system" ? value : "system";
};

const defaultSettings: AppSettings = {
  language: "zh-CN",
  theme: readTheme(),
  runOnStartup: false,
  schedulerCron: "",
  maxBgConcurrent: 0,
  autoActionTrigger: "scheduler_end",
  autoActionCron: "",
  autoActionType: "none",
  serverChanSendKey: "",
  listenRemote: false,
  accessToken: "",
  autoStart: false,
};

const translationFor = (raw: unknown): InstanceTranslation => (raw ?? {}) as InstanceTranslation;

const instanceLanguage = (layout: Layout): string =>
  String(layout.Project?.General?._Base?.language?.value ?? "English");

const mapInstances = (response: Awaited<ReturnType<typeof fetchInstance>>): InstanceData[] =>
  Object.entries(response.layout).map(([name, rawLayout], index) => {
    const layout = rawLayout as unknown as Layout;
    const translation = translationFor(response.translation?.[name]);
    const language = instanceLanguage(layout);
    return {
      name,
      template: response.working_template[index] ?? "",
      layout,
      i18n: { [language]: translation },
      ready: Boolean(response.ready[name]),
      error: response.errors?.[name],
    };
  });

let logId = 1;
let toastId = 1;
let bootPromise: Promise<void> | null = null;
let updateListenersReady = false;
let settingsSaveTimer: ReturnType<typeof setTimeout> | null = null;

type UpdatePhase = "idle" | "checking" | "up-to-date" | "available" | "progress" | "confirm-upgrade" | "confirm-restart" | "restarting" | "error";

/* ---------- state ---------- */
interface AppState {
  instances: InstanceData[];
  templates: string[];
  workingTemplates: string[];
  activeInstance: string;
  tabs: Record<string, string>;
  queues: Record<string, Queue>;
  states: Record<string, InstanceState>;
  logs: Record<string, LogLine[]>;
  updating: Record<string, boolean>;
  updated: Record<string, boolean>;
  runStats: Record<string, RunStats>;
  sidebarCollapsed: boolean;
  schedulerRunning: boolean;
  settings: AppSettings;
  settingsOpen: boolean;
  settingsTab: "instance" | "general" | "appearance" | "about";
  toasts: Toast[];
  maximized: boolean;
      booted: boolean;
  currentVersion: string;
  appUpdateStatus: "unknown" | "available" | "up-to-date" | "error";
  appUpdateError: string;
  showUpdateDialog: boolean;
  manualUpdate: boolean;
  updatePhase: UpdatePhase;
  updateProgress: number;
  updateDescription: string;
  latestVersion: string;

  t: (path: string, params?: Record<string, string | number>) => string;
  dict: () => Dictionary;
  getInstance: (name: string) => InstanceData | undefined;

  boot: () => Promise<void>;
  refreshInstances: () => Promise<void>;
  loadTemplates: () => Promise<void>;
  removeTemplate: (name: string) => Promise<void>;
  setActiveInstance: (name: string) => void;
  setTab: (instance: string, tab: string) => void;
  reorderInstances: (names: string[]) => Promise<void>;
  updateItem: (instance: string, menu: string, task: string, group: string, item: string, value: unknown) => Promise<void>;
  updateQueue: (instance: string, queue: Partial<Queue>) => void;
  toggleTask: (instance: string, task: string) => void;
  moveAll: (instance: string, to: "waiting" | "stopped") => void;
  startInstance: (name: string) => Promise<void>;
  stopInstance: (name: string, silent?: boolean) => Promise<void>;
  toggleScheduler: () => Promise<void>;
  updateRepo: (name: string) => Promise<void>;
  createInstance: (request: CreateInstanceRequest) => Promise<boolean>;
  removeInstance: (name: string) => Promise<void>;
  setReady: (name: string, ready: boolean) => Promise<void>;
  setAllReady: (ready: boolean) => Promise<void>;
  setSettings: (patch: Partial<AppSettings>) => void;
  setLanguage: (lang: AppLanguage) => void;
  openSettings: (tab?: "instance" | "general" | "appearance" | "about") => void;
  closeSettings: () => void;
  appendLog: (instance: string, text: string) => void;
  clearLog: (instance: string) => void;
  toast: (type: Toast["type"], message: string) => void;
  dismissToast: (id: number) => void;
  setMaximized: (v: boolean) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleSidebar: () => void;
  setMinimized: () => void;
  hideWindow: () => void;
  checkForAppUpdates: (manual?: boolean) => Promise<void>;
  closeUpdateDialog: () => void;
  respondToUpgrade: (confirmed: boolean) => void;
  respondToRestart: (confirmed: boolean) => void;
}

export const useAppStore = create<AppState>()((set, get) => {
  const pushLog = (instance: string, text: string, withTimestamp = false) => {
    if (!instance || !text) return;
    const line: LogLine = {
      id: logId++,
      text: withTimestamp ? `${new Date().toISOString()} | ${text}` : text,
    };
    set((state) => {
      const previous = state.logs[instance] ?? [];
      const next = previous.length >= 5000 ? [...previous.slice(-4500), line] : [...previous, line];
      return { logs: { ...state.logs, [instance]: next } };
    });
  };

  const tr = (path: string, params?: Record<string, string | number>) => {
    const dict = dictionaries[get().settings.language] as unknown as Record<string, unknown>;
    const value = path
      .split(".")
      .reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), dict);
    return typeof value === "string" ? format(value, params) : path;
  };

  const notify = (type: Toast["type"], message: string) => {
    const id = toastId++;
    set((state) => ({ toasts: [...state.toasts.slice(-4), { id, type, message }] }));
    setTimeout(() => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })), 3600);
  };

  const persistSettings = () => {
    if (settingsSaveTimer) clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(() => {
      const settings = get().settings;
      updateSettings({
      language: settings.language,
      runOnStartup: settings.runOnStartup,
      schedulerCron: settings.schedulerCron,
      autoActionTrigger: settings.autoActionTrigger,
      autoActionCron: settings.autoActionCron,
      autoActionType: settings.autoActionType,
      maxBgConcurrent: settings.maxBgConcurrent,
      serverChanSendKey: settings.serverChanSendKey,
      listenRemote: settings.listenRemote,
      accessToken: settings.accessToken,
      autoStart: settings.autoStart,
      }).catch((error) => notify("negative", error instanceof Error ? error.message : String(error)));
    }, 350);
  };

  const applyInstanceState = (name: string, state: string) => {
    if (!name) {
      set({ schedulerRunning: state === "running" });
      return;
    }
    const previous = get().states[name];
    const mapped: InstanceState =
      state === "running" || state === "updating" || state === "failed"
        ? state
        : "idle";
    set((current) => {
      const queue = current.queues[name] ?? { running: null, waiting: [], stopped: [] };
      const total = Math.max(current.runStats[name]?.total ?? 0, queue.waiting.length + queue.stopped.length + (queue.running ? 1 : 0));
      return {
        states: { ...current.states, [name]: mapped },
        runStats: mapped === "running"
          ? {
              ...current.runStats,
              [name]: {
                total,
                done: previous === "running" ? (current.runStats[name]?.done ?? 0) : 0,
                startedAt: previous === "running" ? (current.runStats[name]?.startedAt ?? Date.now()) : Date.now(),
                taskStartedAt: Date.now(),
              },
            }
          : current.runStats,
      };
    });
  };

  const refreshInstances = async () => {
    const response = await fetchInstance();
    const instances = mapInstances(response);
    set((current) => {
      const queues = { ...current.queues };
      const states = { ...current.states };
      const logs = { ...current.logs };
      const runStats = { ...current.runStats };
      for (const instance of instances) {
        queues[instance.name] ??= buildQueue(instance.layout);
        states[instance.name] ??= "idle";
        logs[instance.name] ??= [];
        runStats[instance.name] ??= {
          total: queues[instance.name].waiting.length + queues[instance.name].stopped.length,
          done: 0,
          startedAt: 0,
          taskStartedAt: 0,
        };
      }
      return {
        instances,
        workingTemplates: response.working_template,
        queues,
        states,
        logs,
        runStats,
        activeInstance: instances.some((item) => item.name === current.activeInstance) ? current.activeInstance : "",
      };
    });
  };

  const initUpdateListeners = () => {
    if (updateListenersReady) return;
    updateListenersReady = true;
    onUpdateMessage("update_check_complete", (raw) => {
      const data = raw as { has_update: boolean; current_version: string; latest_version: string };
      set({
        currentVersion: data.current_version,
        latestVersion: data.latest_version,
        appUpdateStatus: data.has_update ? "available" : "up-to-date",
        updatePhase: data.has_update ? "available" : "up-to-date",
      });
    });
    onUpdateMessage("update_confirm_upgrade", (raw) => {
      set({
        appUpdateStatus: "available",
        showUpdateDialog: true,
        updatePhase: "confirm-upgrade",
        updateDescription: String(raw ?? ""),
      });
    });
    onUpdateMessage("update_progress", (raw) => {
      const data = raw as { progress?: number; description?: string };
      set({
        showUpdateDialog: true,
        updatePhase: "progress",
        updateProgress: Number(data?.progress ?? 0),
        updateDescription: String(data?.description ?? ""),
      });
    });
    onUpdateMessage("update_confirm_restart", () => {
      set({ showUpdateDialog: true, updatePhase: "confirm-restart", updateProgress: 1 });
    });
    onUpdateMessage("update_restart_started", () => set({ updatePhase: "restarting" }));
    onUpdateMessage("update_complete", () => set({ appUpdateStatus: "up-to-date", updatePhase: "up-to-date" }));
    onUpdateMessage("update_error", (raw) => {
      const message = String(raw ?? "Update error");
      set({ appUpdateStatus: "error", appUpdateError: message, updatePhase: "error", showUpdateDialog: get().showUpdateDialog, updateDescription: message });
    });
  };

  return {
    instances: [],
    templates: [],
    workingTemplates: [],
    activeInstance: "",
    tabs: {},
    queues: {},
    states: {},
    logs: {},
    updating: {},
    updated: {},
    runStats: {},
    sidebarCollapsed: false,
    schedulerRunning: false,
    settings: defaultSettings,
    settingsOpen: false,
    settingsTab: "instance",
    toasts: [],
    maximized: false,
          booted: false,
    currentVersion: "",
    appUpdateStatus: "unknown",
    appUpdateError: "",
    showUpdateDialog: false,
    manualUpdate: false,
    updatePhase: "idle",
    updateProgress: 0,
    updateDescription: "",
    latestVersion: "",

    t: tr,
    dict: () => dictionaries[get().settings.language],
    getInstance: (name) => get().instances.find((instance) => instance.name === name),
    refreshInstances,

    boot: async () => {
      if (get().booted) return;
      if (bootPromise) return bootPromise;
      bootPromise = (async () => {
        try {
          try {
            setAccessToken(await App.GetAccessToken());
          } catch {
            // Browser development mode has no Wails bridge.
          }

          const saved = await fetchSettings();
          const language: AppLanguage = saved.language === "zh-CN" || saved.language === "en-US" ? saved.language : "zh-CN";
          set((current) => ({
            settings: {
              ...current.settings,
              language,
              runOnStartup: saved.runOnStartup,
              schedulerCron: saved.schedulerCron,
              maxBgConcurrent: saved.maxBgConcurrent,
              autoActionTrigger: saved.autoActionTrigger === "scheduled" ? "scheduled" : "scheduler_end",
              autoActionCron: saved.autoActionCron,
              autoActionType:
                saved.autoActionType === "close_app" || saved.autoActionType === "hibernate" || saved.autoActionType === "shutdown"
                  ? saved.autoActionType
                  : "none",
              serverChanSendKey: saved.serverChanSendKey,
              listenRemote: saved.listenRemote,
              accessToken: saved.accessToken,
              autoStart: saved.autoStart,
            },
          }));
          applyThemeClass(get().settings.theme);

          try {
            set({ currentVersion: await App.GetVersion() });
          } catch {
            set({ currentVersion: "unknown" });
          }

          await Promise.all([refreshInstances(), get().loadTemplates()]);
          initUpdateListeners();
          connectWebSocket((message: RspWSMessage) => {
            if (message.type === "queue" && message.instance_name) {
              set((state) => {
                const name = message.instance_name;
                const previous = state.queues[name];
                const next = normalizeQueue(message.queue);
                const completed = previous?.running && !next.running;
                const stats = state.runStats[name];
                return {
                  queues: { ...state.queues, [name]: next },
                  runStats: stats
                    ? {
                        ...state.runStats,
                        [name]: {
                          ...stats,
                          total: Math.max(stats.total, next.waiting.length + next.stopped.length + (next.running ? 1 : 0)),
                          done: stats.done + (completed ? 1 : 0),
                        },
                      }
                    : state.runStats,
                };
              });
            } else if (message.type === "state" && message.state) {
              applyInstanceState(message.instance_name, message.state);
            } else if (message.type === "log" && message.instance_name && message.content) {
              pushLog(message.instance_name, message.content);
            } else if (message.type === "file_change" && message.instance_name) {
              get().refreshInstances().catch(() => {});
            } else if (message.type === "instances_changed") {
              get().refreshInstances().catch(() => {});
            }
          });
          set({ booted: true });
          get().checkForAppUpdates(false).catch(() => {});
        } catch (error) {
          notify("negative", error instanceof Error ? error.message : String(error));
          set({ booted: true });
        }
      })();
      return bootPromise;
    },

    loadTemplates: async () => {
      try {
        set({ templates: await fetchTemplates() });
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
      }
    },

    removeTemplate: async (name) => {
      try {
        await deleteTemplate(name);
        set((state) => ({ templates: state.templates.filter((template) => template !== name) }));
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
      }
    },

    setActiveInstance: (name) => set({ activeInstance: name }),
    setTab: (instance, tab) => set((state) => ({ tabs: { ...state.tabs, [instance]: tab } })),
    reorderInstances: async (names) => {
      set((state) => ({
        instances: names.map((name) => state.instances.find((instance) => instance.name === name)).filter((instance): instance is InstanceData => Boolean(instance)),
      }));
      try {
        await updateInstanceOrder(names);
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
        await get().refreshInstances();
      }
    },

    updateItem: async (instance, menu, task, group, item, value) => {
      set((state) => ({
        instances: state.instances.map((entry) => {
          if (entry.name !== instance) return entry;
          const layout = { ...entry.layout };
          layout[menu] = { ...layout[menu] };
          layout[menu][task] = { ...layout[menu][task] };
          layout[menu][task][group] = { ...layout[menu][task][group] };
          layout[menu][task][group][item] = { ...layout[menu][task][group][item], value };
          return { ...entry, layout };
        }),
      }));
      try {
        const translation = await updateInstance(instance, { menu, task, group, item, value });
        if (translation) {
          set((state) => ({
            instances: state.instances.map((entry) => (entry.name === instance ? { ...entry, i18n: { [String(value)]: translation as InstanceTranslation } } : entry)),
          }));
        }
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
        await get().refreshInstances();
      }
    },

    updateQueue: (instance, queue) => {
      const current = get().queues[instance];
      if (!current) return;
      const next = { ...current, ...queue };
      set((state) => ({ queues: { ...state.queues, [instance]: next } }));
      updateTaskQueue({ [instance]: { ...next, running: next.running ?? "" } }).catch((error) => notify("negative", error instanceof Error ? error.message : String(error)));
    },

    toggleTask: (instance, task) => {
      const queue = get().queues[instance];
      if (!queue || queue.running === task) return;
      const waiting = queue.waiting.includes(task);
      get().updateQueue(instance, {
        waiting: waiting ? queue.waiting.filter((name) => name !== task) : [...queue.waiting, task],
        stopped: waiting ? [...queue.stopped, task] : queue.stopped.filter((name) => name !== task),
      });
    },

    moveAll: (instance, to) => {
      const queue = get().queues[instance];
      if (!queue) return;
      if (to === "stopped") {
        get().updateQueue(instance, { waiting: [], stopped: [...queue.stopped, ...queue.waiting] });
      } else {
        get().updateQueue(instance, { waiting: [...queue.waiting, ...queue.stopped], stopped: [] });
      }
    },

    startInstance: async (name) => {
      try {
        await updateSchedulerState("start", name);
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
      }
    },

    stopInstance: async (name, silent = false) => {
      try {
        await updateSchedulerState("stop", name);
        if (!silent) notify("info", tr("toast.instanceStop", { name }));
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
      }
    },

    toggleScheduler: async () => {
      try {
        const running = get().schedulerRunning;
        await updateSchedulerState(running ? "stop" : "start");
        notify("info", tr(running ? "toast.schedulerDone" : "toast.schedulerStart"));
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
      }
    },

    updateRepo: async (name) => {
      if (get().updating[name] || get().updated[name]) return;
      set((state) => ({ updating: { ...state.updating, [name]: true } }));
      try {
        const changed = await updateRepoApi(name);
        set((state) => ({ updated: { ...state.updated, [name]: true } }));
        if (changed) await get().refreshInstances();
        notify("positive", tr(changed ? "toast.repoUpdated" : "toast.repoUpToDate", { name }));
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
        set((state) => ({ updated: { ...state.updated, [name]: false } }));
      } finally {
        set((state) => ({ updating: { ...state.updating, [name]: false } }));
      }
    },

    createInstance: async (request) => {
      const name = request.instanceName.trim();
      if (!name) {
        notify("negative", tr("toast.nameRequired"));
        return false;
      }
      if (get().instances.some((instance) => instance.name === name)) {
        notify("negative", tr("toast.nameExists"));
        return false;
      }
      if (!request.templateName.trim()) {
        notify("negative", tr("toast.templateRequired"));
        return false;
      }
      try {
        if (request.type === "local") {
          await createLocalInstance({
            instance_name: name,
            template_name: request.templateName,
            template_path: request.templatePath ?? "",
          });
        } else if (request.type === "remote") {
          await createRemoteInstance({
            instance_name: name,
            template_name: request.templateName,
            url: request.repoUrl ?? "",
            local_path: request.localPath ?? "",
            template_rel_path: request.templateRelPath ?? "",
            branch: request.branch ?? "",
          });
        } else {
          await createTemplateInstance({ instance_name: name, template_name: request.templateName });
        }
        await getTaskQueue(name);
        await Promise.all([get().refreshInstances(), get().loadTemplates()]);
        set({ activeInstance: name });
        notify("positive", tr("toast.created", { name }));
        return true;
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
        return false;
      }
    },

    removeInstance: async (name) => {
      try {
        await deleteInstance(name);
        await get().refreshInstances();
        notify("info", tr("toast.removed", { name }));
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
      }
    },

    setReady: async (name, ready) => {
      set((state) => ({ instances: state.instances.map((instance) => (instance.name === name ? { ...instance, ready } : instance)) }));
      try {
        await updateInstance(name, { menu: "Project", task: "General", group: "_Base", item: "ready", value: ready });
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
        set((state) => ({ instances: state.instances.map((instance) => (instance.name === name ? { ...instance, ready: !ready } : instance)) }));
      }
    },

    setAllReady: async (ready) => {
      set((state) => ({ instances: state.instances.map((instance) => ({ ...instance, ready })) }));
      try {
        await Promise.all(get().instances.map((instance) => updateInstance(instance.name, { menu: "Project", task: "General", group: "_Base", item: "ready", value: ready })));
      } catch (error) {
        notify("negative", error instanceof Error ? error.message : String(error));
        await get().refreshInstances();
      }
    },

    setSettings: (patch) => {
      set((state) => ({ settings: { ...state.settings, ...patch } }));
      persistSettings();
    },

    setLanguage: (lang) => {
      set((state) => ({ settings: { ...state.settings, language: lang } }));
      persistSettings();
      notify("info", tr("toast.languageChanged"));
    },

    openSettings: (tab) => set({ settingsOpen: true, settingsTab: tab ?? get().settingsTab }),
    closeSettings: () => set({ settingsOpen: false }),

    appendLog: (instance, text) => pushLog(instance, text),
    clearLog: (instance) => set((state) => ({ logs: { ...state.logs, [instance]: [] } })),

    toast: notify,
    dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

    setMaximized: (value) => {
      set({ maximized: value });
      Window.ToggleMaximise();
      Window.IsMaximised().then((actual) => set({ maximized: actual })).catch(() => {});
    },
    setTheme: (theme) => {
      localStorage.setItem(themeKey, theme);
      set((state) => ({ settings: { ...state.settings, theme } }));
      applyThemeClass(theme);
    },
    toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
    setMinimized: () => Window.Minimise(),
    hideWindow: () => Window.Hide(),
  
    checkForAppUpdates: async (manual = false) => {
      set({ manualUpdate: manual, appUpdateError: "", ...(manual ? { showUpdateDialog: true, updatePhase: "checking" as UpdatePhase } : {}) });
      try {
        await startAppUpdate(manual);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        set({ appUpdateStatus: "error", appUpdateError: message, updatePhase: "error", showUpdateDialog: get().showUpdateDialog, updateDescription: message });
      }
    },
    closeUpdateDialog: () => set({ showUpdateDialog: false, manualUpdate: false }),
    respondToUpgrade: (confirmed) => {
      sendUpdateMessage("update_confirm_response", { confirmed });
      if (!confirmed) set({ showUpdateDialog: false, updatePhase: "up-to-date" });
    },
    respondToRestart: (confirmed) => {
      sendUpdateMessage("restart_confirm_response", { confirmed });
      if (!confirmed) set({ showUpdateDialog: false });
    },
  };
});

/** Per-instance template translation helpers. */
export function useInstanceT(instanceName: string) {
  const instance = useAppStore((state) => state.instances.find((item) => item.name === instanceName));
  const language = String(instance?.layout.Project?.General?._Base?.language?.value ?? "English");
  const dict = instance?.i18n?.[language] ?? {};
  const menu = (menuName: string) => dict[menuName];
  const task = (menuName: string, taskName: string) => menu(menuName)?.tasks?.[taskName];
  const group = (menuName: string, taskName: string, groupName: string) => task(menuName, taskName)?.groups?.[groupName];
  const item = (menuName: string, taskName: string, groupName: string, itemName: string) =>
    group(menuName, taskName, groupName)?.items?.[itemName];
  return {
    lang: language,
    menuName: (menuName: string) => menu(menuName)?.name || menuName,
    taskName: (menuName: string, taskName: string) => task(menuName, taskName)?.name || taskName,
    groupName: (menuName: string, taskName: string, groupName: string) => group(menuName, taskName, groupName)?.name || groupName,
    groupHelp: (menuName: string, taskName: string, groupName: string) => group(menuName, taskName, groupName)?.help,
    itemName: (menuName: string, taskName: string, groupName: string, itemName: string) =>
      item(menuName, taskName, groupName, itemName)?.name || itemName,
    itemHelp: (menuName: string, taskName: string, groupName: string, itemName: string) =>
      item(menuName, taskName, groupName, itemName)?.help,
    itemOption: (menuName: string, taskName: string, groupName: string, itemName: string, option: string) =>
      item(menuName, taskName, groupName, itemName)?.options?.[option] || option,
  };
}

export const useT = () => {
  useAppStore((state) => state.settings.language);
  return useAppStore((state) => state.t);
};

















