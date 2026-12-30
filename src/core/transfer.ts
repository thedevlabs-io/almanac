import { isDayKey, shift, type DayKey } from "./day";
import {
  dropExtrasBefore,
  emptyExtras,
  isId,
  MAX_NAME,
  readCorrections,
  readIds,
  readSources,
  trackedDays,
  type Correction,
  type Extras,
} from "./extras";
import { own, put, sumOf } from "./maps";
import { emptyDatabase, isFields, readDays, SCHEMA_VERSION } from "./read";
import {
  addDays,
  dayIn,
  dropBefore,
  hasAnything,
  largerDays,
  missingFrom,
  type Days,
  type DayRecord,
} from "./record";

/** Everything Almanac has stored: this computer's own days, and the rest. */
export interface State {
  days: Days;
  extras: Extras;
}

export const EXPORT_FORMAT = 1;

/**
 * An export. The top level is still a valid `activity.json`, as in 1.x, and the
 * rest is under `almanac`. `days` holds this computer's own time only, so that
 * a merge can tell it from what had been imported there.
 */
export function exportOf({ days, extras }: State): string {
  return JSON.stringify(
    {
      version: SCHEMA_VERSION,
      days: addDays(days, extras.restored),
      almanac: {
        format: EXPORT_FORMAT,
        id: extras.id,
        sources: extras.sources,
        corrections: extras.corrections,
        deleted: extras.deleted,
      },
    },
    null,
    1
  );
}

export interface ExportFile {
  /** Undefined for a 1.x export, which does not say where it is from. */
  id: string | undefined;
  days: Days;
  sources: Record<string, Days>;
  corrections: Correction[];
  deleted: string[];
  /** Entries that were not usable, such as a day in the future or one longer than a day. */
  ignored: number;
}

export class ImportProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportProblem";
  }
}

/** An hour more than a day has, for the night the clocks go back. */
const LONGEST_DAY = 25 * 3600;
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

export function readExport(text: string, today: DayKey): ExportFile {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportProblem("This file is not JSON. Choose a file made with Almanac: Export my data to JSON.");
  }
  if (!isFields(value) || !isFields(value.days) || typeof value.version !== "number") {
    throw new ImportProblem("This is not an Almanac export. Choose a file made with Almanac: Export my data to JSON.");
  }
  const extra = isFields(value.almanac) ? value.almanac : undefined;
  const format = typeof extra?.format === "number" ? extra.format : EXPORT_FORMAT;
  if (value.version > SCHEMA_VERSION || format > EXPORT_FORMAT) {
    throw new ImportProblem("A newer version of Almanac made this file. Update Almanac, then import it again.");
  }

  let ignored = 0;
  // Tomorrow is allowed: the other computer may be in a time zone ahead of this one.
  const newest = shift(today, 1);
  const usable = (raw: unknown): Days => {
    const entries = Object.entries(isFields(raw) ? raw : {});
    const read = readDays(Object.fromEntries(entries.filter(([date, day]) => isDayKey(date) && isFields(day))));
    const kept = Object.fromEntries(Object.entries(read).filter(([date, day]) => date <= newest && plausible(day)));
    ignored += entries.length - Object.keys(kept).length;
    return kept;
  };

  const sources: Record<string, Days> = {};
  if (isFields(extra?.sources)) {
    const readable = readSources(Object.fromEntries(Object.keys(extra.sources).map((id) => [id, {}])));
    ignored += Object.keys(extra.sources).length - Object.keys(readable).length;
    for (const id of Object.keys(readable)) {
      put(sources, id, usable(own(extra.sources, id)));
    }
  }
  const rawCorrections = Array.isArray(extra?.corrections) ? extra.corrections : [];
  const corrections = readCorrections(rawCorrections).filter(({ date }) => date <= newest);
  ignored += rawCorrections.length - corrections.length;

  const file: ExportFile = {
    id: isId(extra?.id) ? extra.id : undefined,
    days: usable(value.days),
    sources,
    corrections,
    deleted: readIds(extra?.deleted),
    ignored,
  };
  if (Object.keys(allDays(file)).length === 0 && corrections.length === 0) {
    throw new ImportProblem("There is nothing in this file that Almanac can use.");
  }
  return file;
}

function plausible(day: DayRecord): boolean {
  return (
    day.activeSeconds <= LONGEST_DAY &&
    day.hours.every((seconds) => seconds <= LONGEST_DAY) &&
    [...Object.keys(day.projects), ...Object.keys(day.languages)].every((name) => name.length <= MAX_NAME)
  );
}

function allDays(file: ExportFile): Days {
  return Object.values(file.sources).reduce(addDays, file.days);
}

export type ImportMode = "merge" | "replace";

/** What an import would do, for the preview. Nothing is written to make it. */
export interface ImportPreview {
  from: DayKey | undefined;
  to: DayKey | undefined;
  days: number;
  fileSeconds: number;
  fileCorrections: number;
  ignored: number;
  /** Days in the file that are older than the history kept here. They are left out. */
  tooOld: number;
  /** Whether the file holds this computer's own time, so shared days are compared and not added up. */
  ownData: boolean;
  before: number;
  merge: { seconds: number; newDays: number; changedDays: number; corrections: number };
  replace: { seconds: number; lostDays: number };
}

export function previewImport(state: State, file: ExportFile, options: ImportOptions): ImportPreview {
  const here = trackedDays(state.days, state.extras);
  const merged = applyImport(state, file, "merge", options);
  const mergedDays = trackedDays(merged.days, merged.extras);
  const replaced = applyImport(state, file, "replace", options);
  const replacedDays = trackedDays(replaced.days, replaced.extras);
  const all = allDays(file);
  const dates = Object.keys(all).filter((date) => measured(all[date])).sort();
  const worked = (days: Days): string[] => Object.keys(days).filter((date) => measured(days[date]));
  return {
    from: dates[0],
    to: dates[dates.length - 1],
    days: dates.length,
    fileSeconds: secondsOf(all),
    fileCorrections: file.corrections.length,
    ignored: file.ignored,
    tooOld: dates.filter((date) => date < options.oldest).length,
    ownData: whereFrom(state, file.id, file.days) === state.extras.id,
    before: secondsOf(here),
    merge: {
      seconds: secondsOf(mergedDays),
      newDays: worked(mergedDays).filter((date) => !measured(own(here, date))).length,
      // Any figure, not only the total: an hour or a repository can change alone.
      changedDays: worked(here).filter((date) => missingFrom(dayIn(here, date), dayIn(mergedDays, date))).length,
      corrections: merged.extras.corrections.length - state.extras.corrections.length,
    },
    replace: {
      seconds: secondsOf(replacedDays),
      lostDays: worked(here).filter((date) => !measured(own(replacedDays, date))).length,
    },
  };
}

/** Whether anything happened on a day in the editor. Commits come from Git, on every computer that has the repository. */
function measured(day: DayRecord | undefined): boolean {
  return day !== undefined && hasAnything({ ...day, commits: 0 });
}

function secondsOf(days: Days): number {
  return sumOf(Object.values(days).map((day) => day.activeSeconds));
}

export interface ImportOptions {
  /** The oldest day still kept here. */
  oldest: DayKey;
  /** Makes a fresh id. */
  newId: () => string;
}

/**
 * Puts an export into what is stored here.
 *
 * Merging must be safe to repeat, so it is never a plain sum. Each computer's
 * days live under that computer's id. A second file from the same one is laid
 * over the first, keeping the larger reading of each day, and only different
 * computers are added together. This computer's own days are compared with what
 * is here, and only what is missing goes in.
 *
 * Replacing starts over with the file's days under the id they came with, and a
 * new id for this computer. Time tracked from then on is separate from the
 * file's, so merging that same file later finds its own days and adds nothing.
 */
export function applyImport(state: State, file: ExportFile, mode: ImportMode, options: ImportOptions): State {
  const start =
    mode === "merge" ? state : { days: emptyDatabase().days, extras: emptyExtras(options.newId()) };
  const parts: [string | undefined, Days][] = [[file.id, file.days], ...Object.entries(file.sources)];
  const taken = parts.reduce((current, [id, days]) => take(current, id, days, options.newId), start);
  const deleted = [...new Set([...start.extras.deleted, ...file.deleted])].sort();
  return {
    days: dropBefore(taken.days, options.oldest),
    extras: dropExtrasBefore(
      {
        ...taken.extras,
        corrections: readCorrections([...file.corrections, ...start.extras.corrections]).filter(
          ({ id }) => !deleted.includes(id)
        ),
        deleted,
      },
      options.oldest
    ),
  };
}

function take(state: State, id: string | undefined, days: Days, newId: () => string): State {
  if (Object.keys(days).length === 0) {
    return state;
  }
  const { extras } = state;
  const target = whereFrom(state, id, days);
  if (target === extras.id) {
    const have = addDays(state.days, extras.restored);
    const gaps: Days = {};
    for (const [date, day] of Object.entries(days)) {
      const gap = missingFrom(own(have, date), day);
      if (gap) {
        gaps[date] = gap;
      }
    }
    return { ...state, extras: { ...extras, restored: addDays(extras.restored, gaps) } };
  }
  const known = target === undefined ? {} : (own(extras.sources, target) ?? {});
  const sources = Object.fromEntries(Object.entries(extras.sources).filter(([other]) => other !== target));
  // A source first seen in a 1.x export had to be given an id. Once a 2.0 export
  // of the same data arrives, it takes the real one.
  put(sources, id ?? target ?? newId(), largerDays(known, days));
  return { ...state, extras: { ...extras, sources } };
}

/**
 * Whose days these are: this computer's, a source seen before, or undefined.
 *
 * The id settles it when it is known here. A 1.x export has none, and a
 * computer that sent one of those may later send a 2.0 file, so otherwise the
 * days themselves are looked at.
 */
function whereFrom(state: State, id: string | undefined, days: Days): string | undefined {
  const { extras } = state;
  if (id !== undefined && (id === extras.id || Object.hasOwn(extras.sources, id))) {
    return id;
  }
  if (sameWork(days, addDays(state.days, extras.restored))) {
    return extras.id;
  }
  return Object.keys(extras.sources).find((source) => sameWork(days, own(extras.sources, source) ?? {}));
}

/** Less than this in common could be chance, unless all of the first set is in the second. */
const ENOUGH_SECONDS = 10 * 60;

/**
 * Whether two sets of days are readings of the same work. They are when they
 * share days and, on each, one reading holds all of the other: every hour, every
 * language and every folder. Two computers in use on the same day do not do that.
 */
function sameWork(a: Days, b: Days): boolean {
  const dates = Object.keys(a).filter((date) => measured(a[date]));
  const shared = dates.filter((date) => measured(own(b, date)));
  if (shared.length === 0) {
    return false;
  }
  if (shared.length === dates.length && shared.every((date) => holds(dayIn(b, date), dayIn(a, date)))) {
    return true;
  }
  const common = sumOf(shared.map((date) => Math.min(dayIn(a, date).activeSeconds, dayIn(b, date).activeSeconds)));
  return (
    common >= ENOUGH_SECONDS &&
    shared.every((date) => holds(dayIn(a, date), dayIn(b, date)) || holds(dayIn(b, date), dayIn(a, date)))
  );
}

function holds(larger: DayRecord, smaller: DayRecord): boolean {
  // Not commits: a rebase can lower that count in the later of two readings.
  return missingFrom({ ...larger, commits: 0 }, { ...smaller, commits: 0 }) === undefined;
}
