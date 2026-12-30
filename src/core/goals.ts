import { countedSeconds, correctedSeconds } from "./corrections";
import { daysIn, shift, startOfWeek, weekdayOf, type DayKey } from "./day";
import type { Correction } from "./extras";
import { dayIn, type Days } from "./record";
import { sumOf } from "./maps";
import { firstDay } from "./stats";

export interface Goals {
  /** Zero when there is no goal. */
  dailySeconds: number;
  weeklySeconds: number;
  /** Weekdays that are always off, Monday 0. */
  weekdaysOff: ReadonlySet<number>;
  /** Single days off, such as a holiday. */
  datesOff: ReadonlySet<DayKey>;
}

export const NO_GOALS: Goals = { dailySeconds: 0, weeklySeconds: 0, weekdaysOff: new Set(), datesOff: new Set() };

export function isDayOff(goals: Goals, date: DayKey): boolean {
  return goals.datesOff.has(date) || goals.weekdaysOff.has(weekdayOf(date));
}

export interface Progress {
  /** Tracked time and corrections together. */
  seconds: number;
  target: number;
  /** 0 to 1. A goal that is passed stays at 1. */
  share: number;
  left: number;
  met: boolean;
}

function progress(seconds: number, target: number): Progress | undefined {
  return target > 0
    ? { seconds, target, share: Math.min(1, seconds / target), left: Math.max(0, target - seconds), met: seconds >= target }
    : undefined;
}

/** Undefined with no daily goal, and on a day off, when nothing is asked of you. */
export function dailyProgress(days: Days, corrections: Correction[], goals: Goals, date: DayKey): Progress | undefined {
  return isDayOff(goals, date) ? undefined : progress(countedSeconds(days, corrections, date), goals.dailySeconds);
}

/** The whole week `date` is in, Monday first. */
export function weeklyProgress(days: Days, corrections: Correction[], goals: Goals, date: DayKey): Progress | undefined {
  const from = startOfWeek(date);
  const to = shift(from, 6);
  const tracked = sumOf(daysIn(from, to).map((day) => dayIn(days, day).activeSeconds));
  return progress(Math.max(0, tracked + correctedSeconds(corrections, from, to)), goals.weeklySeconds);
}

/**
 * On how many days of a range the daily goal was met, of the days that had one.
 * Days off are not in either number, nor is any day before the first on record.
 */
export function goalDays(
  days: Days,
  corrections: Correction[],
  goals: Goals,
  from: DayKey,
  to: DayKey
): { met: number; of: number } | undefined {
  const first = firstDay(days);
  if (goals.dailySeconds <= 0 || first === undefined) {
    return undefined;
  }
  const asked = daysIn(first > from ? first : from, to).filter((date) => !isDayOff(goals, date));
  const met = asked.filter((date) => countedSeconds(days, corrections, date) >= goals.dailySeconds);
  return { met: met.length, of: asked.length };
}

export interface Streak {
  current: number;
  longest: number;
  /** Seconds today still needs, when the streak ends tonight without them. Zero when it is safe. */
  needsToday: number;
}

/**
 * Days in a row with enough tracked time. A day off is stepped over: it does
 * not end a streak and does not lengthen one, unless you worked on it anyway.
 * Today only counts once it qualifies, and does not end anything before that.
 */
export function streakOf(days: Days, goals: Goals, minMinutes: number, today: DayKey): Streak {
  const enough = Math.max(1, minMinutes * 60);
  const qualifies = (date: DayKey): boolean => dayIn(days, date).activeSeconds >= enough;
  const first = Object.keys(days).filter((date) => date <= today && qualifies(date)).sort()[0];
  if (first === undefined) {
    return { current: 0, longest: 0, needsToday: 0 };
  }
  let run = 0;
  let longest = 0;
  for (const date of daysIn(first, today)) {
    if (qualifies(date)) {
      run += 1;
      longest = Math.max(longest, run);
    } else if (date !== today && !isDayOff(goals, date)) {
      run = 0;
    }
  }
  const atRisk = run > 0 && !qualifies(today) && !isDayOff(goals, today);
  return { current: run, longest, needsToday: atRisk ? enough - dayIn(days, today).activeSeconds : 0 };
}
