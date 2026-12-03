export interface Segment {
  text: string;
  className?: string;
  isLink?: boolean;
}

interface Match extends Segment {
  start: number;
  end: number;
}

const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, "");

const rules: Array<{ pattern: RegExp; className: string; isLink?: boolean }> = [
  { pattern: /Traceback \(most recent call last\):/g, className: "log-level-error" },
  { pattern: /\b(\w*Error|\w*Exception)(?=:|\s|$)/g, className: "log-error-type" },
  { pattern: /\b(ERROR|CRITICAL|FATAL)\b/g, className: "log-level-error" },
  { pattern: /\b(WARNING|WARN)\b/g, className: "log-level-warning" },
  { pattern: /\b(INFO)\b/g, className: "log-level-info" },
  { pattern: /\b(DEBUG)\b/g, className: "log-level-debug" },
  { pattern: /\b(SUCCESS|OK|PASSED|DONE)\b/g, className: "log-level-success" },
  { pattern: /https?:\/\/[^\s<>"']+/g, className: "log-url", isLink: true },
  { pattern: /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{3})?/g, className: "log-time" },
  { pattern: /\b\d{2}:\d{2}:\d{2}(?:\.\d{3})?\b/g, className: "log-time" },
  { pattern: /[A-Za-z]:\\[^\s:*?"<>|]+/g, className: "log-path" },
  { pattern: /(?:\.{1,2}\/|\/)[\w./-]+\.\w+/g, className: "log-path" },
  { pattern: /\bTrue\b/g, className: "log-bool-true" },
  { pattern: /\bFalse\b/g, className: "log-bool-false" },
  { pattern: /\bNone\b/g, className: "log-none" },
  { pattern: /"[^"\\]*(?:\\.[^"\\]*)*"/g, className: "log-string" },
  { pattern: /'[^'\\]*(?:\\.[^'\\]*)*'/g, className: "log-string" },
  { pattern: /\b[\w.]+:[\w<>]+:\d+\b/g, className: "log-module" },
  { pattern: /(?<![\w.])\d+(?:\.\d+)?(?:ms|s|%|x)?(?![\w.])/g, className: "log-number" },
];

export function highlightLog(raw: string): Segment[] {
  const text = stripAnsi(raw);
  if (!text) return [{ text: "" }];
  const matches: Match[] = [];
  for (const rule of rules) {
    rule.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.pattern.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (end === start) {
        rule.pattern.lastIndex++;
        continue;
      }
      const overlaps = matches.some((x) => start < x.end && end > x.start);
      if (!overlaps) {
        matches.push({ text: m[0], className: rule.className, isLink: rule.isLink, start, end });
      }
    }
  }
  matches.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let last = 0;
  for (const m of matches) {
    if (m.start > last) out.push({ text: text.slice(last, m.start) });
    out.push({ text: m.text, className: m.className, isLink: m.isLink });
    last = m.end;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
