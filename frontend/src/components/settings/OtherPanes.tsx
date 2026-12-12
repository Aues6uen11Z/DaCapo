import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRight, BookOpen, CircleAlert, CircleCheck, CircleHelp, Copy, Download, Eye, EyeOff, FolderOpen, KeyRound,
  RefreshCw, Scale, Sparkles,
} from "lucide-react";
import { useApp, useT, type Theme } from "@/store/app";
import { describeCron, validateCron } from "@/lib/cron";
import { platform } from "@/lib/platform";
import { inWails } from "@/lib/backend";
import { setShortcutRecording, shortcutFromEvent } from "@/lib/shortcut";
import { Button, IconButton, Segmented, Select, Spinner, Stepper, Switch, TextField } from "../ui";
import { Logo, StarGlint } from "../brand";
import { ChoiceCard, Group, PaneTitle, SRow } from "./parts";
import { cn } from "@/utils/cn";

function CronField({ value, onSave, disabled, label }: { value: string; onSave: (v: string) => void; disabled?: boolean; label: string }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const ok = validateCron(v);
  const desc = describeCron(v, lang);
  return (
    <div className="w-[240px] max-w-full">
      <TextField label={label} mono value={v} onChange={setV} disabled={disabled} invalid={!ok} placeholder="0 4 * * *" onCommit={(x) => ok && x !== value && onSave(x.trim())}
        suffix={desc && ok && !disabled ? <span className="max-w-[100px] truncate text-[11px] font-medium text-fg-3" title={desc}>{desc}</span> : null} />
      {!ok && <div className="pt-1 text-[11px] text-err">{t("item.cronHelp")}</div>}
    </div>
  );
}

export function SchedulerPane() {
  const t = useT();
  const s = useApp((x) => x.settings);
  const save = useApp((x) => x.saveSettings);
  const recording = (active: boolean) => {
    void setShortcutRecording(active).then((shortcutErrors) => {
      useApp.setState((state) => ({ settings: { ...state.settings, shortcutErrors } }));
    }).catch((error: Error) => useApp.getState().toast("error", t("errors.saveSettings"), error.message));
  };
  useEffect(() => {
    void useApp.getState().backend!.fetchSettings().then(({ shortcutErrors }) => {
      useApp.setState((state) => ({ settings: { ...state.settings, shortcutErrors } }));
    }).catch((error: Error) => useApp.getState().toast("error", t("errors.loadSettings"), error.message));
    const blur = () => recording(false);
    const focus = () => recording(Boolean(document.querySelector("[data-shortcut-recorder]:focus")));
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      recording(false);
    };
  }, []);
  const actions = [
    { value: "none", label: t("settings.noAction") },
    { value: "close_app", label: t("settings.closeApp") },
    { value: "hibernate", label: t("settings.hibernate") },
    { value: "shutdown", label: t("settings.shutdown") },
  ];
  return (
    <div>
      <PaneTitle title={t("settings.scheduler")} desc={t("settings.schedulerDesc")} />
      <Group footer={<span>{t(inWails() ? "settings.globalShortcutHint" : "settings.browserShortcutHint")}</span>}>
        {(["schedulerShortcut", "stopForegroundShortcut"] as const).map((field) => (
          <SRow key={field} label={t(`settings.${field}`)} desc={t(`settings.${field}Desc`)} stack>
            <div>
              <input data-shortcut-recorder aria-label={t(`settings.${field}`)} readOnly value={s[field]} placeholder={t("settings.shortcutDisabled")}
                aria-invalid={Boolean(s.shortcutErrors[field])}
                className="field h-8 w-[240px] max-w-full rounded-[8px] border border-line-strong bg-surface-solid px-2.5 font-mono text-[12px] shadow-[0_1px_2px_rgba(24,24,27,.03)_inset] outline-none"
                onFocus={() => recording(true)} onBlur={() => recording(false)}
                onKeyDown={(e) => {
                  if (e.key === "Tab") return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === "Escape") { e.currentTarget.blur(); return; }
                  if (e.repeat || e.nativeEvent.isComposing) return;
                  const shortcut = e.key === "Backspace" || e.key === "Delete" ? "" : shortcutFromEvent(e.nativeEvent);
                  if (shortcut || e.key === "Backspace" || e.key === "Delete") void save({ [field]: shortcut });
                }} />
              {s.shortcutErrors[field] && <div role="alert" className="pt-1 text-[11px] text-err">{t("settings.shortcutFailed")} {s.shortcutErrors[field]}</div>}
            </div>
          </SRow>
        ))}
      </Group>
      <Group title={t("settings.startup")}>
        <SRow label={t("settings.runOnStartup")} desc={t("settings.runOnStartupDesc")}>
          <Switch label={t("settings.runOnStartup")} checked={s.runOnStartup} onChange={(v) => save({ runOnStartup: v })} />
        </SRow>
        <SRow label={t("settings.autoStart")} desc={t("settings.autoStartDesc")}>
          <Switch label={t("settings.autoStart")} checked={s.autoStart} onChange={(v) => save({ autoStart: v })} />
        </SRow>
        <SRow label={t("settings.schedulerCron")} desc={t("settings.schedulerCronDesc")} dim={s.runOnStartup} stack>
          <CronField label={t("settings.schedulerCron")} value={s.schedulerCron} disabled={s.runOnStartup} onSave={(v) => save({ schedulerCron: v })} />
        </SRow>
      </Group>
      <Group title={t("settings.concurrency")}>
        <SRow label={t("settings.maxConcurrent")} desc={t("settings.maxConcurrentDesc")}>
          <Stepper value={s.maxBgConcurrent} min={0} onChange={(v) => save({ maxBgConcurrent: v })} format={(v) => (v === 0 ? "∞" : v)} labels={{ group: t("settings.maxConcurrent"), decrease: t("field.decrease"), increase: t("field.increase") }} />
        </SRow>
      </Group>
      <Group title={t("settings.afterRun")}>
        <SRow label={t("settings.trigger")} stack>
          <Segmented label={t("settings.trigger")} value={s.autoActionTrigger as "scheduler_end" | "scheduled"} onChange={(v) => save({ autoActionTrigger: v })} options={[
            { value: "scheduler_end", label: t("settings.schedulerEnd") }, { value: "scheduled", label: t("settings.scheduled") },
          ]} />
        </SRow>
        <AnimatePresence initial={false}>
          {s.autoActionTrigger === "scheduled" && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
              <SRow label="Cron" stack className="before:absolute before:left-3.5 before:right-0 before:top-0 before:h-px before:bg-line">
                <CronField label="Cron" value={s.autoActionCron} onSave={(v) => save({ autoActionCron: v })} />
              </SRow>
            </motion.div>
          )}
        </AnimatePresence>
        <SRow label={t("settings.autoAction")} stack className="before:absolute before:left-3.5 before:right-0 before:top-0 before:h-px before:bg-line">
          <Select label={t("settings.autoAction")} value={s.autoActionType} options={actions} onChange={(v) => save({ autoActionType: String(v) })} className="w-[164px] max-w-full" />
        </SRow>
      </Group>
    </div>
  );
}

export function NotificationPane() {
  const t = useT();
  const key = useApp((x) => x.settings.serverChanSendKey);
  const save = useApp((x) => x.saveSettings);
  const backend = useApp((x) => x.backend);
  const [v, setV] = useState(key);
  const [show, setShow] = useState(false);
  useEffect(() => setV(key), [key]);
  return (
    <div>
      <PaneTitle title={t("settings.notification")} desc={t("settings.notificationDesc")} />
      <Group title={t("settings.serverChan")} footer={
        <button onClick={() => backend?.openURL("https://sct.ftqq.com")} className="inline-flex items-center gap-1 text-accent hover:underline">
          <CircleHelp size={12} />{t("settings.serverChanHelp")}<ArrowUpRight size={12} />
        </button>
      }>
        <SRow label="SendKey" desc={t("settings.serverChanDesc")} stack>
          <TextField label="SendKey" className="w-[248px] max-w-full" mono type={show ? "text" : "password"} value={v} onChange={setV} placeholder={t("settings.serverChanPlaceholder")}
            onCommit={(x) => x !== key && save({ serverChanSendKey: x })} prefix={<KeyRound size={14} />}
            suffix={<IconButton size="sm" tip={t(show ? "settings.hideKey" : "settings.showKey")} onClick={() => setShow((p) => !p)}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</IconButton>} />
        </SRow>
      </Group>
    </div>
  );
}

function ThemePreview({ mode }: { mode: "light" | "dark" | "auto" }) {
  const pane = (dark: boolean) => (
    <div className={cn("flex h-full w-full gap-1 bg-bg p-1.5", dark ? "dark" : "theme-light")}>
      <div className="w-3 rounded-[3px] bg-nav" />
      <div className="flex flex-1 flex-col gap-1">
        <div className="h-3 rounded-[3px] bg-surface-solid" />
        <div className="flex-1 rounded-[3px] bg-[var(--log-bg)]">
          <div className="m-1 h-1 w-6 rounded-full bg-accent" />
        </div>
      </div>
    </div>
  );
  return (
    <div className="relative h-[58px] w-full overflow-hidden rounded-[8px] border border-line">
      {mode === "auto" ? (
        <div className="relative h-full w-full">
          <div className="absolute inset-0">{pane(false)}</div>
          <div className="absolute inset-0" style={{ clipPath: "polygon(55% 0, 100% 0, 100% 100%, 45% 100%)" }}>{pane(true)}</div>
        </div>
      ) : pane(mode === "dark")}
    </div>
  );
}

export function GeneralPane() {
  const t = useT();
  const lang = useApp((x) => x.lang);
  const setLang = useApp((x) => x.setLang);
  const theme = useApp((x) => x.theme);
  const setTheme = useApp((x) => x.setTheme);
  const reduce = useApp((x) => x.reduceMotion);
  const setReduce = useApp((x) => x.setReduceMotion);
  const backend = useApp((x) => x.backend);
  const toast = useApp((x) => x.toast);
  const save = useApp((x) => x.saveSettings);
  const closeAction = useApp((x) => x.settings.closeAction);
  const listenRemote = useApp((x) => x.settings.listenRemote);
  const token = useApp((x) => x.settings.accessToken);
  const [tokenDraft, setTokenDraft] = useState(token);
  const [showToken, setShowToken] = useState(false);
  useEffect(() => setTokenDraft(token), [token]);
  const openLogs = async () => {
    if (backend?.mode === "demo") { toast("info", t("home.folderDemo")); return; }
    try { await backend?.openFileExplorer(".", "logs", ""); }
    catch { toast("error", t("home.folderFailed")); }
  };
  // The backend refuses LAN mode without a token; catch it here so the switch
  // stays put and the reason is obvious.
  const setListenRemote = (v: boolean) => {
    if (v && !token.trim()) { toast("error", t("settings.accessTokenRequired")); return; }
    save({ listenRemote: v });
  };
  const copyAgentPrompt = async () => {
    const prompt = [t("settings.agentPrompt"), t(token ? "settings.agentPromptToken" : "settings.agentPromptLocal")].join("\n\n");
    try {
      await navigator.clipboard.writeText(prompt);
      toast("success", t("home.copied"));
    } catch { toast("error", t("home.copyFailed")); }
  };
  return (
    <div>
      <PaneTitle title={t("settings.general")} desc={t("settings.generalDesc")} />
      <Group>
        <SRow label={t("settings.language")} desc={t("settings.languageDesc")} stack>
          <Segmented label={t("settings.language")} value={lang} onChange={setLang} options={[{ value: "zh-CN", label: "简体中文" }, { value: "en-US", label: "English" }]} />
        </SRow>
      </Group>
      <Group title={t("settings.appearance")}>
        <div className="grid grid-cols-3 gap-2.5 p-3">
          {(["light", "dark", "auto"] as Theme[]).map((m) => (
            <ChoiceCard key={m} selected={theme === m} onClick={() => setTheme(m)} layoutGroup="theme-card">
              <ThemePreview mode={m} />
              <span className={cn("mt-2 block text-center text-[12px] font-medium", theme === m ? "text-fg" : "text-fg-2")}>{t(`settings.${m}`)}</span>
            </ChoiceCard>
          ))}
        </div>
        <SRow label={t("settings.motion")} desc={t("settings.motionDesc")} className="before:absolute before:left-3.5 before:right-0 before:top-0 before:h-px before:bg-line">
          <Switch label={t("settings.motion")} checked={reduce} onChange={setReduce} />
        </SRow>
      </Group>
      {platform() === "windows" && (
        <Group title={t("settings.closeWindow")}>
          <SRow label={t("settings.closeAction")} desc={t("settings.closeActionDesc")} stack>
            <Segmented label={t("settings.closeAction")} value={closeAction} onChange={(v) => save({ closeAction: v })} options={[
              { value: "ask", label: t("settings.closeAsk") }, { value: "background", label: t("settings.closeBackground") }, { value: "quit", label: t("settings.closeQuit") },
            ]} />
          </SRow>
        </Group>
      )}
      <Group title={t("settings.connectAgent")}>
        <SRow label={t("settings.connectAgent")} desc={t("settings.connectAgentDesc")} stack>
          <Button size="sm" icon={<Copy size={14} />} onClick={copyAgentPrompt}>{t("settings.copyAgentPrompt")}</Button>
        </SRow>
        <details className="border-t border-line px-3.5 py-2.5">
          <summary className="focus-ring cursor-pointer rounded text-[12px] font-medium text-fg-2">{t("settings.agentAdvanced")}</summary>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[12px]">
            <dt className="text-fg-3">{t("settings.agentServer")}</dt><dd className="select-text font-mono">dacapo</dd>
            <dt className="text-fg-3">{t("settings.agentAddress")}</dt><dd className="select-text break-all font-mono">http://127.0.0.1:48596/mcp</dd>
          </dl>
        </details>
      </Group>
      <Group title={t("settings.network")} footer={listenRemote ? t("settings.accessTokenHelp") : undefined}>
        <SRow label={t("settings.listenRange")} desc={t("settings.listenRangeDesc")} stack>
          <Segmented label={t("settings.listenRange")} value={listenRemote ? "lan" : "local"} onChange={(v) => setListenRemote(v === "lan")} options={[
            { value: "local", label: t("settings.listenLocal") }, { value: "lan", label: t("settings.listenLan") },
          ]} />
        </SRow>
        <SRow label={t("settings.accessToken")} desc={t("settings.accessTokenDesc")} stack className="before:absolute before:left-3.5 before:right-0 before:top-0 before:h-px before:bg-line">
          <TextField label={t("settings.accessToken")} className="w-[248px] max-w-full" mono type={showToken ? "text" : "password"} value={tokenDraft} onChange={setTokenDraft} placeholder={t("settings.accessTokenDesc")}
            onCommit={(x) => x !== token && save({ accessToken: x })} prefix={<KeyRound size={14} />}
            suffix={<IconButton size="sm" tip={t(showToken ? "settings.hideToken" : "settings.showToken")} onClick={() => setShowToken((p) => !p)}>{showToken ? <EyeOff size={14} /> : <Eye size={14} />}</IconButton>} />
        </SRow>
      </Group>
      <Group>
        <SRow label={t("settings.log")} desc={t("settings.logDesc")}>
          <Button size="sm" icon={<FolderOpen size={14} />} onClick={openLogs}>{t("settings.openLog")}</Button>
        </SRow>
      </Group>
    </div>
  );
}

export function AboutPane() {
  const t = useT();
  const u = useApp((x) => x.update);
  const check = useApp((x) => x.checkForAppUpdates);
  const backend = useApp((x) => x.backend);
  const status = u.status;
  const os = platform();
  const link = (label: string, url: string, icon: React.ReactNode) => (
    <button type="button" onClick={() => backend?.openURL(url)} className="focus-ring flex min-h-11 w-full items-center gap-2.5 border-b border-line px-3.5 text-left text-[13px] font-medium hover:bg-surface-2">
      <span className="grid size-6 shrink-0 place-items-center text-fg-3">{icon}</span>
      <span className="flex-1">{label}</span><ArrowUpRight size={14} strokeWidth={1.6} className="text-fg-3" />
    </button>
  );
  const docs = "https://github.com/Aues6uen11Z/DaCapo/blob/master/docs/";
  return (
    <div>
      <div className="mb-6 flex items-center gap-4 py-1">
        <Logo size={56} />
        <div className="min-w-0">
          <h3 className="text-[28px] font-[690] leading-tight tracking-[-0.05em]">DaCapo</h3>
          <p className="mt-1 text-[12px] text-fg-3">{t("settings.taglineSub")}</p>
          {u.current && <div className="tabular mt-1.5 font-mono text-[11px] text-fg-3">{u.current}</div>}
        </div>
      </div>

      <Group>
        {os !== "windows" ? (
          <SRow label={t("settings.manualUpdate")} desc={t(os === "mac" ? "settings.macUpdateDesc" : "settings.manualUpdateDesc")}>
            <Button size="sm" icon={<ArrowUpRight size={14} />} onClick={() => backend?.openURL("https://github.com/Aues6uen11Z/DaCapo/releases")}>{t("settings.viewReleases")}</Button>
          </SRow>
        ) : (
          <SRow
            icon={
              <span className={cn("flex h-8 w-8 items-center justify-center rounded-[9px]",
                status === "up-to-date" ? "bg-ok/12 text-ok" : status === "available" ? "bg-warn/12 text-warn" : status === "error" ? "bg-err/12 text-err" : "bg-bg-2 text-fg-2")}>
                {status === "checking" ? <Spinner className="h-4 w-4" /> : status === "up-to-date" ? <CircleCheck size={17} /> : status === "available" ? <Sparkles size={16} /> : status === "error" ? <CircleAlert size={17} /> : <StarGlint size={14} />}
              </span>
            }
            label={status === "checking" ? t("settings.checking") : status === "up-to-date" ? t("settings.upToDate") : status === "available" ? t("settings.updateAvailable") : status === "error" ? t("settings.updateCheckFailed") : t("settings.updateStatusUnknown")}
            desc={status === "available" && u.latest ? `${u.current} → ${u.latest}` : status === "error" ? u.error : undefined}
          >
            {status === "available" ? (
              <Button size="sm" variant="primary" icon={<Download size={14} />} onClick={() => check(true)}>{t("appUpdate.updateNow")}</Button>
            ) : (
              <Button size="sm" loading={status === "checking"} icon={<RefreshCw size={13} />} onClick={() => check(true)}>{t("settings.checkUpdates")}</Button>
            )}
          </SRow>
        )}
      </Group>

      <Group>
        {link(t("settings.homepage"), "https://github.com/Aues6uen11Z/DaCapo", <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" /></svg>)}
        {link(t("settings.userGuide"), docs + "%E7%94%A8%E6%88%B7%E6%8C%87%E5%8D%97.md", <BookOpen size={15} />)}
        {link(t("settings.devGuide"), docs + "%E5%BC%80%E5%8F%91%E8%80%85%E6%8C%87%E5%8D%97.md", <BookOpen size={15} />)}
        <div className="flex min-h-11 items-center gap-2.5 px-3.5 text-[13px] font-medium">
          <span className="grid size-6 shrink-0 place-items-center text-fg-3"><Scale size={15} /></span>
          <span className="flex-1">{t("settings.license")}</span>
          <span className="text-[12.5px] font-normal text-fg-2">GPL-3.0</span>
        </div>
      </Group>
    </div>
  );
}
