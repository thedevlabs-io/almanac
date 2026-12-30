import {
  daysBetween,
  endOfMonth,
  isDayKey,
  monthText,
  shift,
  shiftMonths,
  spanText,
  startOfMonth,
  startOfWeek,
  type DayKey,
} from "./day";

/**
 * The stretch of days a screen covers.
 *
 * Version 1 had ranges and dropped them, because "average day" quietly meant
 * something else under each one. They are back on one condition: a range never
 * travels without `label`, and every screen prints it beside its figures.
 */
export const RANGE_KINDS = ["week", "month", "year", "custom"] as const;
export type RangeKind = (typeof RANGE_KINDS)[number];

/**
 * What a person picked. `anchor` is any day inside a week or month, and the last
 * day of a year. Without one it is the range that holds today, whenever that is,
 * so a window left open over Sunday night shows the new week on Monday.
 */
export type RangeChoice =
  | { kind: "week" | "month" | "year"; anchor?: DayKey }
  | { kind: "custom"; from: DayKey; to: DayKey };

export interface DateRange {
  kind: RangeKind;
  from: DayKey;
  /** The last day covered, never after today. */
  to: DayKey;
  /** Where it ends once it is over. Later than `to` while it is still running. */
  end: DayKey;
  /** `This week so far, 28 to 30 Dec 2026` */
  label: string;
  /** `28 to 30 Dec 2026`, for beside a figure. */
  short: string;
  /** Whether today is in it. */
  current: boolean;
}

/**
 * 52 whole weeks, not 365 days. The extra day would hold one weekday more often
 * than the other six, and "busiest weekday" would name it for that alone.
 */
const YEAR_DAYS = 52 * 7;

/** Ten years, the most that `almanac.retentionDays` can keep. */
const LONGEST_CUSTOM = 3650;

export function resolveRange(choice: RangeChoice, today: DayKey): DateRange {
  const [from, end] = bounds(choice, today);
  const to = end > today ? today : end;
  const current = from <= today && today <= end;
  const short = spanText(from, to);
  return { kind: choice.kind, from, to, end, current, short, label: labelFor(choice.kind, from, to, end, today) };
}

function bounds(choice: RangeChoice, today: DayKey): [DayKey, DayKey] {
  if (choice.kind === "custom") {
    const [first, last] = choice.from <= choice.to ? [choice.from, choice.to] : [choice.to, choice.from];
    const to = last > today ? today : last;
    const from = first > to ? to : first;
    return [daysBetween(from, to) >= LONGEST_CUSTOM ? shift(to, 1 - LONGEST_CUSTOM) : from, to];
  }
  const anchor = choice.anchor === undefined || choice.anchor > today ? today : choice.anchor;
  switch (choice.kind) {
    case "week": {
      const from = startOfWeek(anchor);
      return [from, shift(from, 6)];
    }
    case "month":
      return [startOfMonth(anchor), endOfMonth(anchor)];
    case "year":
      return [shift(anchor, 1 - YEAR_DAYS), anchor];
  }
}

function labelFor(kind: RangeKind, from: DayKey, to: DayKey, end: DayKey, today: DayKey): string {
  const soFar = to < end ? " so far" : "";
  const span = spanText(from, to);
  switch (kind) {
    case "week":
      if (from === startOfWeek(today)) {
        return `This week${soFar}, ${span}`;
      }
      return from === shift(startOfWeek(today), -7) ? `Last week, ${span}` : `Week of ${span}`;
    case "month":
      return `${monthText(from)}${soFar && `${soFar}, ${span}`}`;
    case "year":
      return `52 weeks, ${span}`;
    case "custom":
      return span;
  }
}

/** The range before (-1) or after (1). Never past the one holding today. */
export function stepRange(choice: RangeChoice, today: DayKey, direction: -1 | 1): RangeChoice {
  const next = stepped(choice, today, direction);
  return next.kind !== "custom" && resolveRange(next, today).current ? { kind: next.kind } : next;
}

function stepped(choice: RangeChoice, today: DayKey, direction: -1 | 1): RangeChoice {
  const { from, to, end } = resolveRange(choice, today);
  if (direction === 1 && end >= today) {
    return choice;
  }
  switch (choice.kind) {
    case "week":
      return { kind: "week", anchor: shift(from, 7 * direction) };
    case "month":
      return { kind: "month", anchor: shiftMonths(from, direction) };
    case "year":
      return { kind: "year", anchor: earlier(shift(to, YEAR_DAYS * direction), today) };
    case "custom": {
      const length = daysBetween(from, to) + 1;
      const last = earlier(shift(to, length * direction), today);
      return { kind: "custom", from: shift(last, 1 - length), to: last };
    }
  }
}

function earlier(a: DayKey, b: DayKey): DayKey {
  return a < b ? a : b;
}

/**
 * What a range is compared against: the one before it, cut to the same point.
 *
 * Three days of this week beside seven of last week would always read as a bad
 * week, so a range still running is held against the same days last time.
 */
export function rangeBefore(range: DateRange): { from: DayKey; to: DayKey; label: string } {
  const running = range.to < range.end;
  if (range.kind === "month") {
    const from = shiftMonths(range.from, -1);
    const to = running ? shiftMonths(range.to, -1) : endOfMonth(from);
    return { from, to, label: spanText(from, to) };
  }
  const length = range.kind === "week" ? 7 : daysBetween(range.from, range.to) + 1;
  const from = shift(range.from, -length);
  const to = shift(range.to, -length);
  return { from, to, label: spanText(from, to) };
}

/** Reads a choice out of a webview message, which is not to be trusted. */
export function parseRange(value: unknown): RangeChoice | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { kind, from, to } = value as Record<string, unknown>;
  if (kind === "custom") {
    return isDayKey(from) && isDayKey(to) ? { kind, from, to } : undefined;
  }
  return kind === "week" || kind === "month" || kind === "year" ? { kind } : undefined;
}
