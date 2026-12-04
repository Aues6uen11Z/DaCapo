const ANSI = /\x1b\[[0-9;]*m/g;
const ERROR = /\b(?:errors?|exceptions?|critical|fatal|traceback)\b/i;
const ERROR_TYPE = /\b\w+(?:Error|Exception)\b/;
const WARNING = /\b(?:warn|warnings?)\b/i;

// Classification is only for filtering; render and copy the original line.
export function logSeverity(raw: string): "warn" | "error" | undefined {
  const line = raw.replace(ANSI, "");
  if (ERROR.test(line) || ERROR_TYPE.test(line)) return "error";
  if (WARNING.test(line)) return "warn";
}
