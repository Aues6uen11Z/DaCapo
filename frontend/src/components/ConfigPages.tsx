import { useEffect, useState, type ReactNode } from "react";
import { motion, type Variants } from "framer-motion";
import { Check, ChevronRight, FileSearch, FolderSearch, RefreshCw } from "lucide-react";
import { Button, Chip, Input, Section, Select, Star, Switch, Tooltip, spring, springSoft } from "./ui";
import { useAppStore, useInstanceT, useT } from "../store/useAppStore";
import { validateCron } from "../utils/cron";
import { App } from "../../bindings/dacapo/backend/app";
import { cn } from "../utils/cn";
import type { Group, Item } from "../types";

/* ---------------- staggered page container ---------------- */
const pageVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045, delayChildren: 0.02 } },
};
const itemVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: springSoft },
};

function Page({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="scroll-area h-full overflow-y-auto">
      <motion.div variants={pageVariants} initial="hidden" animate="show" className="mx-auto flex max-w-[760px] flex-col gap-5 px-8 pb-8 pt-6">
        <motion.div variants={itemVariants} className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="truncate font-display text-[24px] font-semibold leading-tight tracking-tight text-fg">{title}</h1>
            {subtitle && <p className="mt-1 truncate text-[12px] text-fg-3">{subtitle}</p>}
            <div className="mt-3 h-px w-9 bg-line-strong" />
          </div>
          {action}
        </motion.div>
        {children}
      </motion.div>
    </div>
  );
}

/* ---------------- setting row ---------------- */
interface ItemLineProps {
  instance: string;
  menu: string;
  task: string;
  group: string;
  item: string;
  conf: Item;
  label?: string;
  help?: string;
}

export function ItemLine({ instance, menu, task, group, item, conf, label, help }: ItemLineProps) {
  const t = useT();
  const it = useInstanceT(instance);
  const updateItem = useAppStore((s) => s.updateItem);
  const toast = useAppStore((s) => s.toast);
  const [text, setText] = useState(String(conf.value ?? ""));
  useEffect(() => setText(String(conf.value ?? "")), [conf.value]);
  if (conf.hidden) return null;

  const displayLabel = label ?? it.itemName(menu, task, group, item);
  const helpText = help ?? it.itemHelp(menu, task, group, item) ?? conf.help;
  const commit = (v: unknown) => {
    if (v !== conf.value) updateItem(instance, menu, task, group, item, v);
  };
  const pickPath = async () => {
    try {
      const path = conf.type === "folder" ? await App.SelectDir() : await App.SelectFile();
      if (!path) return;
      setText(path);
      commit(path);
    } catch {
      toast("info", t("app.browseDesktop"));
    }
  };
  const cronInvalid = conf.type === "cron" && !validateCron(text);
  const mono = conf.type === "cron" || conf.type === "folder" || conf.type === "file" || item === "command";

  let control: ReactNode;
  switch (conf.type) {
    case "select": {
      const opts = (conf.option ?? []).map((o) => ({ value: String(o), label: it.itemOption(menu, task, group, item, String(o)) }));
      control = <Select value={String(conf.value)} options={opts} disabled={conf.disabled} onChange={(v) => commit(v)} />;
      break;
    }
    case "checkbox":
      control = (
        <div className="flex justify-end">
          <Switch checked={Boolean(conf.value)} disabled={conf.disabled} onChange={(v) => commit(v)} />
        </div>
      );
      break;
    case "priority":
      control = (
        <div className="flex justify-end">
          <Input
            type="number"
            min={0}
            max={31}
            value={text}
            disabled={conf.disabled}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => commit(Math.max(0, Math.min(31, Number(text) || 0)))}
            wrapClassName="w-24" className="text-right tabular-nums"
          />
        </div>
      );
      break;
    case "folder":
    case "file":
      control = (
        <Input
          value={text}
          disabled={conf.disabled}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit(text)}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur())}
          className="font-mono text-[12px]"
          suffix={
            <Tooltip label={t("item.browse")} side="left">
              <button
                type="button"
                disabled={conf.disabled}
                onClick={pickPath}
                className="flex h-6 w-6 items-center justify-center rounded-md text-fg-3 outline-none transition-colors hover:bg-surface-3 hover:text-fg disabled:opacity-40"
              >
                {conf.type === "folder" ? <FolderSearch size={14} /> : <FileSearch size={14} />}
              </button>
            </Tooltip>
          }
        />
      );
      break;
    default:
      control = (
        <Input
          value={text}
          disabled={conf.disabled}
          invalid={cronInvalid}
          placeholder={conf.type === "cron" ? "0 18 * * *" : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => !cronInvalid && commit(text)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={cn(mono && "font-mono text-[12px]")}
        />
      );
  }

  return (
    <div className="group relative grid grid-cols-[minmax(0,1fr)_minmax(200px,300px)] items-center gap-x-6 px-4 py-[9px]">
      <div className="min-w-0">
        <div className={cn("text-[13px] text-fg", conf.disabled && "text-fg-3")}>{displayLabel}</div>
        {helpText && <div className="mt-0.5 whitespace-pre-wrap text-[11.5px] leading-[1.5] text-fg-3">{helpText}</div>}
        {cronInvalid && (
          <motion.div initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} className="mt-0.5 text-[11.5px] text-danger">
            {t("item.cronHelp")}
          </motion.div>
        )}
      </div>
      <div className="min-w-0">{control}</div>
      <span className="pointer-events-none absolute bottom-0 left-4 right-0 h-px bg-line group-last:hidden" />
    </div>
  );
}

/* ---------------- group ---------------- */
export function GroupBlock({ instance, menu, task, group, conf, title, help, action, children }: { instance: string; menu: string; task: string; group: string; conf: Group; title?: string; help?: string; action?: ReactNode; children?: ReactNode }) {
  const it = useInstanceT(instance);
  const items = Object.entries(conf).filter(([k, v]) => k !== "_help" && !v.hidden);
  if (!items.length && !children) return null;
  const groupHelp = help ?? it.groupHelp(menu, task, group) ?? (conf._help ? String(conf._help.value) : undefined);
  return (
    <motion.div variants={itemVariants}>
      <Section title={title ?? it.groupName(menu, task, group)} description={groupHelp} action={action}>
        {children ?? items.map(([name, item]) => <ItemLine key={name} instance={instance} menu={menu} task={task} group={group} item={name} conf={item} />)}
      </Section>
    </motion.div>
  );
}

/* ---------------- General ---------------- */
export function GeneralPage({ instance }: { instance: string }) {
  const t = useT();
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instance));
  if (!inst) return null;
  const general = inst.layout.Project?.General ?? {};
  const base = general._Base ?? {};
  const keys: Array<[string, string, string]> = [
    ["language", t("general.language"), t("general.help.language")],
    ["work_dir", t("general.workDir"), t("general.help.workDir")],
    ["background", t("general.background"), t("general.help.background")],
    ["config_path", t("general.configPath"), t("general.help.configPath")],
    ["log_path", t("general.logPath"), t("general.help.logPath")],
    ["cron_expr", t("general.cronExpr"), t("general.help.cronExpr")],
  ];
  return (
    <Page title={t("tab.general")} subtitle={`${inst.name} · ${inst.template}`}>
      <GroupBlock instance={instance} menu="Project" task="General" group="_Base" conf={base} title={t("general.title")}>
        {keys.map(([k, label, help]) => base[k] && <ItemLine key={k} instance={instance} menu="Project" task="General" group="_Base" item={k} conf={base[k]} label={label} help={help} />)}
      </GroupBlock>
      {Object.entries(general)
        .filter(([g]) => g !== "_Base")
        .map(([g, conf]) => (
          <GroupBlock key={g} instance={instance} menu="Project" task="General" group={g} conf={conf}>
            {Object.entries(conf)
              .filter(([k]) => k !== "_help")
              .map(([name, item]) => (
                <ItemLine key={name} instance={instance} menu="Project" task="General" group={g} item={name} conf={item} />
              ))}
          </GroupBlock>
        ))}
    </Page>
  );
}

/* ---------------- Update ---------------- */
export function UpdatePage({ instance }: { instance: string }) {
  const t = useT();
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instance));
  const updating = useAppStore((s) => Boolean(s.updating[instance]));
  const updated = useAppStore((s) => Boolean(s.updated[instance]));
  const updateRepo = useAppStore((s) => s.updateRepo);
  const base = inst?.layout.Project?.Update?._Base ?? {};
  const [pyOpen, setPyOpen] = useState(Boolean(base.env_name?.value));
  if (!inst) return null;
  const main: Array<[string, string, string]> = [
    ["repo_url", t("update.repoUrl"), t("update.help.repoUrl")],
    ["branch", t("update.branch"), t("update.help.branch")],
    ["local_path", t("update.localPath"), t("update.help.localPath")],
    ["template_rel_path", t("update.templatePath"), t("update.help.templatePath")],
    ["auto_update", t("update.autoUpdate"), t("update.help.autoUpdate")],
  ];
  const py: Array<[string, string, string]> = [
    ["env_name", t("update.envName"), t("update.help.envName")],
    ["deps_path", t("update.depsPath"), t("update.help.depsPath")],
    ["python_version", t("update.pythonVersion"), t("update.help.pythonVersion")],
  ];
  return (
    <Page
      title={t("tab.update")}
      subtitle={String(base.repo_url?.value ?? "")}
      action={
        <Button variant={updated ? "secondary" : "primary"} loading={updating} disabled={updated} onClick={() => updateRepo(instance)}>
          {updated ? <Check size={14} /> : <RefreshCw size={13} />}
          {updated ? t("update.upToDate") : t("update.checkUpdates")}
        </Button>
      }
    >
      <GroupBlock instance={instance} menu="Project" task="Update" group="_Base" conf={base} title={t("update.title")}>
        {main.map(([k, label, help]) => base[k] && <ItemLine key={k} instance={instance} menu="Project" task="Update" group="_Base" item={k} conf={base[k]} label={label} help={help} />)}
      </GroupBlock>
      <motion.div variants={itemVariants}>
        <div className="overflow-hidden rounded-xl bg-surface shadow-sm">
          <button onClick={() => setPyOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left outline-none transition-colors hover:bg-surface-2/60">
            <span className="numeral text-[15px] leading-none text-fg-3">II</span>
            <span className="flex-1 text-[13px] font-medium text-fg">{t("update.advancedSettings")}</span>
            <motion.span animate={{ rotate: pyOpen ? 90 : 0 }} transition={spring} className="text-fg-3">
              <ChevronRight size={15} />
            </motion.span>
          </button>
          <motion.div initial={false} animate={{ height: pyOpen ? "auto" : 0, opacity: pyOpen ? 1 : 0 }} transition={springSoft} className="overflow-hidden">
            <div className="border-t border-line">
              {py.map(([k, label, help]) => base[k] && <ItemLine key={k} instance={instance} menu="Project" task="Update" group="_Base" item={k} conf={base[k]} label={label} help={help} />)}
            </div>
          </motion.div>
        </div>
      </motion.div>
    </Page>
  );
}

/* ---------------- Task ---------------- */
export function TaskPage({ instance, menu, task }: { instance: string; menu: string; task: string }) {
  const t = useT();
  const it = useInstanceT(instance);
  const inst = useAppStore((s) => s.instances.find((i) => i.name === instance));
  const queue = useAppStore((s) => s.queues[instance]);
  const conf = inst?.layout[menu]?.[task];
  if (!inst || !conf) return null;
  const base = conf._Base ?? {};
  const keys: Array<[string, string, string]> = [
    ["active", t("custom.active"), t("custom.help.active")],
    ["priority", t("custom.priority"), t("custom.help.priority")],
    ["command", t("custom.command"), t("custom.help.command")],
  ];
  const status = queue?.running === task ? "running" : queue?.waiting.includes(task) ? "waiting" : "stopped";
  return (
    <Page
      title={it.taskName(menu, task)}
      subtitle={`${it.menuName(menu)} · ${task}`}
      action={
        <Chip tone={status === "running" ? "run" : status === "waiting" ? "accent" : "neutral"}>
          {status === "running" && <Star size={9} twinkle />}
          {t(`home.${status}`)}
        </Chip>
      }
    >
      <GroupBlock instance={instance} menu={menu} task={task} group="_Base" conf={base} title={t("custom.title")}>
        {keys.map(([k, label, help]) => base[k] && <ItemLine key={k} instance={instance} menu={menu} task={task} group="_Base" item={k} conf={base[k]} label={label} help={help} />)}
      </GroupBlock>
      {Object.entries(conf)
        .filter(([g]) => g !== "_Base")
        .map(([g, gconf]) => (
          <GroupBlock key={g} instance={instance} menu={menu} task={task} group={g} conf={gconf}>
            {Object.entries(gconf)
              .filter(([k]) => k !== "_help")
              .map(([name, item]) => (
                <ItemLine key={name} instance={instance} menu={menu} task={task} group={g} item={name} conf={item} />
              ))}
          </GroupBlock>
        ))}
    </Page>
  );
}



