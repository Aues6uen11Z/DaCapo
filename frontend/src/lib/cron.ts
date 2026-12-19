// Matches the five-field syntax accepted by the backend's cron.ParseStandard.
type CronRule = { min: number; max: number; names?: readonly string[] };

const cronRules: CronRule[] = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12, names: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] },
  { min: 0, max: 6, names: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] },
];

const parseCronValue = (token: string, rule: CronRule) => {
  if (/^\d+$/.test(token)) return Number(token);
  const index = rule.names?.indexOf(token.toLowerCase()) ?? -1;
  return index >= 0 ? rule.min + index : NaN;
};

const validCronField = (field: string, rule: CronRule) => {
  if (!field) return false;
  return field.split(",").every((part) => {
    const [range, step, extra] = part.split("/");
    if (extra !== undefined || (step !== undefined && (!/^\d+$/.test(step) || Number(step) === 0))) return false;
    let start: number;
    let end: number;
    if (range === "*" || range === "?") {
      start = rule.min;
      end = rule.max;
    } else {
      const [from, to, more] = range.split("-");
      if (more !== undefined) return false;
      start = parseCronValue(from, rule);
      end = to === undefined ? start : parseCronValue(to, rule);
    }
    return Number.isInteger(start) && Number.isInteger(end) && start >= rule.min && end <= rule.max && start <= end;
  });
};

export const validateCron = (value: string) => {
  if (!value) return true;
  const parts = value.trim().split(/\s+/);
  return parts.length === 5 && parts.every((part, i) => validCronField(part, cronRules[i]));
};

const pad = (n: string) => n.padStart(2, "0");

export function describeCron(value: string, lang: string): string | null {
  if (!value || !validateCron(value)) return null;
  const zh = lang.startsWith("zh");
  const [mi, h, d, mo, w] = value.trim().split(/\s+/);
  const weekZh = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const weekEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const isNum = (s: string) => /^\d+$/.test(s);

  if (isNum(mi) && isNum(h)) {
    const time = `${pad(h)}:${pad(mi)}`;
    if (d === "*" && mo === "*" && (w === "*" || w === "?")) return zh ? `每天 ${time}` : `Every day at ${time}`;
    if (d === "*" && mo === "*" && isNum(w))
      return zh ? `每${weekZh[+w]} ${time}` : `Every ${weekEn[+w]} at ${time}`;
    const weekRange = /^([0-6])-([0-6])$/.exec(w);
    if (d === "*" && mo === "*" && weekRange)
      return zh ? `${weekZh[+weekRange[1]]}至${weekZh[+weekRange[2]]} ${time}` : `${weekEn[+weekRange[1]]}-${weekEn[+weekRange[2]]} at ${time}`;
    if (isNum(d) && mo === "*") return zh ? `每月 ${d} 日 ${time}` : `Monthly on day ${d} at ${time}`;
  }
  if (isNum(mi) && h.startsWith("*/") && d === "*" && mo === "*" && w === "*")
    return zh ? `每 ${h.slice(2)} 小时的第 ${mi} 分` : `Every ${h.slice(2)}h at :${pad(mi)}`;
  if (mi.startsWith("*/") && h === "*" && d === "*")
    return zh ? `每 ${mi.slice(2)} 分钟` : `Every ${mi.slice(2)} minutes`;
  if (isNum(mi) && h === "*" && d === "*") return zh ? `每小时第 ${mi} 分` : `Hourly at :${pad(mi)}`;
  return zh ? "自定义计划" : "Custom schedule";
}
