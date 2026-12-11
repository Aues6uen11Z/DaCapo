// Token colouring for log lines. The line is split into segments rendered as React text nodes
// (no innerHTML); every character of the input is kept, so the DOM text and copy are unchanged.
// Rules and palette follow the highlighter removed in 30829ae (frontend keyword/token matching;
// ANSI colour codes are not interpreted).

export interface Seg {
  text: string;
  cls?: string;
}

const rules: { re: RegExp; cls: string }[] = [
  { re: /https?:\/\/[^\s<>"')\]]+/g, cls: "log-url" },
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
  const hits: { s: number; e: number; cls: string }[] = [];
  for (const r of rules) {
    r.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = r.re.exec(raw)) !== null) {
      if (m[0].length === 0) {
        r.re.lastIndex++;
        continue;
      }
      const s = m.index;
      const e = s + m[0].length;
      // Earlier rules win where matches overlap.
      if (!hits.some((h) => s < h.e && e > h.s)) hits.push({ s, e, cls: r.cls });
    }
  }
  hits.sort((a, b) => a.s - b.s);
  const out: Seg[] = [];
  let last = 0;
  for (const h of hits) {
    if (h.s > last) out.push({ text: raw.slice(last, h.s) });
    out.push({ text: raw.slice(h.s, h.e), cls: h.cls });
    last = h.e;
  }
  if (last < raw.length) out.push({ text: raw.slice(last) });
  return out;
}
