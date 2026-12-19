import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, CloudDownload, FolderOpen, HardDrive, Layers, Plus, Trash2 } from "lucide-react";
import { useApp, useT } from "@/store/app";
import { Button, Popover, Segmented, Select, Switch, TextField, Tooltip, spring } from "../ui";
import { InstanceGlyph } from "../brand";
import { Group, PaneTitle, SRow } from "./parts";
import { cn } from "@/utils/cn";

function DeleteButton({ name, onConfirm, disabled, tip }: { name: string; onConfirm: () => void; disabled?: boolean; tip?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const btn = (
    <button type="button" ref={ref} disabled={disabled} aria-label={`${t("settings.delete")}: ${name}`} aria-expanded={open} onClick={() => setOpen(true)} className="focus-ring flex h-7 w-7 items-center justify-center rounded-[7px] text-fg-3 transition-colors hover:bg-err/10 hover:text-err disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-fg-3">
      <Trash2 size={14} strokeWidth={1.7} />
    </button>
  );
  return (
    <>
      {tip ? <Tooltip label={tip}><span>{btn}</span></Tooltip> : btn}
      <Popover open={open} onClose={close} anchor={ref} align="end" width={250}>
        <div className="p-2.5">
          <div className="text-[13px] font-semibold">{t("settings.deleteConfirm", { name })}</div>
          <div className="mt-1 text-[12px] leading-snug text-fg-3">{t("settings.deleteConfirmDesc")}</div>
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={close}>{t("settings.cancel")}</Button>
            <Button size="sm" variant="danger" disabled={disabled} onClick={() => { close(); onConfirm(); }}>{t("settings.delete")}</Button>
          </div>
        </div>
      </Popover>
    </>
  );
}

export function InstancesPane({ templates, setTemplates }: { templates: string[]; setTemplates: (t: string[]) => void }) {
  const t = useT();
  const order = useApp((s) => s.order);
  const ready = useApp((s) => s.ready);
  const states = useApp((s) => s.states);
  const working = useApp((s) => s.workingTemplate);
  const updateReady = useApp((s) => s.updateReady);
  const remove = useApp((s) => s.removeInstance);
  const backend = useApp((s) => s.backend);
  const toast = useApp((s) => s.toast);
  const setCreateOpen = useApp((s) => s.setCreateOpen);
  const allReady = order.length > 0 && order.every((n) => ready[n]);

  const removeTemplate = async (name: string) => {
    try { await backend!.deleteTemplate(name); setTemplates(templates.filter((x) => x !== name)); }
    catch (e) { toast("error", t("errors.deleteTemplate"), e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div>
      <PaneTitle title={t("settings.instances")} desc={t("settings.instanceDesc")} action={<Button variant="primary" icon={<Plus size={15} />} onClick={() => setCreateOpen(true)}>{t("settings.createNew")}</Button>} />
      <Group title={t("settings.instanceCount", { n: order.length })} footer={t("settings.readyHint")}>
        <div className="flex max-h-64 flex-col">
          {order.length > 0 && (
            <SRow label={t("settings.selectAll")} className="shrink-0 bg-surface-2">
              <Switch label={t("settings.selectAll")} checked={allReady} onChange={(v) => updateReady(v)} />
            </SRow>
          )}
          <div className="scroll-quiet min-h-0 overflow-y-auto">
            <AnimatePresence initial={false}>
              {order.map((n) => (
                <motion.div key={n} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring} className="relative overflow-hidden before:absolute before:left-3.5 before:right-0 before:top-0 before:h-px before:bg-line">
                  <SRow
                    icon={<InstanceGlyph ready={!!ready[n]} state={states[n]} className={cn("rounded-[10px]", ready[n] ? "bg-bg-2 text-fg-2" : "bg-surface-2 text-fg-3")} />}
                    label={n}
                    desc={states[n] === "running" ? t("state.running") : states[n] === "failed" ? t("state.failed") : states[n] === "updating" ? t("state.updating") : ready[n] ? t("state.pending") : t("state.notReady")}
                  >
                    <Switch label={`${n} · ${t("settings.ready")}`} checked={!!ready[n]} onChange={(v) => updateReady(v, n)} />
                    <DeleteButton name={n} disabled={states[n] === "running" || states[n] === "updating"} onConfirm={() => remove(n)} />
                  </SRow>
                </motion.div>
              ))}
            </AnimatePresence>
            {order.length === 0 && <div className="px-4 py-6 text-center text-[12.5px] text-fg-3">{t("settings.noInstances")}</div>}
          </div>
        </div>
      </Group>

      <Group title={t("settings.templates")} footer={t("settings.templatesHint")}>
        <div className="scroll-quiet max-h-64 overflow-y-auto">
          {templates.map((tp) => {
            const used = working.includes(tp);
            return (
              <SRow key={tp} icon={<span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-fg-3"><Layers size={15} strokeWidth={1.7} /></span>} label={tp}>
                {used && <span className="whitespace-nowrap text-[11px] font-medium text-fg-3">{t("settings.inUse")}</span>}
                <DeleteButton name={tp} disabled={used} tip={used ? t("settings.cannotDeleteTemplate") : undefined} onConfirm={() => removeTemplate(tp)} />
              </SRow>
            );
          })}
          {templates.length === 0 && <div className="px-4 py-5 text-center text-[12.5px] text-fg-3">—</div>}
        </div>
      </Group>
    </div>
  );
}

type Kind = "local" | "template" | "remote";

export function CreatePane({ templates, onCreated }: { templates: string[]; onCreated: (tpl: string) => void }) {
  const t = useT();
  const backend = useApp((s) => s.backend);
  const toast = useApp((s) => s.toast);
  const patchToast = useApp((s) => s.patchToast);
  const loadInstance = useApp((s) => s.loadInstance);
  const setCreateOpen = useApp((s) => s.setCreateOpen);
  const closeSettings = useApp((s) => s.closeSettings);
  const setActive = useApp((s) => s.setActive);
  const [kind, setKind] = useState<Kind>("local");
  const [f, setF] = useState({ name: "", tpl: "", path: "", url: "", local: "", branch: "", rel: "" });
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const formId = useId();
  const fieldId = (k: keyof typeof f) => `${formId}-${k}`;
  const set = (k: keyof typeof f) => (v: string) => { setF((p) => ({ ...p, [k]: v })); setMissing((m) => m.filter((x) => x !== k)); };

  const pickDir = async (k: "path" | "local") => {
    try {
      const p = await backend?.selectDir();
      if (p) set(k)(p);
    } catch {
      toast("error", t("errors.pickPath"));
    }
  };

  const submit = async () => {
    if (busy) return;
    const need: (keyof typeof f)[] = ["name", "tpl", ...(kind === "local" ? ["path" as const] : kind === "remote" ? ["url" as const, "local" as const, "rel" as const] : [])];
    const miss = need.filter((k) => !f[k].trim());
    if (miss.length) { setMissing(miss); document.getElementById(fieldId(miss[0]))?.focus(); return; }
    const name = f.name.trim(), template = f.tpl.trim();
    if (useApp.getState().order.includes(name)) { toast("error", t("settings.instanceExists")); return; }
    if (kind !== "template" && templates.includes(template)) { toast("error", t("settings.templateExists")); return; }
    setBusy(true);
    const id = toast("loading", t("settings.creating"));
    try {
      if (kind === "local") await backend!.createLocalInstance({ instance_name: name, template_name: template, template_path: f.path.trim() });
      else if (kind === "template") await backend!.createTemplateInstance({ instance_name: name, template_name: template });
      else await backend!.createRemoteInstance({ instance_name: name, template_name: template, url: f.url.trim(), local_path: f.local.trim(), template_rel_path: f.rel.trim(), branch: f.branch.trim() });
      await loadInstance(name);
      await backend!.getTaskQueue(name);
      onCreated(template);
      patchToast(id, { kind: "success", title: t("settings.created"), desc: name });
      setCreateOpen(false);
      closeSettings();
      setActive(name);
    } catch (e) {
      patchToast(id, { kind: "error", title: t("settings.createFailed"), desc: e instanceof Error ? e.message : String(e) }, 5200);
    } finally {
      setBusy(false);
    }
  };

  const field = (k: keyof typeof f, label: string, node: ReactNode, full = false) => (
    <motion.div layout="position" key={k} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={spring} className={cn("min-w-0 flex flex-col gap-1.5", full && "col-span-full")}>
      <label htmlFor={fieldId(k)} className={cn("px-0.5 text-[12px] font-medium", missing.includes(k) ? "text-err" : "text-fg-2")}>
        {label}{missing.includes(k) && <span className="ml-1.5 font-normal">· {t("settings.requiredLabel")}</span>}
      </label>
      {node}
    </motion.div>
  );
  const browse = (k: "path" | "local") => (
    <button type="button" onClick={() => pickDir(k)} className="focus-ring rounded-[6px] px-1.5 py-0.5 text-[11.5px] font-medium text-fg hover:bg-bg-2">{t("field.browse")}</button>
  );

  const kinds: { value: Kind; icon: ReactNode; label: string; desc: string }[] = [
    { value: "local", icon: <HardDrive size={14} />, label: t("settings.fromLocal"), desc: t("settings.fromLocalDesc") },
    { value: "template", icon: <Layers size={14} />, label: t("settings.fromTemplate"), desc: t("settings.fromTemplateDesc") },
    { value: "remote", icon: <CloudDownload size={14} />, label: t("settings.fromRemote"), desc: t("settings.fromRemoteDesc") },
  ];

  return (
    <div>
      <button type="button" onClick={() => setCreateOpen(false)} className="focus-ring -ml-1.5 mb-3 flex items-center gap-0.5 rounded-[7px] px-1.5 py-1 text-[13px] font-medium text-fg-2 hover:bg-bg-2 hover:text-fg">
        <ChevronLeft size={16} />{t("settings.instances")}
      </button>
      <PaneTitle title={t("settings.createNew")} />
      <div className="mb-5">
        <div className="mb-2 text-[12px] font-semibold text-fg-2">{t("settings.source")}</div>
        <Segmented value={kind} onChange={(value) => {
          if (value === kind) return;
          if (kind === "template" || value === "template") setF((old) => ({ ...old, tpl: "" }));
          setKind(value);
          setMissing([]);
        }} label={t("settings.source")}
          className="settings-source grid w-full grid-cols-3" options={kinds.map(({ icon, label, value }) => ({ value, label: <><span className="max-[480px]:hidden">{icon}</span>{label}</> }))} />
        <p className="mt-2 text-[12px] text-fg-3">{kinds.find((item) => item.value === kind)?.desc}</p>
      </div>

      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="rounded-[11px] border border-line bg-surface-solid p-4">
        <div className="settings-form grid grid-cols-2 gap-x-3 gap-y-3.5">
          <AnimatePresence mode="popLayout" initial={false}>
            {field("name", t("settings.instanceName"), <TextField id={fieldId("name")} value={f.name} onChange={set("name")} invalid={missing.includes("name")} autoFocus placeholder={t("settings.exampleName")} />)}
            {kind === "template"
              ? field("tpl", t("settings.templateName"), <Select id={fieldId("tpl")} value={f.tpl} invalid={missing.includes("tpl")} placeholder={t("settings.chooseTemplate")} options={templates.map((x) => ({ value: x, label: x }))} onChange={(v) => set("tpl")(String(v))} />)
              : field("tpl", t("settings.templateName"), <TextField id={fieldId("tpl")} value={f.tpl} onChange={set("tpl")} invalid={missing.includes("tpl")} />)}
            {kind === "local" && field("path", t("settings.templatePath"), <TextField id={fieldId("path")} mono value={f.path} onChange={set("path")} invalid={missing.includes("path")} prefix={<FolderOpen size={14} />} suffix={browse("path")} />, true)}
            {kind === "remote" && field("url", t("settings.repoUrl"), <TextField id={fieldId("url")} mono value={f.url} onChange={set("url")} invalid={missing.includes("url")} placeholder="https://github.com/Owner/Repo" />, true)}
            {kind === "remote" && field("local", t("settings.localPath"), <TextField id={fieldId("local")} mono value={f.local} onChange={set("local")} invalid={missing.includes("local")} prefix={<FolderOpen size={14} />} suffix={browse("local")} />, true)}
            {kind === "remote" && field("branch", t("settings.branch"), <TextField id={fieldId("branch")} value={f.branch} onChange={set("branch")} placeholder={t("settings.optional")} />)}
            {kind === "remote" && field("rel", t("settings.templatePath"), <TextField id={fieldId("rel")} mono value={f.rel} onChange={set("rel")} invalid={missing.includes("rel")} placeholder={t("settings.relativePath")} />)}
          </AnimatePresence>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => setCreateOpen(false)}>{t("settings.cancel")}</Button>
        <Button type="submit" variant="primary" loading={busy} icon={<Plus size={15} />}>{t("settings.create")}</Button>
      </div>
      </form>
    </div>
  );
}
