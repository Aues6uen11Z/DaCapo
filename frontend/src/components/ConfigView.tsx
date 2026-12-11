import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronRight, CircleCheck, FileText, FolderOpen, RefreshCw } from "lucide-react";
import { makeTr, useApp, useT } from "@/store/app";
import type { Group, Item } from "@/lib/types";
import { describeCron, validateCron } from "@/lib/cron";
import { Button, Select, Stepper, Switch, TextField, spring } from "./ui";
import { cn } from "@/utils/cn";

interface Path { inst: string; menu: string; task: string; group: string; item: string }

function SavedTick({ show }: { show: number }) {
  return (
    <AnimatePresence>
      {show > 0 && (
        <motion.span key={show} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring} className="tick-pop flex h-5 w-5 items-center justify-center rounded-full bg-ok/15 text-ok">
          <Check size={12} strokeWidth={3} />
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function Control({ conf, path, label, onSaved }: { conf: Item; path: Path; label: string; onSaved: () => void }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const updateItem = useApp((s) => s.updateItem);
  const backend = useApp((s) => s.backend);
  const toast = useApp((s) => s.toast);
  const tr = makeTr(useApp((s) => s.translation[path.inst]));
  const [val, setVal] = useState<unknown>(conf.value);
  const committed = useRef<unknown>(conf.value);
  useEffect(() => { setVal(conf.value); committed.current = conf.value; }, [conf.value]);

  const commit = async (v: unknown) => {
    const changed = conf.type === "checkbox" ? Boolean(v) !== Boolean(committed.current)
      : conf.type === "priority" || conf.type === "timeout" ? Number(v) !== Number(committed.current) : String(v ?? "") !== String(committed.current ?? "");
    if (!changed) return;
    const ok = await updateItem(path.inst, path.menu, path.task, path.group, path.item, v);
    if (ok) { committed.current = v; onSaved(); } else setVal(committed.current);
  };
  const dis = !!conf.disabled;
  const str = String(val ?? "");

  switch (conf.type) {
    case "checkbox":
      return <Switch label={label} checked={Boolean(val)} disabled={dis} onChange={(v) => { setVal(v); commit(v); }} />;
    case "select": {
      const opts = (Array.isArray(conf.option) ? conf.option : []).map((o) => ({
        value: o,
        label: path.menu === "Project" && path.item === "language" ? (o === "zh-CN" ? "简体中文" : o === "en-US" ? "English" : String(o)) : tr.option(path.menu, path.task, path.group, path.item, String(o)),
      }));
      return <Select label={label} className="w-full" value={val} options={opts} disabled={dis} onChange={(v) => { setVal(v); commit(v); }} />;
    }
    case "priority":
    case "timeout":
      return (
        <Stepper value={Number(val) || 0} min={0} disabled={dis} labels={{ group: label, decrease: t("field.decrease"), increase: t("field.increase") }} onChange={(v) => {
          setVal(v); void commit(v);
        }} />
      );
    case "folder":
    case "file": {
      const pick = async () => {
        try {
          const p = conf.type === "folder" ? await backend?.selectDir() : await backend?.selectFile();
          if (p) { setVal(p); void commit(p); }
        } catch {
          toast("error", t("errors.pickPath"));
        }
      };
      return (
        <TextField
          label={label} className="w-full" mono value={str} disabled={dis} onChange={setVal} onCommit={commit} placeholder={t("field.none")}
          prefix={conf.type === "folder" ? <FolderOpen size={14} /> : <FileText size={14} />}
          suffix={!dis && <button type="button" onClick={pick} className="focus-ring rounded-[6px] px-1.5 py-0.5 text-[11.5px] font-medium text-fg transition-colors hover:bg-bg-2">{t("field.browse")}</button>}
        />
      );
    }
    case "cron": {
      const valid = validateCron(str);
      const desc = describeCron(str, lang);
      return (
        <div className="w-full">
          <TextField label={label} className="w-full" mono value={str} disabled={dis} invalid={!valid} onChange={setVal} onCommit={(v) => validateCron(v) && commit(v.trim())} placeholder="0 18 * * *"
            suffix={desc && valid ? <span className="max-w-[106px] truncate text-[11px] font-medium text-fg-3" title={desc}>{desc}</span> : null} />
          <AnimatePresence>
            {!valid && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="pt-1 text-[11.5px] text-err">{t("item.cronHelp")}</motion.div>}
          </AnimatePresence>
        </div>
      );
    }
    default:
      return <TextField label={label} className="w-full" value={str} disabled={dis} onChange={setVal} onCommit={commit} mono={/command|cmd|path|url/i.test(path.item)} />;
  }
}

function Row({ conf, path, label, help }: { conf: Item; path: Path; label: string; help?: string }) {
  const [saved, setSaved] = useState(0);
  useEffect(() => { if (!saved) return; const id = setTimeout(() => setSaved(0), 1600); return () => clearTimeout(id); }, [saved]);
  if (conf.hidden) return null;
  const compact = conf.type === "checkbox" || conf.type === "priority" || conf.type === "timeout";
  return (
    <div className="group/row relative flex items-center gap-6 px-3.5 py-2.5 max-[860px]:flex-col max-[860px]:items-stretch max-[860px]:gap-2 [&+&]:before:absolute [&+&]:before:left-4 [&+&]:before:right-0 [&+&]:before:top-0 [&+&]:before:h-px [&+&]:before:bg-line">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          {label}
          <SavedTick show={saved} />
        </div>
        {help && <div className="mt-0.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-fg-3">{help}</div>}
      </div>
      <div className={cn("flex shrink-0 justify-end", compact ? "" : "w-[46%] max-w-[420px] max-[860px]:w-full max-[860px]:max-w-none")}>
        <Control conf={conf} path={path} label={label} onSaved={() => setSaved((n) => n + 1)} />
      </div>
    </div>
  );
}

function Section({ title, help, children, collapsible, defaultOpen = true, icon, index = 0 }: { title: string; help?: string; children: ReactNode; collapsible?: boolean; defaultOpen?: boolean; icon?: ReactNode; index?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <motion.section initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, delay: Math.min(index, 4) * 0.028 }} className="w-full">
      <h2 className="mb-1.5 px-0.5 text-[12.5px] font-semibold text-fg-2">
        {collapsible ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="focus-ring flex min-w-0 items-center gap-2 rounded-md text-left hover:text-fg">
            {icon}{title}<motion.span animate={{ rotate: open ? 90 : 0 }} transition={spring} className="flex text-fg-3"><ChevronRight size={14} /></motion.span>
          </button>
        ) : title}
      </h2>
      {help && <div className="-mt-1 mb-2 whitespace-pre-wrap px-1 text-[12px] text-fg-3">{help}</div>}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }} className="-m-1 overflow-hidden p-1">
            <div className="surface-panel overflow-hidden rounded-[10px]">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

function CustomGroup({ inst, menu, task, group, conf, index }: { inst: string; menu: string; task: string; group: string; conf: Group; index: number }) {
  const tr = makeTr(useApp((s) => s.translation[inst]));
  const items = Object.entries(conf).filter(([k]) => k !== "_help");
  if (items.every(([, it]) => it.hidden)) return null;
  const help = tr.groupHelp(menu, task, group) || (conf._help?.value ? String(conf._help.value) : "")
  return (
    <Section title={tr.group(menu, task, group)} help={help} index={index}>
      {items.map(([k, it]) => (
        <Row key={k} conf={it} path={{ inst, menu, task, group, item: k }} label={tr.item(menu, task, group, k)} help={tr.itemHelp(menu, task, group, k) || it.help} />
      ))}
    </Section>
  );
}

export function ConfigView({ inst, menu, task }: { inst: string; menu: string; task: string }) {
  const t = useT();
  const conf = useApp((s) => s.layout[inst]?.[menu]?.[task]);
  const tr = makeTr(useApp((s) => s.translation[inst]));
  const updating = useApp((s) => !!s.updating[inst]);
  const updated = useApp((s) => !!s.updated[inst]);
  const updateRepo = useApp((s) => s.updateRepoFor);
  if (!conf) return null;
  const base = conf._Base;
  const others = Object.entries(conf).filter(([k]) => k !== "_Base");

  const builtin = (keys: [string, string][], prefix: string, group = "_Base") =>
    keys.filter(([k]) => base?.[k]).map(([k, i18n]) => (
      <Row key={k} conf={base![k]} path={{ inst, menu, task, group, item: k }} label={t(`${prefix}.${i18n}`)} help={t(`${prefix}.help.${i18n}`)} />
    ));

  const title = menu === "Project" ? (task === "General" ? t("tab.general") : t("tab.update")) : tr.task(menu, task);
  const crumb = menu === "Project" ? t("tab.project") : tr.menu(menu);

  return (
    <div className="scroll-quiet h-full overflow-y-auto px-4 py-2 max-[860px]:px-2">
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5 pb-6">
        <header className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: 0.05 }} className="flex items-center gap-1.5 text-[12px] font-medium text-fg-3">
              <span className="truncate">{inst}</span><ChevronRight size={12} className="shrink-0 text-fg-3/70" /><span className="truncate">{crumb}</span>
            </motion.div>
            <motion.h1 initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }} className="mt-1.5 text-[24px] font-semibold leading-tight tracking-[-0.025em]">{title}</motion.h1>
          </div>
          {menu === "Project" && task === "Update" && (
            <Button variant={updated ? "secondary" : "primary"} loading={updating} disabled={updated} onClick={() => updateRepo(inst)}
              icon={updated ? <CircleCheck size={15} className="text-ok" /> : <RefreshCw size={14} />}>
              {updating ? t("update.updating") : updated ? t("update.upToDate") : t("update.checkUpdates")}
            </Button>
          )}
        </header>

        {menu === "Project" && task === "General" && base && (
          <Section title={t("general.title")}>
            {builtin([["language", "language"], ["work_dir", "workDir"], ["background", "background"], ["config_path", "configPath"], ["log_path", "logPath"], ["cron_expr", "cronExpr"], ["instance_timeout", "instanceTimeout"]], "general")}
          </Section>
        )}

        {menu === "Project" && task === "Update" && base && (
          <>
            <Section title={t("update.title")}>
              {builtin([["repo_url", "repoUrl"], ["branch", "branch"], ["local_path", "localPath"], ["template_rel_path", "templatePath"], ["auto_update", "autoUpdate"]], "update")}
            </Section>
            <Section
              title={t("update.advancedSettings")} collapsible defaultOpen={Boolean(base.env_name?.value)} index={1}
              icon={<svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-fg-3" fill="currentColor" aria-hidden><path d="M11.9 2C6.8 2 7.1 4.2 7.1 4.2v2.3h4.9v.7H5.2S2 6.8 2 12s2.8 5 2.8 5h1.7v-2.4s-.1-2.8 2.8-2.8h4.8s2.7 0 2.7-2.6V4.9S17.2 2 11.9 2Zm-2.7 1.5a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Z" /><path d="M12.1 22c5.1 0 4.8-2.2 4.8-2.2v-2.3H12v-.7h6.8S22 17.2 22 12s-2.8-5-2.8-5h-1.7v2.4s.1 2.8-2.8 2.8H9.9s-2.7 0-2.7 2.6v4.3S6.8 22 12.1 22Zm2.7-1.5a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z" /></svg>}
            >
              {builtin([["env_name", "envName"], ["deps_path", "depsPath"], ["python_version", "pythonVersion"]], "update")}
            </Section>
          </>
        )}

        {menu !== "Project" && base && (
          <Section title={t("custom.title")}>
            {builtin([["active", "active"], ["priority", "priority"], ["command", "command"]], "custom")}
          </Section>
        )}

        {others.map(([g, gc], i) => <CustomGroup key={g} inst={inst} menu={menu} task={task} group={g} conf={gc} index={i + 1} />)}
      </div>
    </div>
  );
}
