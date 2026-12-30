import { isDayKey, type DayKey } from "./day";
import { put } from "./maps";
import { isFields, readDays, UnreadableFile } from "./read";
import { addDays, dropBefore, type Days } from "./record";

/**
 * What 2.0 stores that 1.x has no place for, in a file of its own.
 *
 * `activity.json` stays exactly as 1.x left it, so a window still running 1.x
 * goes on adding to it and never sees, or erases, anything in here.
 */
export interface Extras {
  version: number;
  /** Random, and names this computer's data in an export. It says nothing about the computer. */
  id: string;
  /** Time that an import of this computer's own data found missing from `activity.json`. */
  restored: Days;
  /** Days imported from elsewhere, by the id their export carried. */
  sources: Record<string, Days>;
  /** For a source that shares its beginnings with another set of days here: with which, and until when. */
  forks: Record<string, Fork>;
  corrections: Correction[];
  /** Ids of corrections that were deleted, so an old export cannot bring them back. */
  deleted: string[];
}

/** Two computers that were one until a day, because the files of one were copied to the other. */
export interface Fork {
  with: string;
  until: DayKey;
}

export const EXTRAS_VERSION = 1;

/** Time added or taken away by hand. Never folded into the tracked figures. */
export interface Correction {
  id: string;
  date: DayKey;
  /** Negative when time was taken away. Never zero. */
  seconds: number;
  /** The repository it is about, or empty for the day as a whole. */
  repo: string;
  note: string;
}

export const MAX_NOTE = 200;
export const MAX_NAME = 200;
export const MAX_CORRECTION_SECONDS = 24 * 60 * 60;

export function emptyExtras(id: string): Extras {
  return { version: EXTRAS_VERSION, id, restored: {}, sources: {}, forks: {}, corrections: [], deleted: [] };
}

export function readExtras(value: unknown): Extras {
  if (!isFields(value) || !isId(value.id)) {
    throw new UnreadableFile("it does not hold Almanac's own data");
  }
  if (typeof value.version === "number" && value.version > EXTRAS_VERSION) {
    throw new UnreadableFile(`a newer Almanac wrote it (format ${value.version}, this one reads ${EXTRAS_VERSION})`);
  }
  const deleted = readIds(value.deleted);
  return {
    version: EXTRAS_VERSION,
    id: value.id,
    restored: value.restored === undefined ? {} : readDays(value.restored),
    sources: readSources(value.sources),
    forks: readForks(value.forks),
    corrections: readCorrections(value.corrections).filter(({ id }) => !deleted.includes(id)),
    deleted,
  };
}

export function readSources(value: unknown): Record<string, Days> {
  const sources: Record<string, Days> = {};
  for (const [id, days] of Object.entries(isFields(value) ? value : {})) {
    if (isId(id)) {
      put(sources, id, readDays(days));
    }
  }
  return sources;
}

function readForks(value: unknown): Record<string, Fork> {
  return Object.fromEntries(
    Object.entries(isFields(value) ? value : {}).flatMap(([id, fork]) =>
      isId(id) && isFields(fork) && isId(fork.with) && isDayKey(fork.until) ? [[id, { with: fork.with, until: fork.until }]] : []
    )
  );
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9-]{8,64}$/.test(value);
}

export function readIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(isId))].sort() : [];
}

/** One line of plain text. Control characters go, because this ends up in a CSV and in HTML. */
export function cleanText(value: unknown, longest: number): string {
  return typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
        .trim()
        .slice(0, longest)
    : "";
}

export function readCorrections(value: unknown): Correction[] {
  const byId = new Map<string, Correction>();
  for (const entry of Array.isArray(value) ? value : []) {
    if (!isFields(entry) || !isId(entry.id) || !isDayKey(entry.date)) {
      continue;
    }
    const seconds = typeof entry.seconds === "number" && Number.isFinite(entry.seconds) ? Math.round(entry.seconds) : 0;
    if (seconds !== 0 && Math.abs(seconds) <= MAX_CORRECTION_SECONDS) {
      byId.set(entry.id, {
        id: entry.id,
        date: entry.date,
        seconds,
        repo: cleanText(entry.repo, MAX_NAME),
        note: cleanText(entry.note, MAX_NOTE),
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** Everything tracked, wherever it was: this computer's own file and every import. */
export function trackedDays(ownDays: Days, extras: Extras): Days {
  return Object.values(extras.sources).reduce(addDays, addDays(ownDays, extras.restored));
}

export function dropExtrasBefore(extras: Extras, oldest: DayKey): Extras {
  const sources = Object.fromEntries(
    Object.entries(extras.sources)
      .map(([id, days]): [string, Days] => [id, dropBefore(days, oldest)])
      .filter(([, days]) => Object.keys(days).length > 0)
  );
  return {
    ...extras,
    restored: dropBefore(extras.restored, oldest),
    sources,
    corrections: extras.corrections.filter((correction) => correction.date >= oldest),
  };
}
