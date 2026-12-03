import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownToLine, Copy, Ellipsis, Eraser, ExternalLink, FileText, ListFilter, Search, X } from "lucide-react";
import { useApp, useT } from "@/store/app";
import { logLevel, tokenizeLog } from "@/lib/logHighlight";
import { Card, IconButton, Popover, Segmented } from "./ui";
import { cn } from "@/utils/cn";

const EMPTY: string[] = [];
const ENTRY = /^((?:\d{4}-\d{2}-\d{2}[ T])?(\d{2}:\d{2}:\d{2})(?:[.,]\d+)?)\s*\|\s*([A-Z][A-Z_]+)\s*\| ?(.*)$/s;
type Level = "all" | "warn" | "error";

function parseEntry(text: string) {
  const entry = ENTRY.exec(text);
  if (!entry) return { message: text, severity: logLevel(text), fullTime: "", time: "", label: "" };
  const [, fullTime, time, label, message] = entry;
  const severity = /^(OK|SUCCESS)$/.test(label) ? "success" : logLevel(label);
  return { fullTime, time, label: label === "WARNING" ? "WARN" : label, message, severity };
}

const Line = memo(function Line({ text, query }: { text: string; query: string }) {
  const entry = useMemo(() => parseEntry(text), [text]);
  const tokens = useMemo(() => tokenizeLog(entry.message), [entry.message]);
  const backend = useApp((s) => s.backend);
  const mark = (text: string) => {
    const index = query ? text.toLowerCase().indexOf(query) : -1;
    if (index < 0) return text;
    return <>{text.slice(0, index)}<mark className="rounded-sm bg-accent-soft text-fg">{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>;
  };
  return (
    <div data-log-row className="log-grid selectable min-h-[23px] items-baseline py-[3px] leading-[17px] log-row-in transition-colors duration-150 hover:bg-accent/[0.05] dark:hover:bg-accent/[0.07]">
      <span className="text-fg-3" title={entry.fullTime}>{entry.time}</span>
      <span className={cn("truncate text-[11px] font-semibold tracking-[0.03em] text-fg-3 max-[700px]:text-[10px]", `log-lvl-${entry.severity}`)}>{entry.label}</span>
      <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {tokens.length === 0 ? "\u00a0" : tokens.map((token, i) => token.link ? (
          <a key={i} className={token.cls} href={token.text} onClick={(event) => { event.preventDefault(); backend?.openURL(token.text); }}>{mark(token.text)}</a>
        ) : <span key={i} className={token.cls}>{mark(token.text)}</span>)}
      </span>
    </div>
  );
});

export function LogPanel({ inst }: { inst: string }) {
  const t = useT();
  const id = useId();
  const logs = useApp((s) => s.logs[inst]) ?? EMPTY;
  const layout = useApp((s) => s.layout[inst]);
  const live = useApp((s) => s.states[inst] === "running");
  const backend = useApp((s) => s.backend);
  const toast = useApp((s) => s.toast);
  const clearLogs = useApp((s) => s.clearLogs);
  const [level, setLevel] = useState<Level>("all");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pinned, setPinned] = useState(true);
  const [seen, setSeen] = useState(logs.length);
  const box = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const term = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    const rows = [];
    for (let i = 0; i < logs.length; i++) {
      const text = logs[i];
      if (term && !text.toLowerCase().includes(term)) continue;
      if (level !== "all") {
        const { severity } = parseEntry(text);
        if (severity !== "error" && (level === "error" || severity !== "warn")) continue;
      }
      rows.push({ i, text });
    }
    return rows;
  }, [logs, level, term]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (pinned) {
      el.scrollTop = el.scrollHeight;
      setSeen(logs.length);
    } else if (logs.length < seen) setSeen(logs.length);
  }, [filtered, pinned, logs.length, seen]);

  const onScroll = () => {
    const el = box.current;
    if (el) setPinned(el.scrollHeight - el.scrollTop - el.clientHeight <= 52);
  };
  const toggleFollow = () => {
    if (!pinned && box.current) box.current.scrollTop = box.current.scrollHeight;
    setPinned(!pinned);
  };

  const openLog = async () => {
    if (backend?.mode === "demo") { toast("info", t("home.folderDemo")); return; }
    const base = layout?.Project?.General?._Base;
    try { await backend?.openFileExplorer(String(base?.work_dir?.value ?? ""), String(base?.log_path?.value ?? ""), inst); }
    catch { toast("error", t("home.folderFailed")); }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(filtered.map((log) => log.text).join("\n"));
      toast("success", t("home.copied"));
    } catch { toast("error", t("home.copyFailed")); }
  };
  const clear = () => { clearLogs(inst); setPinned(true); setSeen(0); };
  const levelOptions: { value: Level; label: string }[] = [
    { value: "all", label: t("home.all") }, { value: "warn", label: t("home.warn") }, { value: "error", label: t("home.error") },
  ];
  const moreActions = [
    { label: t("home.copy"), action: copy, icon: Copy, disabled: !filtered.length },
    { label: t("home.openLog"), action: openLog, icon: ExternalLink },
    { label: t("home.clear"), action: clear, icon: Eraser, disabled: !logs.length },
  ];

  return (
    <Card className="log-panel lift-hover flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden max-[700px]:h-[460px] max-[700px]:flex-none" aria-labelledby={`${id}-title`}>
      {/* Same 50px header + hairline divider as the three queue cards on the left. */}
      <div className="shrink-0 px-4">
        <div className="flex h-[50px] items-center gap-2.5">
          <FileText size={17} strokeWidth={1.85} className="card-icon shrink-0 text-fg" />
          <h2 id={`${id}-title`} className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.02em] text-fg">{t("home.logs")}</h2>
          <Segmented size="sm" value={level} onChange={setLevel} className="log-wide" options={levelOptions} label={t("home.severity")} />
          <label className={cn("log-compact relative grid size-7 cursor-pointer place-items-center rounded-lg text-fg-2 transition-colors hover:bg-accent-soft hover:text-accent-strong focus-within:ring-2 focus-within:ring-accent/30", level !== "all" && "bg-accent-soft text-accent-strong")} title={t("home.severity")}>
            <ListFilter size={15} strokeWidth={1.75} />
            <select value={level} onChange={(event) => setLevel(event.target.value as Level)} aria-label={t("home.severity")} className="absolute inset-0 cursor-pointer opacity-0">
              {levelOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <span className="log-wide mx-0.5 h-4 w-px bg-line" />
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton tip={t("home.filter")} onClick={() => { if (searchOpen) setQuery(""); setSearchOpen(!searchOpen); }} aria-expanded={searchOpen} active={searchOpen}><Search size={15} strokeWidth={1.75} /></IconButton>
            <IconButton tip={t("home.copy")} onClick={copy} className="log-wide" disabled={!filtered.length}><Copy size={14} strokeWidth={1.75} /></IconButton>
            <IconButton tip={t("home.openLog")} onClick={openLog} className="log-wide"><ExternalLink size={15} strokeWidth={1.75} /></IconButton>
            <IconButton ref={menuRef} tip={t("home.more")} aria-expanded={menuOpen} active={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Ellipsis size={16} /></IconButton>
          </div>
        </div>
        <div className="h-px bg-line" />
      </div>

      <AnimatePresence initial={false}>
        {searchOpen && (
          <motion.div className="mx-3.5 overflow-hidden border-b border-line" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.16 }}>
            <div className="flex h-9 items-center gap-2 text-fg-3">
              <Search size={14} className="shrink-0" />
              <input autoFocus value={query} aria-label={t("home.filter")} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setQuery(""); setSearchOpen(false); } }} placeholder={t("home.filter")} className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-3" />
              <IconButton size="sm" tip={t("workspace.close")} onClick={() => { setQuery(""); setSearchOpen(false); }}><X size={14} /></IconButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Recessed grey log well inside the white card, like the original DaCapo terminal pane. */}
      <div className="m-3.5 mt-2.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-line bg-[var(--log-bg)]">
        <div
          ref={box}
          onScroll={onScroll}
          tabIndex={0}
          className="scroll-quiet focus-ring min-h-0 flex-1 overflow-y-auto py-2 font-mono text-[12px] text-fg-2 max-[950px]:text-[11.5px]"
          aria-label={t("home.logs")}
        >
          {filtered.map(({ text, i }) => <Line key={i} text={text} query={term} />)}
          {filtered.length === 0 && (
            <div className="flex h-full min-h-20 flex-col items-center justify-center gap-2 px-3 text-center font-sans text-[12.5px] text-fg-3">
              <FileText size={22} strokeWidth={1.35} />
              {t(logs.length ? "home.noMatches" : "home.emptyLog")}
            </div>
          )}
        </div>
        <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-t border-line/80 bg-surface-solid/60 px-3 text-[11px] text-fg-3">
          <span className="tabular min-w-0 truncate">{t("home.logCount", { count: filtered.length === logs.length ? logs.length : `${filtered.length} / ${logs.length}` })}</span>
          <button type="button" onClick={toggleFollow} aria-pressed={pinned} title={pinned ? t("home.pauseFollow") : t("home.jumpLatest")} className="log-follow focus-ring flex h-5 shrink-0 items-center gap-1.5 rounded px-1.5 font-medium transition-colors hover:bg-bg-2 hover:text-fg">
            {pinned ? <span className={cn("size-1.5 rounded-full", live ? "dot-live" : "bg-fg-3")} /> : <ArrowDownToLine size={11.5} className="text-info" />}
            {t(pinned ? "home.follow" : "home.jumpLatest")}
            {!pinned && logs.length > seen && <span key={logs.length - seen} className="count-pop rounded-full bg-accent-soft px-1 font-mono text-accent-strong">+{logs.length - seen}</span>}
          </button>
        </div>
      </div>

      <Popover open={menuOpen} onClose={closeMenu} anchor={menuRef} align="end" width={172}>
        {moreActions.map(({ label, action, icon: Icon, disabled }, i) => (
          <button key={label} disabled={disabled} onClick={() => { closeMenu(); void action(); }} className={cn("focus-ring flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[12.5px] hover:bg-bg-2 disabled:opacity-45", i === 2 && "text-err")}>
            <Icon size={14} strokeWidth={1.75} />{label}
          </button>
        ))}
      </Popover>
    </Card>
  );
}
