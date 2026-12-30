import { isDayKey, type DayKey } from "./day";
import { add, put, type Tally } from "./maps";
import { projectRecord, REPO_ROOT, safeFolder, type ProjectRecord } from "./project";
import { emptyDay, type Days, type DayRecord } from "./record";

/**
 * The version of `activity.json`. 2 since 1.0.0, and 2.0.0 keeps it: a 1.x
 * window sets a file with a higher number aside and starts again from nothing.
 */
export const SCHEMA_VERSION = 2;

export interface Database {
  version: number;
  days: Days;
}

export function emptyDatabase(): Database {
  return { version: SCHEMA_VERSION, days: {} };
}

/**
 * JSON that Almanac cannot safely take over. The caller sets the file aside,
 * because starting empty would write that emptiness over it within seconds.
 */
export class UnreadableFile extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "UnreadableFile";
  }
}

export type Fields = Record<string, unknown>;

export function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Anything that is not a positive number is nothing, so a bad field costs that field only. */
export function amount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function readDatabase(value: unknown): Database {
  if (value === null || value === undefined) {
    return emptyDatabase();
  }
  if (!isFields(value)) {
    throw new UnreadableFile("it does not hold an object");
  }
  if (typeof value.version === "number" && value.version > SCHEMA_VERSION) {
    throw new UnreadableFile(`a newer Almanac wrote it (format ${value.version}, this one reads ${SCHEMA_VERSION})`);
  }
  return { version: SCHEMA_VERSION, days: value.days === undefined ? {} : readDays(value.days) };
}

export function readDays(value: unknown): Days {
  if (!isFields(value)) {
    throw new UnreadableFile("its `days` are not a map of days");
  }
  const days: Days = {};
  for (const [date, day] of Object.entries(value)) {
    if (isDayKey(date)) {
      days[date] = readDay(date, day);
    }
  }
  return days;
}

function readDay(date: DayKey, value: unknown): DayRecord {
  if (!isFields(value)) {
    return emptyDay(date);
  }
  const composition = isFields(value.composition) ? value.composition : {};
  return {
    date,
    activeSeconds: amount(value.activeSeconds),
    languages: readTally(value.languages),
    projects: readProjects(value.projects),
    hours: Array.from({ length: 24 }, (_, hour) => amount(Array.isArray(value.hours) ? value.hours[hour] : 0)),
    signals: readTally(value.signals),
    edits: amount(value.edits),
    saves: amount(value.saves),
    files: amount(value.files),
    sessions: amount(value.sessions),
    ...(typeof value.commits === "number" ? { commits: amount(value.commits) } : {}),
    composition: {
      typedChars: amount(composition.typedChars),
      // Before 1.0 the same count was called `insertedChars`.
      blockChars: amount(composition.blockChars ?? composition.insertedChars),
      blockCount: amount(composition.blockCount),
    },
  };
}

function readTally(value: unknown): Tally {
  const tally: Tally = {};
  for (const [key, entry] of Object.entries(isFields(value) ? value : {})) {
    put(tally, key, amount(entry));
  }
  return tally;
}

/**
 * Before 1.0 a project was a workspace folder's name and its seconds. Which
 * repository the folder was in was never recorded, so each name becomes a
 * repository with all its time at the root. That is what the old file claimed.
 */
function readProjects(value: unknown): Record<string, ProjectRecord> {
  const projects: Record<string, ProjectRecord> = {};
  for (const [name, entry] of Object.entries(isFields(value) ? value : {})) {
    if (typeof entry === "number") {
      put(projects, name, projectRecord({ [REPO_ROOT]: amount(entry) }));
    } else if (isFields(entry)) {
      const folders: Tally = {};
      for (const [folder, seconds] of Object.entries(isFields(entry.folders) ? entry.folders : {})) {
        add(folders, safeFolder(folder), amount(seconds));
      }
      // The folders are the truth and the total only repeats them. A total with
      // nothing in the folders is the exception: its time goes to the root.
      const record = projectRecord(folders);
      const total = amount(entry.seconds);
      put(projects, name, record.seconds === 0 && total > 0 ? projectRecord({ [REPO_ROOT]: total }) : record);
    }
  }
  return projects;
}
