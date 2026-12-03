// Same rules as the original utils/cron.ts, plus a tiny human-readable describer.
export const validateCron = (value: string) => {
  if (!value) return true;
  const parts = value.trim().split(/\s+/);
  if (parts.length !== 5) return false;
  const patterns = [
    /^(\*|[0-5]?\d|\*\/[1-9][0-9]*)$/,
    /^(\*|1?[0-9]|2[0-3]|\*\/[1-9][0-9]*)$/,
    /^(\*|[1-9]|[12][0-9]|3[01]|\*\/[1-9][0-9]*|\?)$/,
    /^(\*|[1-9]|1[0-2]|\*\/[1-9][0-9]*)$/,
    /^(\*|[0-6]|\*\/[1-9][0-9]*|\?)$/,
  ];
  return parts.every((p, i) => patterns[i]?.test(p) ?? false);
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
    if (isNum(d) && mo === "*") return zh ? `每月 ${d} 日 ${time}` : `Monthly on day ${d} at ${time}`;
  }
  if (isNum(mi) && h.startsWith("*/") && d === "*" && mo === "*" && w === "*")
    return zh ? `每 ${h.slice(2)} 小时的第 ${mi} 分` : `Every ${h.slice(2)}h at :${pad(mi)}`;
  if (mi.startsWith("*/") && h === "*" && d === "*")
    return zh ? `每 ${mi.slice(2)} 分钟` : `Every ${mi.slice(2)} minutes`;
  if (isNum(mi) && h === "*" && d === "*") return zh ? `每小时第 ${mi} 分` : `Hourly at :${pad(mi)}`;
  return zh ? "自定义计划" : "Custom schedule";
}
