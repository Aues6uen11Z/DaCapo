// Tokenizer port of the original utils/logHighlighter.ts.
// Produces segments rendered as React nodes (no innerHTML).

export interface Seg {
  text: string;
  cls?: string;
  link?: boolean;
}

const ANSI = /\x1b\[[0-9;]*m/g;

const rules: { re: RegExp; cls: string; link?: boolean }[] = [
  { re: /https?:\/\/[^\s<>"')\]]+/g, cls: "log-url", link: true },
  { re: /\b\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, cls: "log-time" },
  { re: /\b\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, cls: "log-time" },
  { re: /Traceback \(most recent call last\):/g, cls: "log-error" },
  { re: /\b(?:ERROR|CRITICAL|FATAL|Traceback|\w*Exception|\w*Error)\b/g, cls: "log-error" },
  { re: /\b(?:WARNING|WARN)\b/g, cls: "log-warn" },
  { re: /\b(?:INFO)\b/g, cls: "log-info" },
  { re: /\b(?:DEBUG|TRACE)\b/g, cls: "log-debug" },
  { re: /\b(?:SUCCESS|OK|PASSED|Success|succeeded|completed|Finished|done)\b/g, cls: "log-success" },
  { re: /(?:[A-Za-z]:[\\/]|\.{1,2}[\\/])[^\s"'<>|]+/g, cls: "log-path" },
  { re: /"[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'/g, cls: "log-string" },
  { re: /\bTrue\b|\btrue\b/g, cls: "log-true" },
  { re: /\bFalse\b|\bfalse\b/g, cls: "log-false" },
  { re: /\bNone\b|\bnull\b/g, cls: "log-none" },
  { re: /[[\]{}]/g, cls: "log-bracket" },
  { re: /(?<![\w.])[-+]?\d+(?:\.\d+)?%?(?![\w.])/g, cls: "log-number" },
  { re: /^-{3}.*-{3}$|\|/g, cls: "log-muted" },
];

export function tokenizeLog(raw: string): Seg[] {
  const text = raw.replace(ANSI, "");
  const hits: { s: number; e: number; cls: string; link?: boolean }[] = [];
  for (const r of rules) {
    r.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = r.re.exec(text)) !== null) {
      if (m[0].length === 0) {
        r.re.lastIndex++;
        continue;
      }
      const s = m.index;
      const e = s + m[0].length;
      if (!hits.some((h) => s < h.e && e > h.s)) hits.push({ s, e, cls: r.cls, link: r.link });
    }
  }
  hits.sort((a, b) => a.s - b.s);
  const out: Seg[] = [];
  let last = 0;
  for (const h of hits) {
    if (h.s > last) out.push({ text: text.slice(last, h.s) });
    out.push({ text: text.slice(h.s, h.e), cls: h.cls, link: h.link });
    last = h.e;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function logLevel(line: string): "error" | "warn" | "info" | "debug" | "other" {
  if (/\b(ERROR|CRITICAL|FATAL|Traceback)\b|Error\b/.test(line)) return "error";
  if (/\b(WARNING|WARN)\b/.test(line)) return "warn";
  if (/\bINFO\b/.test(line)) return "info";
  if (/\b(DEBUG|TRACE)\b/.test(line)) return "debug";
  return "other";
}
