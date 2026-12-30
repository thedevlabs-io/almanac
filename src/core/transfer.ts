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
  type Fork,
} from "./extras";
import { own, put, sumOf } from "./maps";
import { emptyDatabase, isFields, readDays, SCHEMA_VERSION } from "./read";
import {
  addDays,
  dayIn,
  dropBefore,
  emptyDay,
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
  /** Whether the file says where it is from. If not, `ownData` was worked out from its days. */
  named: boolean;
  /** Until when the file and this computer have one history, if one of them began as a copy of the other. */
  sharedUntil: DayKey | undefined;
  before: number;
  merge: { seconds: number; newDays: number; changedDays: number; newCorrections: number; goneCorrections: number };
  replace: { seconds: number; lostDays: number; goneCorrections: number };
}

export function previewImport(state: State, file: ExportFile, options: ImportOptions): ImportPreview {
  const here = trackedDays(state.days, state.extras);
  const merged = applyImport(state, file, "merge", options);
  const mergedDays = trackedDays(merged.days, merged.extras);
  const replaced = applyImport(state, file, "replace", options);
  const replacedDays = trackedDays(replaced.days, replaced.extras);
  const kept = dropBefore(file.days, options.oldest);
  const shared = sharedHistory(state, file.id, kept);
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
    ownData: whereFrom(state, file.id, kept) === state.extras.id,
    named: file.id !== undefined,
    sharedUntil: shared?.with === state.extras.id ? shared.until : undefined,
    before: secondsOf(here),
    merge: {
      seconds: secondsOf(mergedDays),
      newDays: worked(mergedDays).filter((date) => !measured(own(here, date))).length,
      // Any figure, not only the total: an hour or a repository can change alone.
      changedDays: worked(here).filter((date) => missingFrom(dayIn(here, date), dayIn(mergedDays, date))).length,
      newCorrections: without(merged.extras.corrections, state.extras.corrections),
      goneCorrections: without(state.extras.corrections, merged.extras.corrections),
    },
    replace: {
      seconds: secondsOf(replacedDays),
      lostDays: worked(here).filter((date) => !measured(own(replacedDays, date))).length,
      goneCorrections: without(state.extras.corrections, replaced.extras.corrections),
    },
  };
}

/** How many of the first are not in the second. */
function without(some: Correction[], others: Correction[]): number {
  const ids = new Set(others.map(({ id }) => id));
  return some.filter(({ id }) => !ids.has(id)).length;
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
  const taken = parts.reduce((current, [id, days]) => take(current, id, dropBefore(days, options.oldest), options.newId), start);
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
  const shared = sharedHistory(state, id, days);
  if (!shared || id === undefined) {
    return place(state, id, days, newId);
  }
  const { with: other, until } = shared;
  const early = Object.fromEntries(Object.entries(days).filter(([date]) => date <= until));
  const next = lay(state, other, other, early);
  const forks = { ...next.extras.forks, [id]: shared };
  return place({ ...next, extras: { ...next.extras, forks } }, id, dropBefore(days, shift(until, 1)), newId);
}

/** Puts days that are one computer's with what is known of that computer. */
function place(state: State, id: string | undefined, days: Days, newId: () => string): State {
  if (Object.keys(days).length === 0) {
    return state;
  }
  const target = whereFrom(state, id, days);
  // A source first seen in a 1.x export goes by a made-up id. Once a 2.0 export
  // of the same data arrives, it takes the real one.
  const name = isNamed(target) ? target : isNamed(id) ? id : (target ?? id ?? UNNAMED + newId());
  return lay(state, target, name, days);
}

/** Lays days over the ones known under `target`, keeping the larger reading of each, and files them under `name`. */
function lay(state: State, target: string | undefined, name: string, days: Days): State {
  const { extras } = state;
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
  put(sources, name, largerDays(known, days));
  return { ...state, extras: { ...extras, sources } };
}

/**
 * Whether the computer this file is from began with a copy of a history that is
 * here, or the other way round, and until when they are one.
 *
 * It happens when a computer is set up from another one and both stay in use.
 * What they have in common counts once, and what each did afterwards is work of
 * its own. The day of the copy cannot be divided, so there the larger reading is
 * kept. The date is remembered, because each import makes the two more alike.
 */
function sharedHistory(state: State, id: string | undefined, days: Days): Fork | undefined {
  const { extras } = state;
  if (!isNamed(id) || id === extras.id) {
    return undefined;
  }
  const remembered = own(extras.forks, id);
  if (remembered && (remembered.with === extras.id || Object.hasOwn(extras.sources, remembered.with))) {
    return remembered;
  }
  const others: [string, Days][] = [
    [extras.id, addDays(state.days, extras.restored)],
    ...Object.entries(extras.sources).filter(([other]) => other !== id && isNamed(other)),
  ];
  for (const [other, known] of others) {
    const equal = equalDays(days, known);
    if (isSameHistory(equal)) {
      const last = equal.map(({ date }) => date).sort().at(-1) ?? "";
      const next = [days, known].map((each) => Object.keys(each).filter((date) => date > last && measured(each[date])).sort()[0]);
      return { with: other, until: next[0] !== undefined && next[0] === next[1] ? next[0] : last };
    }
  }
  return undefined;
}

/** A source that came from a 1.x export, which carries no id. The mark lets a real id take its place later. */
const UNNAMED = "unnamed-";

const isNamed = (id: string | undefined): id is string => id !== undefined && !id.startsWith(UNNAMED);

/**
 * Whose days these are: this computer's, a source seen before, or undefined.
 *
 * Between two real ids the ids decide. Two computers can do much the same work in
 * the same hour, and a guess there would lose time. A 1.x export has no id, so
 * for those the days themselves are looked at.
 */
function whereFrom(state: State, id: string | undefined, days: Days): string | undefined {
  const { extras } = state;
  if (id !== undefined && (id === extras.id || Object.hasOwn(extras.sources, id))) {
    return id;
  }
  const mine = addDays(state.days, extras.restored);
  if (!isNamed(id) && (isReadingOf(days, mine) || isSameHistory(equalDays(days, mine)))) {
    return extras.id;
  }
  return Object.keys(extras.sources).find((source) => {
    const known = own(extras.sources, source) ?? {};
    return (
      (!isNamed(id) || !isNamed(source)) &&
      (isReadingOf(days, known) ||
        (isReadingOf(known, days) && inCommon(days, known) >= ENOUGH_SECONDS) ||
        isSameHistory(equalDays(days, known)))
    );
  });
}

/** The days that are the same in every hour, language and folder in both. */
function equalDays(a: Days, b: Days): DayRecord[] {
  return Object.values(a).filter((day) => {
    const other = own(b, day.date);
    return measured(day) && other !== undefined && holds(other, day) && holds(day, other);
  });
}

/**
 * Whether equal days are proof of one history. Two people do not manage several
 * of them, and nor do two computers, unless the files of one were copied to the
 * other or put back from a backup.
 */
function isSameHistory(equal: DayRecord[]): boolean {
  return equal.length >= SAME_DAYS && weightOf(equal) >= SAME_SECONDS;
}

/** Less than this in common could be chance. */
const ENOUGH_SECONDS = 10 * 60;
/** Not all of it, because the days could have been read a little differently by an older version. */
const MOST = 0.9;
const SAME_DAYS = 3;
const SAME_SECONDS = 60 * 60;

/**
 * Whether `days` is an earlier reading of `known`: nearly all of its time is on
 * days that `known` holds in full, every hour, language and folder.
 */
function isReadingOf(days: Days, known: Days): boolean {
  const all = Object.values(days).filter(measured);
  const held = all.filter((day) => holds(own(known, day.date), day));
  return held.length > 0 && (weightOf(all) > 0 ? weightOf(held) >= MOST * weightOf(all) : held.length === all.length);
}

function inCommon(a: Days, b: Days): number {
  return sumOf(Object.values(a).map((day) => Math.min(day.activeSeconds, dayIn(b, day.date).activeSeconds)));
}

/** Repository time can be there without day time, so the larger of the two says how much a day holds. */
function weightOf(days: DayRecord[]): number {
  return sumOf(
    days.map((day) => Math.max(day.activeSeconds, sumOf(Object.values(day.projects).map((project) => project.seconds))))
  );
}

/**
 * Whether a day has all the time of another. Not looked at: commits, which a
 * rebase can lower, and characters, which 0.x counted in another way.
 */
function holds(larger: DayRecord | undefined, smaller: DayRecord): boolean {
  const timeOnly = (day: DayRecord): DayRecord => ({ ...day, commits: 0, composition: emptyDay(day.date).composition });
  return missingFrom(larger && timeOnly(larger), timeOnly(smaller)) === undefined;
}
