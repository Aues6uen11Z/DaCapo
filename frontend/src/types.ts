export type ItemType =
  | "input"
  | "select"
  | "checkbox"
  | "folder"
  | "file"
  | "priority"
  | "cron";

export interface Item {
  type: ItemType;
  value: unknown;
  help?: string;
  option?: unknown[];
  hidden?: boolean;
  disabled?: boolean;
}

/** `_help` is a special pseudo-item that stores the group description */
export type Group = Record<string, Item>;
export type Task = Record<string, Group>;
export type Menu = Record<string, Task>;
 /** menuName -> tasks. The first menu is always `Project` (General + Update) */
export type Layout = Record<string, Menu>;

export interface ItemTranslation {
  name?: string;
  help?: string;
  options?: Record<string, string>;
}
export interface GroupTranslation {
  name?: string;
  help?: string;
  items?: Record<string, ItemTranslation>;
}
export interface TaskTranslation {
  name?: string;
  groups?: Record<string, GroupTranslation>;
}
export interface MenuTranslation {
  name?: string;
  tasks?: Record<string, TaskTranslation>;
}
/** menuName -> translation for the currently selected instance language */
export type InstanceTranslation = Record<string, MenuTranslation>;

export interface InstanceData {
  name: string;
  template: string;
  layout: Layout;
  i18n: Record<string, InstanceTranslation>;
  ready: boolean;
  error?: string;
}

export interface Queue {
  running: string | null;
  waiting: string[];
  stopped: string[];
}

export type InstanceState =
  | "idle"
  | "pending"
  | "running"
  | "updating"
  | "failed"
  | "done";

export interface LogLine {
  id: number;
  text: string;
}

export type AppLanguage = "zh-CN" | "en-US";
export type ThemeMode = "light" | "dark" | "system";

export interface RunStats {
  total: number;
  done: number;
  startedAt: number;
  taskStartedAt: number;
}

export interface AppSettings {
  language: AppLanguage;
  theme: ThemeMode;
  runOnStartup: boolean;
  schedulerCron: string;
  maxBgConcurrent: number;
  autoActionTrigger: "scheduler_end" | "scheduled";
  autoActionCron: string;
  autoActionType: "none" | "close_app" | "hibernate" | "shutdown";
  serverChanSendKey: string;
  listenRemote: boolean;
  accessToken: string;
  autoStart: boolean;
}

export interface Toast {
  id: number;
  type: "positive" | "negative" | "info";
  message: string;
}

export interface CreateInstanceRequest {
  type: "local" | "template" | "remote";
  instanceName: string;
  templateName: string;
  templatePath?: string;
  repoUrl?: string;
  localPath?: string;
  branch?: string;
  templateRelPath?: string;
}
