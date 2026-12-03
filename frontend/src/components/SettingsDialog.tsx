import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, ExternalLink, FolderOpen, Info, Languages, LayoutGrid, Palette, Plus, ScrollText, SlidersHorizontal, Trash2, X, Check, RefreshCw } from "lucide-react";
import { Button, DCMark, Input, Logo, Monogram, Section, Segmented, Select, Sheet, Star, Switch, Tooltip, spring, springSoft } from "./ui";
import { useNow } from "./Chrome";
import { APP_VERSION, useAppStore, useT } from "../store/useAppStore";
import { formatCountdown, nextCronRun, validateCron } from "../utils/cron";
import { switchTheme } from "../utils/theme";
import { cn } from "../utils/cn";
import type { AppLanguage, ThemeMode } from "../types";
import { App } from "../../bindings/dacapo/backend/app";

type Tab = "instance" | "general" | "appearance" | "about";

function Row({ label, help, children }: { label: ReactNode; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 px-4 py-2.5">
      <div className="min-w-0">
        <div className="text-[13px] text-fg">{label}</div>
        {help && <div className="mt-0.5 text-[11.5px] text-fg-3">{help}</div>}
      </div>
      <div className="flex min-w-0 justify-end">{children}</div>
      <span className="pointer-events-none absolute bottom-0 left-4 right-0 h-px bg-line group-last:hidden" />
    </div>
  );
}

/* ================= Instances ================= */
function InstanceTab() {
  const t = useT();
  const lang = useAppStore((s) => s.settings.language);
  const instances = useAppStore((s) => s.instances);
  const states = useAppStore((s) => s.states);
  const templates = useAppStore((s) => s.templates);
  const loadTemplates = useAppStore((s) => s.loadTemplates);
  const createInstance = useAppStore((s) => s.createInstance);
  const removeInstance = useAppStore((s) => s.removeInstance);
  const removeTemplate = useAppStore((s) => s.removeTemplate);
  const setReady = useAppStore((s) => s.setReady);
  const setAllReady = useAppStore((s) => s.setAllReady);
  const settings = useAppStore((s) => s.settings);
  const setSettings = useAppStore((s) => s.setSettings);
  const toast = useAppStore((s) => s.toast);
  const now = useNow(30000);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const [type, setType] = useState<"local" | "template" | "remote">("template");
  const [name, setName] = useState("");
  const [tpl, setTpl] = useState("");
  const [extra, setExtra] = useState({ path: "", repo: "", local: "", branch: "", rel: "" });

  const inUse = new Set(instances.map((instance) => instance.template));
  const tplOptions = templates.map((template) => ({
    value: template,
    label: template,
    trailing: (
      <Tooltip label={inUse.has(template) ? t("settings.cannotDeleteTemplate") : t("settings.removeTemplate")} side="left">
        <button
          disabled={inUse.has(template)}
          onClick={(event) => {
            event.stopPropagation();
            removeTemplate(template);
            if (tpl === template) setTpl("");
          }}
          className="rounded p-0.5 opacity-50 hover:opacity-100 disabled:opacity-20"
        >
          <X size={12} />
        </button>
      </Tooltip>
    ),
  }));

  const pickDir = async (apply: (value: string) => void) => {
    try {
      const path = await App.SelectDir();
      if (path) apply(path);
    } catch {
      toast("info", t("app.browseDesktop"));
    }
  };

  const dirButton = (apply: (value: string) => void) => (
    <button type="button" onClick={() => pickDir(apply)} className="flex h-6 w-6 items-center justify-center rounded-md text-fg-3 outline-none hover:bg-surface-3 hover:text-fg">
      <FolderOpen size={14} />
    </button>
  );

  const onCreate = async () => {
    setCreating(true);
    const created = await createInstance({
      type,
      instanceName: name,
      templateName: tpl,
      templatePath: extra.path,
      repoUrl: extra.repo,
      localPath: extra.local,
      branch: extra.branch,
      templateRelPath: extra.rel,
    });
    setCreating(false);
    if (!created) return;
    setName("");
    if (type !== "template") setTpl("");
  };
  const allReady = instances.length > 0 && instances.every((instance) => instance.ready);
  const next = settings.runOnStartup ? null : nextCronRun(settings.schedulerCron, new Date(now));

  return (
    <div className="flex flex-col gap-6">
      <Section title={t("settings.createNew")} action={<Segmented size="sm" value={type} onChange={setType} options={[{ value: "local", label: t("settings.fromLocal") }, { value: "template", label: t("settings.fromTemplate") }, { value: "remote", label: t("settings.fromRemote") }]} />}>
        <motion.div layout transition={springSoft} className="p-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label={t("settings.instanceName")} value={name} onChange={(e) => setName(e.target.value)} placeholder={lang === "zh-CN" ? "我的实例" : "My instance"} onKeyDown={(e) => e.key === "Enter" && onCreate()} />
            {type === "template" ? (
              <Select label={t("settings.templateName")} value={tpl} options={tplOptions} onChange={setTpl} placeholder="—" />
            ) : (
              <Input label={t("settings.templateName")} value={tpl} onChange={(e) => setTpl(e.target.value)} placeholder="HonkaiHelper" />
            )}
          </div>
          <AnimatePresence initial={false} mode="popLayout">
            {type === "local" && (
              <motion.div key="local" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={springSoft} className="mt-3">
                <Input label={t("settings.templatePath")} className="font-mono text-[12px]" value={extra.path} onChange={(e) => setExtra({ ...extra, path: e.target.value })} placeholder="D:\Scripts\MyProject\template" suffix={dirButton((value) => setExtra({ ...extra, path: value }))} />
              </motion.div>
            )}
            {type === "remote" && (
              <motion.div key="remote" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={springSoft} className="mt-3 grid grid-cols-2 gap-3">
                <Input label={t("settings.repoUrl")} className="font-mono text-[12px]" value={extra.repo} onChange={(e) => setExtra({ ...extra, repo: e.target.value })} placeholder="https://github.com/Owner/Repo" />
                <Input label={t("settings.localPath")} className="font-mono text-[12px]" value={extra.local} onChange={(e) => setExtra({ ...extra, local: e.target.value })} placeholder="./repos/Repo" suffix={dirButton((value) => setExtra({ ...extra, local: value }))} />
                <Input label={t("settings.branch")} value={extra.branch} onChange={(e) => setExtra({ ...extra, branch: e.target.value })} placeholder={t("settings.optional")} />
                <Input label={t("settings.templatePath")} value={extra.rel} onChange={(e) => setExtra({ ...extra, rel: e.target.value })} placeholder={t("settings.relativePath")} />
              </motion.div>
            )}
          </AnimatePresence>
          <motion.div layout className="mt-4 flex justify-end">
            <Button variant="primary" loading={creating} onClick={onCreate}>
              <Plus size={14} />
              {t("settings.create")}
            </Button>
          </motion.div>
        </motion.div>
      </Section>

      <Section
        title={t("settings.manage")}
        description={t("settings.readyHint")}
        action={
          <label className="flex items-center gap-2 text-[12px] text-fg-2">
            {t("settings.selectAll")}
            <Switch size="sm" checked={allReady} onChange={setAllReady} />
          </label>
        }
      >
        <AnimatePresence initial={false}>
          {instances.map((inst) => (
            <motion.div key={inst.name} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={springSoft} className="group relative">
              <div className="flex items-center gap-3 px-4 py-2.5">
                <Monogram name={inst.name} active={inst.ready} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] text-fg">{inst.name}</div>
                  <div className="truncate text-[11.5px] text-fg-3">
                    {inst.template} · {t(`state.${states[inst.name] ?? "idle"}`)}
                  </div>
                </div>
                <Tooltip label={t("settings.deleteInstance")} side="left">
                  <Button size="icon-sm" variant="ghost" className="opacity-0 transition-opacity group-hover:opacity-100 hover:!text-danger" onClick={() => removeInstance(inst.name)}>
                    <Trash2 size={14} />
                  </Button>
                </Tooltip>
                <Switch size="sm" checked={inst.ready} onChange={(v) => setReady(inst.name, v)} />
              </div>
              <span className="pointer-events-none absolute bottom-0 left-14 right-0 h-px bg-line group-last:hidden" />
            </motion.div>
          ))}
        </AnimatePresence>
        {instances.length === 0 && <div className="py-6 text-center text-[12px] text-fg-3">—</div>}
      </Section>

      <Section title={t("settings.schedule")}>
        <Row label={t("settings.runOnStartup")}>
          <Switch checked={settings.runOnStartup} onChange={(v) => setSettings({ runOnStartup: v })} />
        </Row>
        <Row label={t("settings.autoStart")}>
          <Switch checked={settings.autoStart} onChange={(v) => setSettings({ autoStart: v })} />
        </Row>
        <Row
          label={t("settings.schedulerCron")}
          help={
            next ? (
              <span className="inline-flex items-center gap-1">
                <DCMark size={11} className="text-fine" />
                {t("app.nextRun")} {next.toLocaleString(lang, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {formatCountdown(next.getTime() - now, lang)}
              </span>
            ) : undefined
          }
        >
          <Input wrapClassName="w-44" className="font-mono text-[12px]" disabled={settings.runOnStartup} value={settings.schedulerCron} invalid={!validateCron(settings.schedulerCron)} onChange={(e) => setSettings({ schedulerCron: e.target.value })} />
        </Row>
        <Row label={t("settings.maxConcurrent")} help={t("settings.maxConcurrentHelp")}>
          <Input type="number" min={0} wrapClassName="w-20" className="text-right tabular-nums" value={settings.maxBgConcurrent} onChange={(e) => setSettings({ maxBgConcurrent: Math.max(0, Number(e.target.value) || 0) })} />
        </Row>
        <Row label={t("settings.trigger")}>
          <div className="w-44">
            <Select
              value={settings.autoActionTrigger}
              options={[
                { value: "scheduler_end", label: t("settings.schedulerEnd") },
                { value: "scheduled", label: t("settings.scheduled") },
              ]}
              onChange={(v) => setSettings({ autoActionTrigger: v })}
            />
          </div>
        </Row>
        <AnimatePresence initial={false}>
          {settings.autoActionTrigger === "scheduled" && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={springSoft} className="group relative overflow-hidden">
              <Row label="Cron">
                <Input wrapClassName="w-44" className="font-mono text-[12px]" value={settings.autoActionCron} placeholder="0 23 * * *" invalid={!validateCron(settings.autoActionCron)} onChange={(e) => setSettings({ autoActionCron: e.target.value })} />
              </Row>
            </motion.div>
          )}
        </AnimatePresence>
        <Row label={t("settings.autoAction")}>
          <div className="w-44">
            <Select
              value={settings.autoActionType}
              options={[
                { value: "none", label: t("settings.noAction") },
                { value: "close_app", label: t("settings.closeApp") },
                { value: "hibernate", label: t("settings.hibernate") },
                { value: "shutdown", label: t("settings.shutdown") },
              ]}
              onChange={(v) => setSettings({ autoActionType: v })}
            />
          </div>
        </Row>
      </Section>
    </div>
  );
}

/* ================= General ================= */
function GeneralTab() {
  const t = useT();
  const settings = useAppStore((s) => s.settings);
  const setSettings = useAppStore((s) => s.setSettings);
  const setLanguage = useAppStore((s) => s.setLanguage);
  return (
    <div className="flex flex-col gap-6">
      <Section>
        <Row label={<span className="flex items-center gap-2"><Languages size={14} className="text-fg-3" />{t("settings.language")}</span>}>
          <div className="w-44">
            <Select<AppLanguage>
              value={settings.language}
              options={[
                { value: "zh-CN", label: "简体中文" },
                { value: "en-US", label: "English" },
              ]}
              onChange={setLanguage}
            />
          </div>
        </Row>
        <Row label={<span className="flex items-center gap-2"><ScrollText size={14} className="text-fg-3" />{t("settings.log")}</span>} help="logs/dacapo.log">
          <Button size="sm" onClick={() => App.OpenFileExplorer(".", "logs", "")}>
            <FolderOpen size={13} />
            {t("settings.openLog")}
          </Button>
        </Row>
        <Row label={t("settings.listenRange")}>
          <label className="flex items-center gap-2 text-[12px] text-fg-2">
            {settings.listenRemote ? t("settings.listenLan") : t("settings.listenLocal")}
            <Switch checked={settings.listenRemote} onChange={(v) => setSettings({ listenRemote: v })} />
          </label>
        </Row>
        {settings.listenRemote && (
          <Row label={t("settings.accessToken")} help={t("settings.accessTokenHelp")}>
            <Input wrapClassName="w-64" type="password" value={settings.accessToken} placeholder={t("settings.accessTokenPlaceholder")} onChange={(e) => setSettings({ accessToken: e.target.value })} />
          </Row>
        )}
      </Section>
      <Section title={<span className="flex items-center gap-2"><Bell size={14} className="text-fg-3" />{t("settings.notification")}</span>}>
        <div className="p-4">
          <Input className="font-mono text-[12px]" value={settings.serverChanSendKey} onChange={(e) => setSettings({ serverChanSendKey: e.target.value })} placeholder={t("settings.serverChanPlaceholder")} />
          <a href="https://sct.ftqq.com/" target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[12px] text-accent hover:underline">
            {t("settings.serverChanHelp")} <ExternalLink size={11} />
          </a>
        </div>
      </Section>
    </div>
  );
}

/* ================= Appearance ================= */
function MiniWindow({ dark }: { dark: boolean }) {
  const c = dark
    ? { bg: "#110e17", side: "#1a1622", card: "#201b29", line: "#2c2636", accent: "linear-gradient(90deg,#f6b3d6,#cd9cf0,#a1b2fa)", text: "#352e40" }
    : { bg: "#f9f8fa", side: "#f1eef4", card: "#ffffff", line: "#ebe8ef", accent: "linear-gradient(90deg,#f3a6cf,#c48be6,#93a5f3)", text: "#e2dee8" };
  return (
    <div className="flex h-full w-full overflow-hidden" style={{ background: c.bg }}>
      <div className="flex w-[30%] flex-col gap-1 p-1.5" style={{ background: c.side }}>
        <div className="h-1.5 w-6 rounded-full" style={{ background: c.accent }} />
        <div className="mt-1 h-1.5 w-full rounded-full" style={{ background: c.text }} />
        <div className="h-1.5 w-4/5 rounded-full" style={{ background: c.text }} />
        <div className="h-1.5 w-3/5 rounded-full" style={{ background: c.text }} />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-1.5">
        <div className="h-5 rounded" style={{ background: c.card, boxShadow: `0 0 0 1px ${c.line}` }} />
        <div className="flex-1 rounded" style={{ background: c.card, boxShadow: `0 0 0 1px ${c.line}` }} />
      </div>
    </div>
  );
}

function AppearanceTab() {
  const t = useT();
  const theme = useAppStore((s) => s.settings.theme);
  const opts: { value: ThemeMode; label: string; desc: string }[] = [
    { value: "light", label: t("settings.themeLight"), desc: t("settings.themeLightDesc") },
    { value: "dark", label: t("settings.themeDark"), desc: t("settings.themeDarkDesc") },
    { value: "system", label: t("settings.themeSystem"), desc: t("settings.themeSystemDesc") },
  ];
  return (
    <Section title={t("settings.theme")}>
      <div className="grid grid-cols-3 gap-4 p-5">
        {opts.map((o) => {
          const active = theme === o.value;
          return (
            <motion.button key={o.value} whileTap={{ scale: 0.97 }} transition={spring} onClick={(e) => switchTheme(o.value, { x: e.clientX, y: e.clientY })} className="group flex flex-col items-center gap-2 outline-none">
              <span className={cn("relative block aspect-[16/10] w-full overflow-hidden rounded-[10px] transition-shadow duration-300", active ? "shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--star-b)]" : "shadow-[0_0_0_1px_var(--line-strong)] group-hover:shadow-[0_0_0_1px_var(--fg-3)]")}>
                {o.value === "system" ? (
                  <>
                    <span className="absolute inset-0"><MiniWindow dark={false} /></span>
                    <span className="absolute inset-0" style={{ clipPath: "polygon(55% 0, 100% 0, 100% 100%, 45% 100%)" }}><MiniWindow dark /></span>
                  </>
                ) : (
                  <MiniWindow dark={o.value === "dark"} />
                )}
              </span>
              <span className="text-center">
                <span className={cn("block text-[12.5px] font-medium transition-colors", active ? "text-fg" : "text-fg-2")}>{o.label}</span>
                <span className="block text-[11px] text-fg-3">{o.desc}</span>
              </span>
            </motion.button>
          );
        })}
      </div>
    </Section>
  );
}

/* ================= About ================= */
function AboutTab() {
  const t = useT();
  const currentVersion = useAppStore((s) => s.currentVersion);
  const updateStatus = useAppStore((s) => s.appUpdateStatus);
  const updatePhase = useAppStore((s) => s.updatePhase);
  const checkForUpdates = useAppStore((s) => s.checkForAppUpdates);
  const checking = updatePhase === "checking";
  const checked = updateStatus === "up-to-date";
  return (
    <div className="flex flex-col items-center gap-9 pt-5">
      <div className="relative flex h-[150px] w-[150px] items-center justify-center">
        <svg viewBox="0 0 150 150" className="absolute inset-0 h-full w-full" fill="none" aria-hidden>
          <circle cx="75" cy="75" r="73" stroke="var(--line-strong)" strokeWidth="0.75" />
          <circle cx="75" cy="75" r="58" stroke="var(--line)" strokeWidth="0.75" strokeDasharray="1.5 5" />
        </svg>
        <motion.div initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={springSoft}>
          <Logo size={92} />
        </motion.div>
      </div>
      <div className="text-center">
        <h2 className="font-serif text-[44px] font-medium italic leading-none tracking-[-0.01em] text-fg">Da Capo</h2>
        <p className="mt-3 text-[10.5px] uppercase tracking-[0.42em] text-fg-3">{t("app.tagline")}</p>
        <p className="mx-auto mt-4 max-w-[320px] text-[12.5px] leading-relaxed text-fg-2">{t("settings.aboutDesc")}</p>
      </div>
      <div className="w-full">
        <Section>
          <Row label={t("settings.version")}>
            <span className="numeral text-[15px] text-fg-2">{currentVersion || APP_VERSION}</span>
          </Row>
          <Row label={t("settings.homepage")}>
            <a href="https://github.com/Aues6uen11Z/DaCapo" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12.5px] text-accent hover:underline">
              Aues6uen11Z/DaCapo <ExternalLink size={11} />
            </a>
          </Row>
          <Row label={t("settings.license")}>
            <span className="text-[12.5px] text-fg-2">GPL-3.0</span>
          </Row>
          <Row label={t("settings.checkUpdates")}>
            <Button
              size="sm"
              loading={checking}
              onClick={() => checkForUpdates(true)}
            >
              {checked ? <Check size={13} /> : <RefreshCw size={12} />}
              {checked ? t("settings.upToDate") : updateStatus === "available" ? t("appUpdate.updateNow") : t("settings.checkUpdates")}
            </Button>
          </Row>
        </Section>
      </div>
      <p className="text-[11px] text-fg-3">
        {t("settings.thanks")} · SRC / ALAS · Wails
      </p>
    </div>
  );
}

/* ================= Sheet ================= */
export function SettingsDialog() {
  const t = useT();
  const open = useAppStore((s) => s.settingsOpen);
  const tab = useAppStore((s) => s.settingsTab) as Tab;
  const openSettings = useAppStore((s) => s.openSettings);
  const close = useAppStore((s) => s.closeSettings);
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: "instance", label: t("settings.instance"), icon: <LayoutGrid size={14} /> },
    { id: "general", label: t("settings.general"), icon: <SlidersHorizontal size={14} /> },
    { id: "appearance", label: t("settings.appearance"), icon: <Palette size={14} /> },
    { id: "about", label: t("settings.about"), icon: <Info size={14} /> },
  ];
  const current = tabs.find((x) => x.id === tab) ?? tabs[0];
  return (
    <Sheet open={open} onClose={close} width={860} height={620}>
      <div className="flex h-full">
        <aside className="flex w-[200px] shrink-0 flex-col border-r border-line bg-surface-2/60 p-2.5">
          <div className="flex items-center gap-2 px-2 pb-4 pt-2">
            <Logo size={20} />
            <span className="font-display text-[15px] font-semibold text-fg">{t("settings.title")}</span>
          </div>
          {tabs.map((x) => {
            const active = x.id === tab;
            return (
              <motion.button key={x.id} whileTap={{ scale: 0.98 }} onClick={() => openSettings(x.id as never)} className={cn("relative flex items-center gap-2.5 rounded-[9px] px-2.5 py-[7px] text-left text-[13px] outline-none transition-colors", active ? "text-fg" : "text-fg-2 hover:text-fg")}>
                {active && <motion.span layoutId="settings-pill" transition={spring} className="absolute inset-0 rounded-[9px] bg-surface shadow-[0_1px_2px_rgba(40,20,60,0.06),0_0_0_1px_rgba(40,20,60,0.05)] dark:bg-white/[0.07] dark:shadow-none" />}
                <span className={cn("relative transition-colors", active ? "text-accent" : "text-fg-3")}>{x.icon}</span>
                <span className="relative font-medium">{x.label}</span>
                {active && <motion.span layoutId="settings-star" transition={spring} className="relative ml-auto"><Star size={8} /></motion.span>}
              </motion.button>
            );
          })}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col bg-bg">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-5">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.h2 key={current.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring} className="font-display text-[16px] font-semibold text-fg">
                {current.label}
              </motion.h2>
            </AnimatePresence>
            <Button size="icon-sm" variant="ghost" onClick={close}>
              <X size={15} />
            </Button>
          </div>
          <div className="scroll-area min-h-0 flex-1 overflow-y-auto">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={tab}
                initial={{ opacity: 0, x: 12, filter: "blur(3px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, x: -12, filter: "blur(3px)", transition: { duration: 0.12 } }}
                transition={springSoft}
                className="px-6 py-4"
              >
                {tab === "instance" && <InstanceTab />}
                {tab === "general" && <GeneralTab />}
                {tab === "appearance" && <AppearanceTab />}
                {tab === "about" && <AboutTab />}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </Sheet>
  );
}











