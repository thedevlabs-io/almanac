import { isDayKey } from "./day";
import type { Goals } from "./goals";
import { own, put } from "./maps";
import { DEFAULT_IDLE_MINUTES, idleWindowMs } from "./presence";
import { ROUNDINGS, type Billing, type Rounding } from "./report";

export interface Settings {
  enabled: boolean;
  idleMs: number;
  countTerminal: boolean;
  countDebug: boolean;
  trackProjects: boolean;
  concurrentProjects: boolean;
  trackGitCommits: boolean;
  statusBar: boolean;
  streakMinMinutes: number;
  retentionDays: number;
  goals: Goals;
  billing: Billing;
}

export const DEFAULT_RETENTION_DAYS = 730;
export const WEEKDAY_IDS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

type Get = (key: string) => unknown;

/**
 * Settings as Almanac may use them. VS Code warns about a value that breaks the
 * schema and then hands it over anyway, so `"abc"` can arrive where a number of
 * days belongs, and as a cutoff date it would delete everything.
 */
export function cleanSettings(get: Get): Settings {
  const flag = (key: string, fallback: boolean): boolean => {
    const value = get(key);
    return typeof value === "boolean" ? value : fallback;
  };
  const weekdays = Array.isArray(get("goals.daysOff")) ? (get("goals.daysOff") as unknown[]) : [];
  const dates = Array.isArray(get("goals.datesOff")) ? (get("goals.datesOff") as unknown[]) : [];
  const rounding = get("report.rounding");
  const currency = get("report.currency");
  return {
    enabled: flag("enabled", true),
    idleMs: idleWindowMs(get("idleMinutes") ?? DEFAULT_IDLE_MINUTES),
    countTerminal: flag("countTerminal", true),
    countDebug: flag("countDebug", true),
    trackProjects: flag("trackProjects", true),
    concurrentProjects: flag("concurrentProjects", false),
    trackGitCommits: flag("trackGitCommits", true),
    statusBar: flag("statusBar.enabled", true),
    streakMinMinutes: numberIn(get("streak.minMinutes"), 1, 240, 5),
    retentionDays: retentionFrom(get("retentionDays")),
    goals: {
      dailySeconds: numberIn(get("goals.dailyHours"), 0, 24, 0) * 3600,
      weeklySeconds: numberIn(get("goals.weeklyHours"), 0, 168, 0) * 3600,
      weekdaysOff: new Set(
        weekdays.map((day) => WEEKDAY_IDS.findIndex((id) => id === day)).filter((index) => index >= 0)
      ),
      datesOff: new Set(dates.filter(isDayKey)),
    },
    billing: {
      clients: entries(get("clients"), (value) => (typeof value === "string" ? value : undefined)),
      rates: entries(get("report.rates"), (value) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
      ),
      currency: typeof currency === "string" && currency.trim() ? currency.trim().toUpperCase().slice(0, 12) : "USD",
      rounding: ROUNDINGS.find((each): each is Rounding => each === rounding) ?? "none",
    },
  };
}

/**
 * Nothing below a day is a wish for fewer days. Somebody who sets 0 may well mean
 * "for ever", and 1.x read it as the default too, so it must not delete anything.
 */
function retentionFrom(value: unknown): number {
  const days = numberIn(value, 0, 3650, DEFAULT_RETENTION_DAYS);
  return days < 1 ? DEFAULT_RETENTION_DAYS : Math.floor(days);
}

/** The number, kept within its limits, or the fallback when it is not a number at all. */
function numberIn(value: unknown, least: number, most: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(Math.max(value, least), most) : fallback;
}

function entries<T>(value: unknown, read: (value: unknown) => T | undefined): Record<string, T> {
  const result: Record<string, T> = {};
  if (typeof value === "object" && value !== null) {
    for (const key of Object.keys(value)) {
      const entry = read(own(value as Record<string, unknown>, key));
      if (entry !== undefined) {
        put(result, key, entry);
      }
    }
  }
  return result;
}

/** A copy of a settings map with one entry set, or removed when the value is undefined. */
export function withEntry<T>(map: Record<string, T>, key: string, value: T | undefined): Record<string, T> {
  const next = Object.fromEntries(Object.entries(map).filter(([other]) => other !== key));
  if (value !== undefined) {
    put(next, key, value);
  }
  return next;
}
