import { Call } from "@wailsio/runtime";
import { inWails } from "./backend";

let recordingChange = Promise.resolve<Record<string, string>>({});

export function setShortcutRecording(recording: boolean): Promise<Record<string, string>> {
  if (!inWails()) return Promise.resolve({});
  const update = () => Call.ByName("dacapo/backend/app.App.SetShortcutRecording", recording);
  recordingChange = recordingChange.then(update, update);
  return recordingChange;
}

export function shortcutFromEvent(e: KeyboardEvent): string {
  const key = e.key.toUpperCase();
  // Keep the existing instance-switching shortcuts available.
  if ((e.ctrlKey || e.metaKey) && /^[1-9]$/.test(key)) return "";
  if (!/^F([1-9]|1[0-2])$/.test(key) && !((e.ctrlKey || e.altKey || e.metaKey) && /^[A-Z0-9]$/.test(key))) return "";
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super", key].filter(Boolean).join("+");
}
