const LIMITS: [number, number][] = [
  [0, 59], // minute
  [0, 23], // hour
  [1, 31], // day of month
  [1, 12], // month
  [0, 7], // day of week (0/7 = Sunday)
];

/** Expand one cron field into a set of allowed values, or null if invalid. */
function expand(field: string, [lo, hi]: [number, number]): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) return null;
    let a = lo;
    let b = hi;
    if (m[1] !== "*") {
      const [x, y] = m[1].split("-").map(Number);
      a = x;
      b = y ?? (m[2] ? hi : x);
    }
    if (a < lo || b > hi || a > b) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}

function parse(expr: string) {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const sets = parts.map((p, i) => expand(p, LIMITS[i]));
  if (sets.some((s) => !s)) return null;
  const [min, hour, dom, mon, dow] = sets as Set<number>[];
  if (dow.has(7)) dow.add(0);
  return { min, hour, dom, mon, dow, domAny: parts[2] === "*", dowAny: parts[4] === "*" };
}

/** 5-field cron validation. Empty is treated as valid ("no schedule"). */
export function validateCron(expr: string): boolean {
  if (!expr.trim()) return true;
  return parse(expr) !== null;
}

/** Next fire time after `from`, searching up to ~2 weeks ahead. */
export function nextCronRun(expr: string, from = new Date()): Date | null {
  if (!expr.trim()) return null;
  const c = parse(expr);
  if (!c) return null;
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  for (let i = 0; i < 60 * 24 * 15; i++) {
    const dayOk =
      c.domAny && c.dowAny
        ? true
        : c.domAny
          ? c.dow.has(d.getDay())
          : c.dowAny
            ? c.dom.has(d.getDate())
            : c.dom.has(d.getDate()) || c.dow.has(d.getDay());
    if (c.mon.has(d.getMonth() + 1) && dayOk && c.hour.has(d.getHours()) && c.min.has(d.getMinutes())) return d;
    d.setMinutes(d.getMinutes() + 1);
  }
  return null;
}

export function formatCountdown(ms: number, lang: "zh-CN" | "en-US") {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (lang === "zh-CN") {
    if (d) return `${d} 天 ${h} 小时`;
    if (h) return `${h} 小时 ${m} 分`;
    return `${m} 分钟`;
  }
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}
