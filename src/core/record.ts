import type { DayKey } from "./day";
import { add, combine, own, sum, sumOf, type Tally } from "./maps";
import { addProjectTime, mergeProjects, projectRecord, type ProjectRecord, type ProjectRef } from "./project";
import type { SignalKind } from "./presence";

/**
 * One day, as totals. Never a list of events, which would be a timeline of when
 * somebody touched their keyboard.
 *
 * This is the shape 1.x reads and writes, and a 1.x window may be open on the
 * same file. It rebuilds every day from the fields it knows, so a field added
 * here would be erased by it within seconds. New kinds of data go in
 * `extras.ts`, in a file 1.x never opens.
 */
export interface DayRecord {
  date: DayKey;
  activeSeconds: number;
  /** Seconds per language id. */
  languages: Tally;
  /** Seconds per repository, split by the folder opened in it. */
  projects: Record<string, ProjectRecord>;
  /** Seconds per local hour, 24 of them. */
  hours: number[];
  /** Seconds per kind of signal that held the clock open. */
  signals: Tally;
  edits: number;
  saves: number;
  /** Distinct files. A count only, no names. */
  files: number;
  sessions: number;
  /** Commits you authored. Absent when Git could not say. */
  commits?: number;
  /** How text arrived. 1.x measured this. 2.0 no longer does, and keeps what is there. */
  composition: Composition;
}

export interface Composition {
  typedChars: number;
  blockChars: number;
  blockCount: number;
}

export type Days = Record<DayKey, DayRecord>;

/** One credited interval. */
export interface Tick {
  seconds: number;
  hour: number;
  language?: string;
  project?: ProjectRef;
  kind?: SignalKind;
}

export const COUNTERS = ["edits", "saves", "files", "sessions"] as const;
export type Counter = (typeof COUNTERS)[number];

export function emptyDay(date: DayKey): DayRecord {
  return {
    date,
    activeSeconds: 0,
    languages: {},
    projects: {},
    hours: new Array<number>(24).fill(0),
    signals: {},
    edits: 0,
    saves: 0,
    files: 0,
    sessions: 0,
    composition: { typedChars: 0, blockChars: 0, blockCount: 0 },
  };
}

export function applyTick(day: DayRecord, tick: Tick): DayRecord {
  if (!(tick.seconds > 0)) {
    return day;
  }
  const next: DayRecord = {
    ...day,
    activeSeconds: day.activeSeconds + tick.seconds,
    languages: { ...day.languages },
    signals: { ...day.signals },
    hours: [...day.hours],
  };
  const hour = Math.min(Math.max(Math.trunc(tick.hour), 0), 23);
  next.hours[hour] = (next.hours[hour] ?? 0) + tick.seconds;
  if (tick.language) {
    add(next.languages, tick.language, tick.seconds);
  }
  if (tick.kind) {
    add(next.signals, tick.kind, tick.seconds);
  }
  return tick.project ? applyProjectTime(next, tick.project, tick.seconds) : next;
}

/** Repository time with no day time behind it, for `almanac.concurrentProjects`. */
export function applyProjectTime(day: DayRecord, project: ProjectRef, seconds: number): DayRecord {
  return seconds > 0 ? { ...day, projects: addProjectTime(day.projects, project, seconds) } : day;
}

type Pick = (a: number, b: number) => number;

function mergeWith(a: DayRecord, b: DayRecord, pick: Pick): DayRecord {
  const counters = Object.fromEntries(COUNTERS.map((key) => [key, pick(a[key], b[key])])) as Record<Counter, number>;
  // Each source reads the whole count from Git, so adding two readings would
  // count the same commits twice. The larger one is right for both rules.
  const commits =
    a.commits === undefined && b.commits === undefined ? undefined : Math.max(a.commits ?? 0, b.commits ?? 0);
  return {
    date: a.date,
    activeSeconds: pick(a.activeSeconds, b.activeSeconds),
    languages: combine(a.languages, b.languages, pick),
    projects: mergeProjects(a.projects, b.projects, pick),
    hours: a.hours.map((seconds, hour) => pick(seconds, b.hours[hour] ?? 0)),
    signals: combine(a.signals, b.signals, pick),
    ...counters,
    ...(commits === undefined ? {} : { commits }),
    composition: {
      typedChars: pick(a.composition.typedChars, b.composition.typedChars),
      blockChars: pick(a.composition.blockChars, b.composition.blockChars),
      blockCount: pick(a.composition.blockCount, b.composition.blockCount),
    },
  };
}

/** Two separate contributions to one day, such as two windows or two computers. */
export function addDay(a: DayRecord, b: DayRecord): DayRecord {
  return mergeWith(a, b, sum);
}

/**
 * Two readings of the same day, such as an export and a later one from the same
 * computer. Every field only ever grows, so the larger reading holds the
 * smaller one, and taking it twice changes nothing.
 */
export function largerDay(a: DayRecord, b: DayRecord): DayRecord {
  const merged = mergeWith(a, b, Math.max);
  // If the readings were not of the same work after all, they fall in different
  // hours, and the hours together say more than either total does.
  return { ...merged, activeSeconds: Math.max(merged.activeSeconds, sumOf(merged.hours)) };
}

export function addDays(a: Days, b: Days): Days {
  return combine(a, b, addDay);
}

export function largerDays(a: Days, b: Days): Days {
  return combine(a, b, largerDay);
}

/**
 * What must be added to `have` so that it holds the reading `other` too.
 * Undefined when it does already.
 */
export function missingFrom(have: DayRecord | undefined, other: DayRecord): DayRecord | undefined {
  if (!have) {
    return hasAnything(other) ? other : undefined;
  }
  const want = largerDay(have, other);
  const less = (a: number, b: number): number => Math.max(0, a - b);
  const lessTally = (a: Tally, b: Tally): Tally =>
    Object.fromEntries(
      Object.entries(a)
        .map(([key, value]): [string, number] => [key, less(value, own(b, key) ?? 0)])
        .filter(([, value]) => value > 0)
    );
  const gap: DayRecord = {
    ...want,
    activeSeconds: less(want.activeSeconds, have.activeSeconds),
    languages: lessTally(want.languages, have.languages),
    projects: Object.fromEntries(
      Object.entries(want.projects)
        .map(([repo, record]): [string, ProjectRecord] => [
          repo,
          projectRecord(lessTally(record.folders, own(have.projects, repo)?.folders ?? {})),
        ])
        .filter(([, record]) => record.seconds > 0)
    ),
    hours: want.hours.map((seconds, hour) => less(seconds, have.hours[hour] ?? 0)),
    signals: lessTally(want.signals, have.signals),
    edits: less(want.edits, have.edits),
    saves: less(want.saves, have.saves),
    files: less(want.files, have.files),
    sessions: less(want.sessions, have.sessions),
    composition: {
      typedChars: less(want.composition.typedChars, have.composition.typedChars),
      blockChars: less(want.composition.blockChars, have.composition.blockChars),
      blockCount: less(want.composition.blockCount, have.composition.blockCount),
    },
  };
  // The larger commit count wins when the two are added, so it is no gap by itself.
  return hasAnything({ ...gap, commits: 0 }) || (want.commits ?? 0) > (have.commits ?? 0) ? gap : undefined;
}

/** Whether a day holds anything measured. Any part can exist without the rest, such as repository time without day time. */
export function hasAnything(day: DayRecord | undefined): boolean {
  return (
    day !== undefined &&
    (day.activeSeconds > 0 ||
      (day.commits ?? 0) > 0 ||
      [...day.hours, ...Object.values(day.languages), ...Object.values(day.signals)].some((seconds) => seconds > 0) ||
      Object.values(day.projects).some((record) => record.seconds > 0) ||
      COUNTERS.some((key) => day[key] > 0) ||
      Object.values(day.composition).some((count) => count > 0))
  );
}

export function dayIn(days: Days, date: DayKey): DayRecord {
  return own(days, date) ?? emptyDay(date);
}

export function dropBefore<T>(map: Record<DayKey, T>, oldest: DayKey): Record<DayKey, T> {
  return Object.fromEntries(Object.entries(map).filter(([date]) => date >= oldest));
}
