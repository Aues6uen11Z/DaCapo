// Types mirrored from the original frontend (services/response.ts & request.ts)

export interface Item {
  type: string;
  value: unknown;
  help?: string;
  option?: unknown[];
  hidden?: boolean;
  disabled?: boolean;
}
export type Group = Record<string, Item>;
export type Task = Record<string, Group>;
export type Menu = Record<string, Task>;
export type Instance = Record<string, Menu>;
export type Layout = Record<string, Instance>;

export interface TaskQueue {
  running: string;
  waiting: string[];
  stopped: string[];
}

export interface RspApi {
  code: number;
  message: string;
  detail: string;
}

export interface TranslationItem {
  name: string;
  help?: string;
  options?: Record<string, string>;
}
export interface TranslationGroup {
  name: string;
  help?: string;
  items: Record<string, TranslationItem>;
}
export interface TranslationTask {
  name: string;
  groups: Record<string, TranslationGroup>;
}
export interface TranslationMenu {
  name: string;
  tasks: Record<string, TranslationTask>;
}
export type Translation = Record<string, TranslationMenu>;

export interface RspGetInstance {
  working_template: string[];
  ready: Record<string, boolean>;
  layout: Layout;
  translation: Record<string, Translation>;
  state?: string;
  errors?: Record<string, string>;
}

export interface RspWSMessage {
  type: "queue" | "log" | "state" | "file_change" | "instances_changed";
  instance_name: string;
  content?: string;
  queue?: TaskQueue;
  state?: string;
  filename?: string;
  timestamp?: number;
}

/** What the close button does on Windows; "ask" prompts until the user chooses. */
export type CloseAction = "ask" | "background" | "quit";

export interface RspSettings {
  language: string;
  runOnStartup: boolean;
  schedulerCron: string;
  schedulerShortcut: string;
  stopForegroundShortcut: string;
  /** Desktop registration errors keyed by shortcut setting; empty in browser mode. */
  shortcutErrors: Record<string, string>;
  autoActionTrigger: string;
  autoActionCron: string;
  autoActionType: string;
  maxBgConcurrent: number;
  serverChanSendKey: string;
  /** Listen on 0.0.0.0 instead of 127.0.0.1; requires a non-empty accessToken. */
  listenRemote: boolean;
  /** Bearer token for API and WebSocket requests; empty means no auth (local mode). */
  accessToken: string;
  /** Register DaCapo to launch at login. */
  autoStart: boolean;
  /** Behaviour of the window close button on Windows. */
  closeAction: CloseAction;
}

export interface UpdateProgressData {
  progress: number;
  description: string;
}

export interface ReqFromLocal {
  instance_name: string;
  template_name: string;
  template_path: string;
}
export interface ReqFromTemplate {
  instance_name: string;
  template_name: string;
}
export interface ReqFromRemote {
  instance_name: string;
  template_name: string;
  url: string;
  local_path: string;
  template_rel_path: string;
  branch: string;
}
export interface ReqUpdateInstance {
  menu: string;
  task: string;
  group: string;
  item: string;
  value: unknown;
}

/** pending | running | updating | failed  (backend model/scheduler.go) */
export type InstanceState = "pending" | "running" | "updating" | "failed" | string;
