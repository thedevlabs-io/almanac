import { daysIn, weekdayOf, type DayKey } from "./day";
import { sumOf } from "./maps";
import { addDay, dayIn, emptyDay, type DayRecord, type Days } from "./record";

/** The figures for a stretch of days. The totals are one day record holding all of them. */
export interface Totals extends Omit<DayRecord, "date"> {
  commits: number;
  /** Days with any tracked time. */
  activeDays: number;
}

export function totalsFor(days: Days, from: DayKey, to: DayKey): Totals {
  let all = emptyDay(from);
  let commits = 0;
  let activeDays = 0;
  for (const date of daysIn(from, to)) {
    const day = dayIn(days, date);
    all = addDay(all, day);
    // Added up here, because folding two records keeps the larger count: right
    // for two readings of one day, and wrong across days.
    commits += day.commits ?? 0;
    activeDays += day.activeSeconds > 0 ? 1 : 0;
  }
  const { date: _date, ...rest } = all;
  return { ...rest, commits, activeDays };
}

export function averageActiveDay(totals: Totals): number {
  return totals.activeDays === 0 ? 0 : totals.activeSeconds / totals.activeDays;
}

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/**
 * A scale cut against the busiest value on it. Fixed hours would leave a part
 * time year all pale and a full time one all dark, and neither says anything.
 * `bounds` are the top of each level, so that a legend can name real hours.
 */
export interface HeatScale {
  busiest: number;
  bounds: [number, number, number, number];
}

export function scaleFor(values: number[]): HeatScale {
  const busiest = values.reduce((most, value) => Math.max(most, value), 0);
  return { busiest, bounds: [busiest * 0.25, busiest * 0.5, busiest * 0.75, busiest] };
}

export function levelOf(seconds: number, scale: HeatScale): HeatLevel {
  if (!(seconds > 0)) {
    return 0;
  }
  const level = scale.bounds.findIndex((bound) => seconds <= bound);
  return (level === -1 ? 4 : level + 1) as HeatLevel;
}

/** Seconds per weekday and hour: 7 rows of 24, Monday first. */
export interface WeekHours {
  rows: number[][];
  /**
   * The weekday with the longest average day. An average, because most ranges
   * hold some weekdays once more than others and a total would favour those.
   */
  busiestWeekday?: { weekday: number; average: number };
}

export function weekHours(days: Days, from: DayKey, to: DayKey): WeekHours {
  const rows = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const count = new Array<number>(7).fill(0);
  for (const date of daysIn(from, to)) {
    const weekday = weekdayOf(date);
    count[weekday] = (count[weekday] ?? 0) + 1;
    dayIn(days, date).hours.forEach((seconds, hour) => {
      const row = rows[weekday];
      if (row) {
        row[hour] = (row[hour] ?? 0) + seconds;
      }
    });
  }
  const averages = rows.map((row, weekday) => sumOf(row) / Math.max(1, count[weekday] ?? 0));
  const average = Math.max(...averages);
  return { rows, ...(average > 0 ? { busiestWeekday: { weekday: averages.indexOf(average), average } } : {}) };
}

/** The hour with the most time. Undefined when there is none. */
export function peakHour(hours: number[]): number | undefined {
  const busiest = Math.max(...hours);
  return busiest > 0 ? hours.indexOf(busiest) : undefined;
}

/**
 * The part of the day that holds the work, as its first hour and the hour it
 * ends at. It starts after the longest empty stretch around the clock, so a
 * night that crosses midnight is 23 to 2 and not the whole day.
 */
export function workedSpan(hours: number[]): { from: number; to: number } | "all day" | undefined {
  if (!hours.some((seconds) => seconds > 0)) {
    return undefined;
  }
  let longest = { start: 0, length: 0 };
  let start = 0;
  let length = 0;
  for (let i = 0; i < 48; i += 1) {
    if ((hours[i % 24] ?? 0) > 0) {
      length = 0;
      continue;
    }
    if (length === 0) {
      start = i;
    }
    length += 1;
    if (length > longest.length) {
      longest = { start, length };
    }
  }
  return longest.length === 0
    ? "all day"
    : { from: (longest.start + longest.length) % 24, to: longest.start % 24 };
}

/** The day with the most tracked time, or undefined when there is none. */
export function busiestDay(days: Days, from: DayKey, to: DayKey): DayKey | undefined {
  let best: DayKey | undefined;
  for (const date of daysIn(from, to)) {
    const seconds = dayIn(days, date).activeSeconds;
    if (seconds > 0 && (best === undefined || seconds > dayIn(days, best).activeSeconds)) {
      best = date;
    }
  }
  return best;
}

/** The first day with anything tracked, for "on record since". */
export function firstDay(days: Days): DayKey | undefined {
  return Object.keys(days)
    .filter((date) => dayIn(days, date).activeSeconds > 0)
    .sort()[0];
}
