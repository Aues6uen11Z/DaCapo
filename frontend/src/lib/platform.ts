import { Call, System } from "@wailsio/runtime";
import { inWails } from "./backend";

export type Platform = "mac" | "windows" | "linux";

export interface TrafficLightRect { X: number; Y: number; W: number; H: number }

/** The desktop platform we are running on; falls back to the user agent outside Wails. */
export function platform(): Platform {
  if (inWails()) return System.IsMac() ? "mac" : System.IsWindows() ? "windows" : "linux";
  const ua = navigator.userAgent;
  return /Mac|iPhone|iPad/.test(ua) ? "mac" : /Win/.test(ua) ? "windows" : "linux";
}

/**
 * Where macOS put the native traffic lights, in CSS pixels from the window's
 * top-left. Null on other platforms and outside Wails.
 */
export async function trafficLightRect(): Promise<TrafficLightRect | null> {
  if (!inWails() || platform() !== "mac") return null;
  const r = (await Call.ByName("dacapo/backend/app.App.TrafficLightRect")) as TrafficLightRect;
  return r?.W > 0 ? r : null;
}
