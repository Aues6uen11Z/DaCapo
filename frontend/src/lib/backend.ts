// Backend gateway: talks to the real DaCapo Go backend (Gin :48596 + WS),
// uses Wails bindings for native features, and falls back to a demo backend.
import { App } from "../../bindings/dacapo/backend/app";
import { Browser } from "@wailsio/runtime";
import type {
  ReqFromLocal, ReqFromRemote, ReqFromTemplate, ReqUpdateInstance, RspApi,
  RspGetInstance, RspSettings, RspWSMessage, TaskQueue, Translation,
} from "./types";
import { createMockBackend } from "./mock";
import { detectLang, translate } from "./i18n";

export interface Backend {
  mode: "live" | "demo";
  fetchInstance(name?: string): Promise<RspGetInstance>;
  createLocalInstance(d: ReqFromLocal): Promise<void>;
  createTemplateInstance(d: ReqFromTemplate): Promise<void>;
  createRemoteInstance(d: ReqFromRemote): Promise<void>;
  updateInstance(name: string, d: ReqUpdateInstance): Promise<Translation | undefined>;
  deleteInstance(name: string): Promise<void>;
  updateInstanceOrder(names: string[]): Promise<void>;
  fetchTemplates(): Promise<string[]>;
  deleteTemplate(name: string): Promise<void>;
  updateTaskQueue(queues: Record<string, TaskQueue>): Promise<void>;
  getTaskQueue(name: string): Promise<void>;
  /** Rebuild the queue from the active flag and priority of the saved tasks; refused while running or updating. */
  resetQueue(name?: string): Promise<void>;
  updateSchedulerState(type: "start" | "stop", instanceName?: string): Promise<void>;
  updateRepo(name: string): Promise<boolean>;
  fetchSettings(): Promise<RspSettings>;
  updateSettings(s: Partial<RspSettings>): Promise<void>;
  startAppUpdate(manual?: boolean): Promise<void>;
  /** Scheduler messages go to onMsg, app-update messages to onUpd. Returns unsubscribe. */
  connect(onMsg: (m: RspWSMessage) => void, onUpd: (type: string, data: unknown) => void): () => void;
  send(type: string, data: unknown): void;
  getVersion(): Promise<string>;
  selectDir(): Promise<string>;
  selectFile(): Promise<string>;
  openFileExplorer(a: string, b: string, c: string): Promise<void>;
  openURL(url: string): void;
}

// Access token for LAN mode. Empty in local mode, so no credential is sent.
let accessToken = import.meta.env.VITE_DACAPO_ACCESS_TOKEN || "";

/**
 * True when running inside the Wails webview; false in a plain browser. Importing
 * the runtime creates an empty `window._wails`, so only the bridge's `environment`
 * (which carries the OS) proves the native side is there.
 */
export const inWails = (): boolean => Boolean((window as unknown as { _wails?: { environment?: unknown } })._wails?.environment);

// The page origin is available before Wails injects its bridge after navigation.
const wailsOrigin = location.protocol === "wails:" || location.hostname === "wails.localhost";
const API = wailsOrigin ? "http://localhost:48596/api" : "/api";
const WS = wailsOrigin ? "ws://localhost:48596/api/ws" : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws`;

async function request(method: string, path: string, body?: unknown, query?: Record<string, string>) {
  const qs = query ? "?" + new URLSearchParams(query).toString() : "";
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  // WebSocket upgrade cannot set headers, so the token travels as a query param there.
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;
  const res = await fetch(API + path + qs, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || data.detail || res.statusText);
  return data;
}

async function call<T = unknown>(method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<T> {
  const data: RspApi & T = await request(method, path, body, query);
  if (data.code !== 0) throw new Error(data.detail || data.message || "Request failed");
  return data;
}

const isUpdateMessage = (d: unknown): d is { type: string; data?: unknown; message?: string } => {
  if (!d || typeof d !== "object") return false;
  const t = (d as { type?: unknown }).type;
  return typeof t === "string" && (t.startsWith("update_") || t.includes("restart") || t.includes("upgrade"));
};

function createLiveBackend(): Backend {
  let ws: WebSocket | null = null;
  const msgCbs = new Set<(m: RspWSMessage) => void>();
  const updCbs = new Set<(type: string, data: unknown) => void>();

  const open = () => {
    if ((!msgCbs.size && !updCbs.size) || (ws && ws.readyState !== WebSocket.CLOSED)) return;
    ws = new WebSocket(accessToken ? `${WS}?token=${encodeURIComponent(accessToken)}` : WS);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (isUpdateMessage(data)) updCbs.forEach((cb) => cb(data.type, data.data ?? data.message));
        else msgCbs.forEach((cb) => cb(data as RspWSMessage));
      } catch (e) {
        console.error("Bad WS message", e);
      }
    };
    // Same policy as before: reconnect after 5s while someone is listening
    ws.onclose = () => { if (msgCbs.size || updCbs.size) setTimeout(open, 5000); };
  };

  return {
    mode: "live",
    fetchInstance: (name) => call<RspGetInstance>("GET", name ? `/instance/${encodeURIComponent(name)}` : "/instance"),
    createLocalInstance: async (d) => { await call("POST", "/instance/local", d); },
    createTemplateInstance: async (d) => { await call("POST", "/instance/template", d); },
    createRemoteInstance: async (d) => { await call("POST", "/instance/remote", d); },
    updateInstance: async (name, d) =>
      (await call<{ translation?: Translation }>("PATCH", `/instance/${encodeURIComponent(name)}`, d)).translation,
    deleteInstance: async (name) => { await call("DELETE", `/instance/${encodeURIComponent(name)}`); },
    updateInstanceOrder: async (names) => { await call("PATCH", "/instance/order", { names }); },
    fetchTemplates: async () => (await call<{ templates: string[] }>("GET", "/template")).templates ?? [],
    deleteTemplate: async (name) => { await call("DELETE", `/template/${encodeURIComponent(name)}`); },
    updateTaskQueue: async (queues) => { await call("PATCH", "/scheduler/queue", { queues }); },
    getTaskQueue: async (name) => { await call("GET", `/scheduler/queue/${encodeURIComponent(name)}`); },
    resetQueue: async (name) => { await call("POST", "/scheduler/queue/reset", {}, name ? { instance_name: name } : undefined); },
    updateSchedulerState: async (type, instanceName) => {
      await call("PATCH", "/scheduler/state", { type, instance_name: instanceName });
    },
    updateRepo: async (name) => (await call<{ is_updated: boolean }>("GET", `/updater/${encodeURIComponent(name)}`)).is_updated,
    fetchSettings: () => request("GET", "/settings"),
    updateSettings: async (s) => { await call("PATCH", "/settings", s); },
    startAppUpdate: async (manual = false) => {
      if (ws?.readyState !== WebSocket.OPEN) throw new Error("WebSocket is not connected");
      await call("POST", "/app/check-update", {}, manual ? { manual: "true" } : undefined);
    },
    connect(onMsg, onUpd) {
      msgCbs.add(onMsg); updCbs.add(onUpd); open();
      return () => { msgCbs.delete(onMsg); updCbs.delete(onUpd); };
    },
    send(type, data) {
      if (ws?.readyState !== WebSocket.OPEN) throw new Error("WebSocket is not connected");
      ws.send(JSON.stringify({ type, data }));
    },
    getVersion: async () => inWails() ? (await App.GetVersion()) ?? "*" : "0.0.0-dev",
    selectDir: async () => inWails() ? App.SelectDir() : window.prompt(translate(detectLang(), "browser.directory")) || "",
    selectFile: async () => inWails() ? App.SelectFile() : window.prompt(translate(detectLang(), "browser.file")) || "",
    openFileExplorer: async (a, b, c) => {
      if (inWails()) await App.OpenFileExplorer(a, b, c);
      else window.prompt(translate(detectLang(), "browser.logPath"), b ? (b.startsWith("/") ? b : `${a}/${b}`) : `logs/${c}`);
    },
    openURL: (url) => {
      if (inWails()) void Browser.OpenURL(url);
      else window.open(url, "_blank", "noopener");
    },
  };
}

async function ping(timeout: number) {
  const ctl = new AbortController();
  const id = setTimeout(() => ctl.abort(), timeout);
  try {
    await fetch(`${API}/settings`, { signal: ctl.signal, headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(id);
  }
}

/** Live when the Go backend answers; demo otherwise (or with ?demo in the URL). */
export async function createBackend(): Promise<Backend> {
  if (new URLSearchParams(window.location.search).has("demo")) return createMockBackend();
  const wails = inWails();
  if (wails) {
    try {
      // Must happen before the first request: LAN mode rejects calls without it.
      accessToken = await App.GetAccessToken();
    } catch {
      // Browser development mode has no Wails bridge.
    }
  }
  const attempts = wails ? 6 : 1;
  for (let i = 0; i < attempts; i++) {
    if (await ping(wails ? 1500 : 900)) return createLiveBackend();
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 400));
  }
  return wails ? createLiveBackend() : createMockBackend();
}
