// In-memory demo backend that mirrors the real DaCapo HTTP/WS API.
// Used automatically when the Go backend (localhost:48596) is unreachable.
import type {
  Group, Instance, Layout, ReqFromLocal, ReqFromRemote, ReqFromTemplate, ReqUpdateInstance,
  RspGetInstance, RspSettings, RspWSMessage, TaskQueue, Translation,
} from "./types";
import type { Backend } from "./backend";

type ItemSpec = [key: string, zh: string, type: string, value: unknown, option?: unknown[], zhHelp?: string, optZh?: Record<string, string>];
interface GroupSpec { key: string; zh: string; help?: string; items: ItemSpec[] }
interface TaskSpec { key: string; zh: string; cmd: string; active?: boolean; pr?: number; groups?: GroupSpec[] }
interface MenuSpec { key: string; zh: string; tasks: TaskSpec[] }
interface InstSpec {
  name: string; tpl: string; bg: boolean; cron: string; dir: string; ready: boolean;
  remote?: { repo: string; env: string }; menus: MenuSpec[];
}

const specs: InstSpec[] = [
  {
    name: "日常巡检", tpl: "DailyOps", bg: false, cron: "0 4 * * *", dir: "D:/Scripts/DailyOps", ready: true,
    remote: { repo: "https://github.com/Aues6uen11Z/DaCapoExample", env: "daily-ops" },
    menus: [
      { key: "Workflow", zh: "工作流", tasks: [
        { key: "SyncAssets", zh: "资源同步", cmd: "py main.py --task sync", pr: 0, groups: [
          { key: "Sync", zh: "同步选项", help: "设置同步来源与校验策略。", items: [
            ["source", "来源目录", "folder", "./workspace/assets"],
            ["mode", "同步模式", "select", "incremental", ["incremental", "full"], undefined, { incremental: "增量同步", full: "完整同步" }],
            ["verify", "校验文件", "checkbox", true],
          ] },
        ] },
        { key: "VerifyEnvironment", zh: "环境检查", cmd: "py main.py --task verify", pr: 7 },
        { key: "BuildReport", zh: "生成报告", cmd: "py main.py --task report", pr: 15, groups: [
          { key: "Output", zh: "输出", items: [["directory", "报告目录", "folder", "./reports"], ["format", "报告格式", "select", "html", ["html", "json"]]] },
        ] },
        { key: "CollectMetrics", zh: "采集指标", cmd: "py main.py --task metrics", pr: 11 },
        { key: "RotateLogs", zh: "轮转日志", cmd: "py main.py --task rotate", pr: 19 },
        { key: "DispatchSummary", zh: "发送摘要", cmd: "py main.py --task summary", pr: 23 },
        { key: "NotifyChannel", zh: "发送通知", cmd: "py main.py --task notify", pr: 25 },
      ] },
      { key: "Maintenance", zh: "维护", tasks: [
        { key: "CleanArchive", zh: "归档清理", cmd: "py main.py --task clean", active: false, pr: 26 },
        { key: "VerifyManifest", zh: "校验清单", cmd: "py main.py --task manifest", active: false, pr: 27 },
        { key: "PruneCache", zh: "清理缓存", cmd: "py main.py --task prune", active: false, pr: 28 },
      ] },
    ],
  },
  {
    name: "备份计划", tpl: "BackupPlan", bg: true, cron: "30 4 * * *", dir: "D:/Scripts/BackupPlan", ready: true,
    menus: [
      { key: "Snapshots", zh: "快照", tasks: [
        { key: "CreateSnapshot", zh: "创建快照", cmd: "py backup.py snapshot", pr: 7, groups: [
          { key: "Storage", zh: "存储", items: [["target", "目标目录", "folder", "D:/Backups"], ["compress", "压缩备份", "checkbox", true]] },
        ] },
        { key: "TestRestore", zh: "验证恢复", cmd: "py backup.py verify", pr: 15 },
        { key: "PruneSnapshots", zh: "轮换快照", cmd: "py backup.py prune", active: false },
      ] },
    ],
  },
  {
    name: "素材整理", tpl: "AssetDesk", bg: false, cron: "", dir: "D:/Scripts/AssetDesk", ready: true,
    menus: [
      { key: "Library", zh: "素材库", tasks: [
        { key: "ScanLibrary", zh: "扫描素材库", cmd: "py library.py scan", pr: 11 },
        { key: "GenerateThumbnails", zh: "生成缩略图", cmd: "py library.py thumbnails", pr: 16 },
        { key: "FindDuplicates", zh: "查找重复项", cmd: "py library.py duplicates", active: false, pr: 26 },
      ] },
    ],
  },
  {
    name: "数据归档", tpl: "DataArchive", bg: true, cron: "0 5 * * *", dir: "D:/Scripts/DataArchive", ready: true,
    menus: [
      { key: "Archive", zh: "归档", tasks: [
        { key: "CollectExports", zh: "收集导出文件", cmd: "py archive.py collect", pr: 11 },
        { key: "RotateArchives", zh: "轮换存档", cmd: "py archive.py rotate", pr: 13 },
      ] },
    ],
  },
  {
    name: "通知检查", tpl: "DailyDigest", bg: true, cron: "0 8 * * *", dir: "D:/Scripts/DailyDigest", ready: false,
    menus: [
      { key: "Notifications", zh: "通知", tasks: [
        { key: "CheckDelivery", zh: "检查通知通道", cmd: "py digest.py check", pr: 6 },
        { key: "Summarize", zh: "汇总运行结果", cmd: "py digest.py summary", pr: 21 },
      ] },
    ],
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const line = (lvl: string, msg: string, timestamp = Date.now()) => `${new Date(timestamp).toTimeString().slice(0, 8)} | ${lvl.padEnd(7)} | ${msg}`;
const humanize = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");

function build(spec: InstSpec, lang = "zh-CN"): { inst: Instance; tr: Translation; queue: TaskQueue } {
  const inst: Instance = {
    Project: {
      General: {
        _Base: {
          language: { type: "select", value: lang, option: ["zh-CN", "en-US"] },
          work_dir: { type: "folder", value: spec.dir },
          background: { type: "checkbox", value: spec.bg },
          config_path: { type: "file", value: "./config/config.json" },
          log_path: { type: "folder", value: "./logs" },
          cron_expr: { type: "cron", value: spec.cron },
          instance_timeout: { type: "timeout", value: 0 },
        },
      },
    },
  };
  if (spec.remote) {
    inst.Project.Update = {
      _Base: {
        repo_url: { type: "input", value: spec.remote.repo, disabled: true },
        branch: { type: "input", value: "master" },
        local_path: { type: "folder", value: spec.dir, disabled: true },
        template_rel_path: { type: "input", value: "./template", disabled: true },
        auto_update: { type: "checkbox", value: true },
        env_name: { type: "input", value: spec.remote.env },
        deps_path: { type: "file", value: "./requirements.txt" },
        python_version: { type: "input", value: spec.remote.env ? "3.11" : "" },
      },
    };
  }
  const zh = lang.startsWith("zh");
  const tr: Translation = {};
  const waiting: { k: string; p: number }[] = [];
  const stopped: string[] = [];
  for (const m of spec.menus) {
    inst[m.key] = {};
    tr[m.key] = { name: zh ? m.zh : m.key, tasks: {} };
    for (const t of m.tasks) {
      const task: Record<string, Group> = {
        _Base: {
          active: { type: "checkbox", value: t.active ?? true },
          priority: { type: "priority", value: t.pr ?? 21 },
          command: { type: "input", value: t.cmd },
        },
      };
      tr[m.key].tasks[t.key] = { name: zh ? t.zh : humanize(t.key), groups: {} };
      for (const g of t.groups ?? []) {
        const group: Group = {};
        const items: Record<string, { name: string; help?: string; options?: Record<string, string> }> = {};
        for (const [k, izh, type, value, option, help, optZh] of g.items) {
          group[k] = { type, value, ...(option ? { option } : {}) };
          items[k] = { name: zh ? izh : k, ...(zh && help ? { help } : {}), ...(zh && optZh ? { options: optZh } : {}) };
        }
        task[g.key] = group;
        tr[m.key].tasks[t.key].groups[g.key] = { name: zh ? g.zh : g.key, ...(zh && g.help ? { help: g.help } : {}), items };
      }
      inst[m.key][t.key] = task;
      if (t.active ?? true) waiting.push({ k: t.key, p: t.pr ?? 21 });
      else stopped.push(t.key);
    }
  }
  waiting.sort((a, b) => a.p - b.p);
  return { inst, tr, queue: { running: "", waiting: waiting.map((w) => w.k), stopped } };
}

const chatter = ["Read manifest in {n}ms", "Checked {n} entries", "Updated local index", "Verified checksums", "Flushed pending writes"];
const openingLog: [string, string][] = [
  ["INFO", "DaCapo runtime initialized"],
  ["INFO", 'Loaded workflow preset "daily-check"'],
  ["DEBUG", "Worker pool ready (2 slots)"],
  ["INFO", "Python 3.11 environment ready"],
  ["INFO", "Loaded 10 tasks from ./config/workspace.yml"],
  ["INFO", "Starting task: SyncAssets"],
  ["DEBUG", "Reading local manifest"],
  ["INFO", "Scanning ./workspace/assets"],
  ["INFO", "Indexed 128 files (74.3 MB)"],
  ["WARN", "Cache is older than 24 hours; refreshing"],
  ["INFO", "Rebuilt file index in 286ms"],
  ["DEBUG", "Comparing modification timestamps"],
  ["INFO", "Found 12 changed assets"],
  ["INFO", "Synced batch 1/3 (4 files)"],
  ["INFO", "Synced batch 2/3 (4 files)"],
  ["INFO", "Verifying remaining checksums"],
];
const DEMO_LANG = "dacapo.demo.language";

export function createMockBackend(): Backend {
  const layout: Layout = {};
  const translation: Record<string, Translation> = {};
  const ready: Record<string, boolean> = {};
  const queues: Record<string, TaskQueue> = {};
  const specByName: Record<string, InstSpec> = {};
  let order: string[] = [];
  let templates = [...specs.map((spec) => spec.tpl), "DaCapoExample"];
  const states: Record<string, string> = {};
  const timers: Record<string, ReturnType<typeof setTimeout>[]> = {};
  let schedulerRunning = false;
  let settings: RspSettings = {
    language: localStorage.getItem(DEMO_LANG) === "en-US" ? "en-US" : "zh-CN", runOnStartup: false, schedulerCron: "0 4 * * *", schedulerShortcut: "F8", stopForegroundShortcut: "F9", shortcutErrors: {}, autoActionTrigger: "scheduler_end",
    autoActionCron: "", autoActionType: "none", maxBgConcurrent: 2, serverChanSendKey: "",
    listenRemote: false, accessToken: "", autoStart: false, closeAction: "ask",
  };
  const listeners = new Set<(m: RspWSMessage) => void>();
  const updListeners = new Set<(type: string, data: unknown) => void>();
  const emit = (m: RspWSMessage) => listeners.forEach((l) => l(m));
  const emitUpd = (type: string, data: unknown) => updListeners.forEach((l) => l(type, data));

  for (const s of specs) {
    const { inst, tr, queue } = build(s, settings.language);
    layout[s.name] = inst; translation[s.name] = tr; ready[s.name] = s.ready; queues[s.name] = queue;
    specByName[s.name] = s; states[s.name] = "pending"; order.push(s.name);
  }
  const archive = specs[3].name;
  states[archive] = "failed";
  // The first instance keeps cycling in the demo so there is always something running to look at.
  const loop = new Set<string>([specs[0].name]);
  const cycle = (n: string) => Object.entries(layout[n] ?? {}).filter(([menu]) => menu !== "Project")
    .flatMap(([, tasks]) => Object.entries(tasks)).filter(([, task]) => task._Base?.active?.value)
    .sort((a, b) => Number(a[1]._Base?.priority?.value ?? 0) - Number(b[1]._Base?.priority?.value ?? 0)).map(([key]) => key);

  const pushQueue = (n: string) => emit({ type: "queue", instance_name: n, queue: clone(queues[n]) });
  const pushState = (n: string, st: string) => { if (n) states[n] = st; emit({ type: "state", instance_name: n, state: st }); };
  const log = (n: string, lvl: string, msg: string) => emit({ type: "log", instance_name: n, content: line(lvl, msg) });
  const later = (n: string, ms: number, fn: () => void) => { (timers[n] ??= []).push(setTimeout(fn, ms)); };
  const clearTimers = (n: string) => { (timers[n] ?? []).forEach(clearTimeout); timers[n] = []; };
  const rand = (a: number, b: number) => Math.floor(a + Math.random() * (b - a));
  const fill = (s: string) => s.replace("{n}", String(rand(30, 220)));

  function finishTask(n: string, onDone?: () => void) {
    const q = queues[n];
    if (q.running) q.stopped.push(q.running);
    q.running = "";
    pushQueue(n);
    later(n, 600, () => runNext(n, onDone));
  }

  function runNext(n: string, onDone?: () => void) {
    const q = queues[n];
    if (!q.waiting.length) {
      const again = loop.has(n) ? cycle(n).filter((key) => q.stopped.includes(key)) : [];
      if (again.length) {
        q.running = ""; pushQueue(n);
        log(n, "INFO", "Run complete; the next cycle starts shortly");
        later(n, 2600, () => {
          const cur = queues[n];
          cur.stopped = cur.stopped.filter((key) => !again.includes(key));
          cur.waiting = again.filter((key) => !cur.waiting.includes(key)).concat(cur.waiting);
          pushQueue(n);
          runNext(n, onDone);
        });
        return;
      }
      q.running = ""; pushQueue(n); pushState(n, "pending");
      log(n, "INFO", "All tasks finished, instance is idle");
      onDone?.();
      return;
    }
    q.running = q.waiting.shift()!;
    pushQueue(n);
    log(n, "INFO", `Now running task: ${q.running}`);
    const steps = rand(6, 12);
    for (let i = 1; i <= steps; i++) {
      later(n, i * rand(700, 1300), () => {
        const r = Math.random();
        if (r < 0.06) log(n, "WARN", "One file was locked; retrying");
        else log(n, "INFO", fill(chatter[rand(0, chatter.length)]));
      });
    }
    later(n, (steps + 1) * 1300, () => {
      log(n, "INFO", `Task ${q.running} completed in ${(steps * 1.1 + Math.random() * 3).toFixed(1)}s`);
      finishTask(n, onDone);
    });
  }

  function startInstance(n: string, onDone?: () => void) {
    if (states[n] === "running") return;
    clearTimers(n);
    pushState(n, "running");
    log(n, "INFO", `Start instance ${n}`);
    later(n, 400, () => runNext(n, onDone));
  }
  function stopInstance(n: string) {
    loop.delete(n);
    clearTimers(n);
    const q = queues[n];
    if (q.running) { q.waiting.unshift(q.running); q.running = ""; pushQueue(n); }
    log(n, "WARNING", "Stopped by user");
    pushState(n, "pending");
  }

  function startScheduler() {
    schedulerRunning = true;
    pushState("", "running");
    const list = order.filter((n) => ready[n]);
    const fg = list.filter((n) => !specByName[n]?.bg);
    list.filter((n) => specByName[n]?.bg).forEach((n) => startInstance(n));
    const chain = (i: number) => {
      if (!schedulerRunning) return;
      if (i >= fg.length) { schedulerRunning = false; pushState("", "pending"); return; }
      startInstance(fg[i], () => chain(i + 1));
    };
    chain(0);
  }

  let seeded = false;
  function seed() {
    if (seeded) return;
    seeded = true;
    const n = specs[0].name;
    const time = Date.now();
    queues[n].running = queues[n].waiting.shift() ?? "";
    pushQueue(n);
    pushState(n, "running");
    openingLog.forEach(([level, text], i) => emit({ type: "log", instance_name: n, content: line(level, text, time - (openingLog.length - i) * 1300) }));
    log(specs[1].name, "INFO", "Last verified snapshot is ready");
    log(archive, "ERROR", "Archive destination is unavailable");
    later(n, 9000, () => log(n, "DEBUG", "Verified final batch metadata"));
    later(n, 19000, () => log(n, "INFO", "Synced batch 3/3 (4 files)"));
    later(n, 42000, () => { log(n, "INFO", "Resource sync complete (12 files)"); finishTask(n); });
  }

  return {
    mode: "demo",
    async fetchInstance(name) {
      await sleep(name ? 80 : 260);
      const names = name ? [name] : order;
      const res: RspGetInstance = { working_template: [], ready: {}, layout: {}, translation: {} };
      for (const n of names) {
        if (!layout[n]) continue;
        if (name) res.state = states[n];
        res.layout[n] = clone(layout[n]); res.ready[n] = ready[n]; res.translation[n] = clone(translation[n]);
        if (specByName[n]) res.working_template.push(specByName[n].tpl);
      }
      if (!name) setTimeout(() => names.forEach((n) => { pushQueue(n); emit({ type: "state", instance_name: n, state: states[n] }); }), 30);
      return res;
    },
    async createLocalInstance(d: ReqFromLocal) { await this.createTemplateInstance(d); },
    async createRemoteInstance(d: ReqFromRemote) { await sleep(1200); await this.createTemplateInstance(d); },
    async createTemplateInstance(d: ReqFromTemplate) {
      await sleep(900);
      if (layout[d.instance_name]) throw new Error(`Instance "${d.instance_name}" already exists`);
      const base = specs.find((s) => s.tpl === d.template_name) ?? specs[3];
      const spec: InstSpec = { ...base, name: d.instance_name, tpl: d.template_name, ready: true };
      const { inst, tr, queue } = build(spec, settings.language || "zh-CN");
      layout[spec.name] = inst; translation[spec.name] = tr; ready[spec.name] = true; queues[spec.name] = queue;
      specByName[spec.name] = spec; states[spec.name] = "pending"; order.push(spec.name);
      if (!templates.includes(d.template_name)) templates.push(d.template_name);
    },
    async updateInstance(name, d: ReqUpdateInstance) {
      await sleep(120);
      if (d.item === "ready") { ready[name] = Boolean(d.value); return undefined; }
      const it = layout[name]?.[d.menu]?.[d.task]?.[d.group]?.[d.item];
      if (it) it.value = d.value;
      if (d.menu === "Project" && d.item === "language") {
        const { tr } = build(specByName[name], String(d.value));
        translation[name] = tr;
        return clone(tr);
      }
      if (d.item === "background" && specByName[name]) specByName[name].bg = Boolean(d.value);
      return undefined;
    },
    async deleteInstance(name) {
      await sleep(300);
      clearTimers(name);
      delete layout[name]; delete ready[name]; delete queues[name]; delete translation[name];
      order = order.filter((n) => n !== name);
    },
    async updateInstanceOrder(names) { await sleep(60); order = [...names]; },
    async fetchTemplates() { await sleep(120); return [...templates]; },
    async deleteTemplate(name) { await sleep(200); templates = templates.filter((t) => t !== name); },
    async updateTaskQueue(qs) { await sleep(40); for (const [n, q] of Object.entries(qs)) queues[n] = clone(q); },
    async getTaskQueue(name) { pushQueue(name); },
    async resetQueue(name) {
      await sleep(60);
      const names = name ? [name] : order;
      if (schedulerRunning || names.some((n) => states[n] === "running" || states[n] === "updating")) throw new Error("the scheduler or the instance is running or updating");
      for (const n of names) {
        const waiting = cycle(n);
        const all = Object.entries(layout[n] ?? {}).filter(([menu]) => menu !== "Project").flatMap(([, tasks]) => Object.keys(tasks));
        queues[n] = { running: "", waiting, stopped: all.filter((key) => !waiting.includes(key)) };
        pushState(n, "pending"); pushQueue(n);
      }
    },
    async updateSchedulerState(type, instanceName) {
      await sleep(160);
      if (instanceName) { if (type === "start") startInstance(instanceName); else stopInstance(instanceName); return; }
      if (type === "start") startScheduler();
      else { schedulerRunning = false; order.forEach((n) => states[n] === "running" && stopInstance(n)); pushState("", "pending"); }
    },
    async updateRepo(name) {
      pushState(name, "updating");
      await sleep(2200);
      pushState(name, "pending");
      log(name, "INFO", "Repository is already up to date");
      return false;
    },
    async fetchSettings() { await sleep(60); return { ...settings }; },
    async updateSettings(s) { await sleep(60); settings = { ...settings, ...s }; if (s.language) localStorage.setItem(DEMO_LANG, s.language); },
    async startAppUpdate() {
      await sleep(1400);
      emitUpd("update_check_complete", { has_update: false, current_version: "v1.6.2", latest_version: "v1.6.2" });
    },
    connect(onMsg, onUpd) {
      listeners.add(onMsg); updListeners.add(onUpd);
      seed();
      return () => { listeners.delete(onMsg); updListeners.delete(onUpd); };
    },
    send() {},
    async getVersion() { return "v1.6.2"; },
    async selectDir() { await sleep(200); return "D:/Scripts/NewProject"; },
    async selectFile() { await sleep(200); return "D:/Scripts/NewProject/config.json"; },
    async openFileExplorer() {},
    openURL(url) { window.open(url, "_blank", "noopener"); },
  };
}
