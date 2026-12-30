import { daysIn, isDayKey, type DayKey } from "./day";
import { cleanText, MAX_CORRECTION_SECONDS, MAX_NAME, MAX_NOTE, type Correction } from "./extras";
import { duration } from "./format";
import { own, sumOf } from "./maps";
import { dayIn, type Days } from "./record";

/**
 * Time added or removed by hand.
 *
 * Tracked figures are never edited. A correction sits beside them, and a place
 * that counts it, a goal or a client report, shows both parts. The heatmap, the
 * streak and the hour and language figures are tracked time only: a correction
 * does not know which hour or language it was.
 */
export function correctionsIn(corrections: Correction[], from: DayKey, to: DayKey): Correction[] {
  return corrections.filter(({ date }) => date >= from && date <= to);
}

export function correctedSeconds(corrections: Correction[], from: DayKey, to: DayKey): number {
  return sumOf(correctionsIn(corrections, from, to).map(({ seconds }) => seconds));
}

/** Tracked time and corrections of one day together. Never below zero. */
export function countedSeconds(days: Days, corrections: Correction[], date: DayKey): number {
  return Math.max(0, dayIn(days, date).activeSeconds + correctedSeconds(corrections, date, date));
}

/**
 * The same over several days, each kept from going below zero by itself. Too
 * much taken from one day must not eat another day's time.
 */
export function countedBetween(days: Days, corrections: Correction[], from: DayKey, to: DayKey): number {
  return sumOf(daysIn(from, to).map((date) => countedSeconds(days, corrections, date)));
}

export type CorrectionInput = {
  date?: unknown;
  direction?: unknown;
  hours?: unknown;
  minutes?: unknown;
  repo?: unknown;
  note?: unknown;
};

/** Checks a filled-in form. Every problem is worded for the person who filled it in. */
export function readCorrection(
  input: CorrectionInput,
  context: { days: Days; corrections: Correction[]; today: DayKey; oldest: DayKey; id: string }
): Correction | { problem: string } {
  const { days, corrections, today, oldest, id } = context;
  if (!isDayKey(input.date)) {
    return { problem: "Choose a date." };
  }
  const date = input.date;
  if (date > today) {
    return { problem: "Choose today or an earlier day." };
  }
  if (date < oldest) {
    return { problem: "That day is older than the history Almanac keeps. See almanac.retentionDays." };
  }
  const hours = whole(input.hours);
  const minutes = whole(input.minutes);
  if (hours === undefined || minutes === undefined || hours * 60 + minutes === 0) {
    return { problem: "Enter the hours and minutes as whole numbers, more than zero." };
  }
  const seconds = (hours * 60 + minutes) * 60;
  if (seconds > MAX_CORRECTION_SECONDS) {
    return { problem: "One correction can be 24 hours at most." };
  }
  if (input.direction !== "add" && input.direction !== "remove") {
    return { problem: "Choose whether to add or remove the time." };
  }
  const repo = cleanText(input.repo, MAX_NAME);
  if (/[\\/]/.test(repo)) {
    // It would be a repository of its own, that no filter for the real one finds.
    return { problem: "Enter the repository alone, without a folder." };
  }
  if (input.direction === "remove") {
    // Nothing can be taken away that is not there, or a total would go negative
    // and the difference would silently vanish from a report.
    const there = available(days, corrections, date, repo);
    if (seconds > there) {
      return { problem: `Only ${duration(there)} is there to remove${repo ? ` for ${repo}` : ""} on that day.` };
    }
  }
  return {
    id,
    date,
    seconds: input.direction === "remove" ? -seconds : seconds,
    repo,
    note: cleanText(input.note, MAX_NOTE),
  };
}

function available(days: Days, corrections: Correction[], date: DayKey, repo: string): number {
  const day = dayIn(days, date);
  const sameDay = corrections.filter((correction) => correction.date === date);
  const whole = Math.max(0, day.activeSeconds + sumOf(sameDay.map(({ seconds }) => seconds)));
  if (!repo) {
    return whole;
  }
  const forRepo = sumOf(sameDay.filter((correction) => correction.repo === repo).map(({ seconds }) => seconds));
  return Math.max(0, (own(day.projects, repo)?.seconds ?? 0) + forRepo);
}

function whole(value: unknown): number | undefined {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  return text === "" ? 0 : /^\d{1,4}$/.test(text) ? Number(text) : undefined;
}
