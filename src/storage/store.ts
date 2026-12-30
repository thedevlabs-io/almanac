import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { keyOf, shift, type DayKey } from "../core/day";
import {
  dropExtrasBefore,
  emptyExtras,
  readExtras,
  trackedDays,
  type Correction,
  type Extras,
} from "../core/extras";
import type { ProjectRef } from "../core/project";
import { emptyDatabase, readDatabase, readDays, type Database } from "../core/read";
import {
  addDays,
  applyProjectTime,
  applyTick,
  dayIn,
  dropBefore,
  missingFrom,
  type Counter,
  type DayRecord,
  type Days,
  type Tick,
} from "../core/record";
import {
  applyImport,
  exportOf,
  previewImport,
  type ExportFile,
  type ImportMode,
  type ImportPreview,
  type State,
} from "../core/transfer";
import { isCode, prepare, setAside, stampOf, timeStamp, withLock, writeWhole, type Held, type Prepared } from "./files";

/** Tracked days, in the format 1.x reads and writes too. */
const ACTIVITY = "activity.json";
/** Imports and corrections, which 1.x knows nothing about. */
const EXTRAS = "almanac-2.json";
/** What `activity.json` was before 2.0 first wrote to it. */
const UPGRADE_COPY = "activity.before-2.0.json";
const IMPORT_COPY = "before-import-";
/** A change to both files, written down before either, so that it can be finished after a crash. */
const PENDING = "almanac-2.pending.json";

/**
 * Edits arrive per keystroke, so writes wait for each other. A hard kill can
 * cost two seconds of data, and an ordinary exit flushes.
 */
const WRITE_DELAY_MS = 2000;
/** Somebody is waiting for these writes, so they try for the lock for about two seconds. */
const PATIENT_ATTEMPTS = 80;

/** The stamp of a file that was written and then could not be looked at. */
const UNKNOWN = "unknown";

interface Loaded<T> {
  value: T;
  text: string;
  stamp: string;
}

interface Pending {
  before: Days;
  days: Days;
  extras: Extras;
}

/** Everything Almanac may leave beside its two files: copies, files it could not read, and what a crash left. */
const COPIES = new RegExp(
  "^(" +
    "activity\\.before-2\\.0\\.json(\\..+\\.tmp)?|" +
    `${IMPORT_COPY}.+\\.json(\\..+\\.tmp)?|` +
    "(activity|almanac-2|almanac-2\\.pending)\\.json\\..+\\.(corrupt|tmp)|" +
    // Left by a crash of 1.3 or older.
    "activity\\.json\\.tmp|" +
    "activity\\.json\\.lock\\..+\\.stale" +
    ")$"
);

function orBusy(done: boolean): void {
  if (!done) {
    throw new Error("Another VS Code window is saving. Try again.");
  }
}

const sameDays = (a: Days, b: Days): boolean => JSON.stringify(a) === JSON.stringify(b);

/** This computer's id, from the start of a file that is broken further on. With a new one, its own exports would look foreign. */
function idIn(text: string): string | undefined {
  return /^\s*\{\s*"version"\s*:\s*\d+\s*,\s*"id"\s*:\s*"([a-z0-9-]{8,64})"/.exec(text)?.[1];
}

const absent = <T>(value: T): Loaded<T> => ({ value, text: "", stamp: "" });

/**
 * Two files, shared by every VS Code window on the computer.
 *
 * Every window runs its own copy of this. A window holds only what it has not
 * written yet, the delta. To write, it takes the lock, reads the file again and
 * adds the delta to what is there now, so no window can write over another's
 * minutes. What it shows is the files plus its own delta.
 */
export class Store {
  private activity: Loaded<Database> = absent(emptyDatabase());
  private extras: Loaded<Extras> = absent(emptyExtras(randomUUID()));
  private delta: Days = {};
  /** A delta being written. Still shown, until the file has it. */
  private inFlight: Days = {};
  private tracked: Days | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** One sync at a time, in the order they were asked for. */
  private queue: Promise<unknown> = Promise.resolve();
  private movedByOthers = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly directory: string,
    private readonly retentionDays: () => number,
    private readonly now: () => Date = () => new Date()
  ) {}

  private at(name: string): string {
    return path.join(this.directory, name);
  }

  /** The oldest day that is kept. Settings are cleaned before they get here. */
  get oldest(): DayKey {
    return shift(keyOf(this.now()), -this.retentionDays());
  }

  /** Every tracked day: the files, the imports and what this window has not written yet. */
  get days(): Days {
    this.tracked ??= trackedDays(this.ownDays, this.extras.value);
    return this.tracked;
  }

  private get ownDays(): Days {
    return addDays(addDays(this.activity.value.days, this.inFlight), this.delta);
  }

  get corrections(): Correction[] {
    return this.extras.value.corrections;
  }

  day(date: DayKey): DayRecord {
    return dayIn(this.days, date);
  }

  /** Whether another window has written the file while this one was open. */
  get otherWindowSeen(): boolean {
    return this.movedByOthers;
  }

  /** Fires after the files changed, whichever window changed them. */
  onDidChange(listener: () => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  addTick(date: DayKey, tick: Tick): void {
    this.record(date, (day) => applyTick(day, tick));
  }

  addProjectTime(date: DayKey, project: ProjectRef, seconds: number): void {
    this.record(date, (day) => applyProjectTime(day, project, seconds));
  }

  count(date: DayKey, counter: Counter): void {
    this.record(date, (day) => ({ ...day, [counter]: day[counter] + 1 }));
  }

  /**
   * A count read whole from Git, where the larger reading wins. One that is no
   * larger changes nothing and is not written. After a rebase that squashes
   * commits, the day keeps the higher count.
   */
  setCommits(date: DayKey, commits: number): void {
    if (commits > (this.day(date).commits ?? 0) && date >= this.oldest) {
      this.record(date, (day) => ({ ...day, commits }));
    }
  }

  private record(date: DayKey, change: (day: DayRecord) => DayRecord): void {
    this.delta = { ...this.delta, [date]: change(dayIn(this.delta, date)) };
    this.tracked = undefined;
    this.timer ??= setTimeout(() => void this.flush(), WRITE_DELAY_MS);
  }

  load(): Promise<void> {
    return this.sync();
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    return this.sync();
  }

  /** Reads what other windows wrote, and writes this one's delta if there is any. */
  sync(): Promise<void> {
    return this.enqueue(async () => {
      this.inFlight = this.delta;
      this.delta = {};
      const writing = Object.keys(this.inFlight).length > 0;
      try {
        const done = await this.locked(async (held) => {
          await this.finishPending();
          const disk = await this.readActivity();
          const extras = await this.readExtras();
          const days = dropBefore(addDays(disk.value.days, this.inFlight), this.oldest);
          const pruned = Object.keys(days).length < Object.keys(disk.value.days).length;
          await this.commit(disk, writing || pruned ? days : undefined, extras, undefined, held);
        });
        if (!done) {
          console.error("[Almanac] another window is writing. This one tries again shortly.");
        }
      } catch (error) {
        console.error("[Almanac] could not save activity data:", error);
      }
      this.putBack();
    });
  }

  /** Whatever a failed write did not land goes back in front of what came after it. */
  private putBack(): void {
    if (Object.keys(this.inFlight).length > 0) {
      this.delta = addDays(this.inFlight, this.delta);
      this.inFlight = {};
      this.tracked = undefined;
      this.timer ??= setTimeout(() => void this.flush(), WRITE_DELAY_MS);
    }
  }

  addCorrection(correction: Correction): Promise<void> {
    return this.change(({ days, extras }) => ({
      days,
      extras: { ...extras, corrections: [...extras.corrections.filter(({ id }) => id !== correction.id), correction] },
    }));
  }

  removeCorrection(id: string): Promise<void> {
    return this.change(({ days, extras }) => ({
      days,
      extras: {
        ...extras,
        corrections: extras.corrections.filter((correction) => correction.id !== id),
        deleted: [...new Set([...extras.deleted, id])].sort(),
      },
    }));
  }

  /** Everything stored, as one file. */
  async export(): Promise<string> {
    await this.flush();
    if (this.extras.stamp === "") {
      // The id in the export has to be the one this computer goes on with.
      await this.change((state) => state);
    }
    return exportOf({ days: this.ownDays, extras: this.extras.value });
  }

  async previewImport(file: ExportFile): Promise<ImportPreview> {
    await this.flush();
    return previewImport({ days: this.ownDays, extras: this.extras.value }, file, this.importOptions);
  }

  private get importOptions(): { oldest: DayKey; newId: () => string } {
    return { oldest: this.oldest, newId: randomUUID };
  }

  /** Writes a backup first and returns where it is. Without one, nothing is imported. */
  async import(file: ExportFile, mode: ImportMode): Promise<string> {
    await this.flush();
    const backup = this.at(`${IMPORT_COPY}${timeStamp(this.now())}.json`);
    await this.change((state) => applyImport(state, file, mode, this.importOptions), backup);
    return backup;
  }

  /**
   * Deletes everything, the copies made before an upgrade or an import included.
   * Another window may still hold a few seconds it has not written. It adds
   * those afterwards, and they did happen.
   */
  async clear(): Promise<void> {
    let dropped: Days = {};
    try {
      await this.change(() => {
        dropped = this.delta;
        this.delta = {};
        return { days: {}, extras: emptyExtras(randomUUID()) };
      });
    } catch (error) {
      this.delta = addDays(dropped, this.delta);
      throw error;
    }
    // With the lock held no other window is in the middle of a write, so every `.tmp` is left over from a crash.
    await this.enqueue(() =>
      this.locked(async () => {
        for (const name of await fs.readdir(this.directory)) {
          if (COPIES.test(name)) {
            await fs.rm(this.at(name), { force: true });
          }
        }
      }, PATIENT_ATTEMPTS)
    ).then(orBusy);
  }

  /** Changes what is stored, because somebody asked for it. Throws when it did not work. */
  private change(step: (state: State) => State, backup?: string): Promise<void> {
    return this.enqueue(async () => {
      const done = await this.locked(async (held) => {
        await this.finishPending();
        const disk = await this.readActivity();
        const extras = await this.readExtras();
        const before: State = { days: disk.value.days, extras: extras.value };
        if (backup) {
          await writeWhole(backup, exportOf(before));
        }
        const after = step(before);
        await this.commit(disk, sameDays(after.days, before.days) ? undefined : after.days, extras, after.extras, held);
      }, PATIENT_ATTEMPTS);
      orBusy(done);
    });
  }

  private enqueue<T>(step: () => Promise<T>): Promise<T> {
    const next = this.queue.then(step, step);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private locked(step: (held: Held) => Promise<void>, attempts?: number): Promise<boolean> {
    return withLock(`${this.at(ACTIVITY)}.lock`, step, attempts);
  }

  private async readActivity(): Promise<Loaded<Database>> {
    const seen = this.activity.stamp;
    const disk = await this.read(ACTIVITY, this.activity, readDatabase, emptyDatabase);
    if (seen !== "" && seen !== UNKNOWN && disk.stamp !== seen) {
      this.movedByOthers = true;
    }
    return disk;
  }

  private readExtras(): Promise<Loaded<Extras>> {
    return this.read(EXTRAS, this.extras, readExtras, (text) =>
      // With no file yet, the id made at the start stays, or every read would change it.
      text === "" && this.extras.stamp === "" ? this.extras.value : emptyExtras(idIn(text) ?? randomUUID())
    );
  }

  /** The file as it is now. A stamp that did not move saves reading it. */
  private async read<T>(
    name: string,
    known: Loaded<T>,
    parse: (value: unknown) => T,
    /** Given the text of a file that could not be read, or an empty one when there is no file. */
    empty: (text: string) => T
  ): Promise<Loaded<T>> {
    const file = this.at(name);
    const stamp = await stampOf(file);
    if (stamp === "") {
      return absent(empty(""));
    }
    if (stamp === known.stamp) {
      return known;
    }
    const text = await fs.readFile(file, "utf8");
    try {
      return { value: parse(JSON.parse(text)), text, stamp };
    } catch (error) {
      // Kept under another name. If that fails too, this throws and nothing is written.
      await setAside(file, error);
      return absent(empty(text));
    }
  }

  /**
   * Finishes a change to both files that a crash cut in two. Called with the lock
   * held, before anything is read, so no 2.0 window ever sees half of one.
   *
   * Such a change only ever takes days out of the activity file, by replacing or
   * deleting. So doing it once more, when it was done already, changes nothing.
   */
  private async finishPending(): Promise<void> {
    const text = await fs.readFile(this.at(PENDING), "utf8").catch((error: unknown) => {
      if (isCode(error, "ENOENT")) {
        return "";
      }
      throw error;
    });
    if (text === "") {
      return;
    }
    let pending: Pending;
    try {
      const value = JSON.parse(text) as Record<keyof Pending, unknown>;
      pending = { before: readDays(value.before), days: readDays(value.days), extras: readExtras(value.extras) };
    } catch (error) {
      await setAside(this.at(PENDING), error);
      return;
    }
    const { value, stamp } = await this.readActivity();
    const before = Object.entries(dropBefore(pending.before, this.oldest));
    // A file that is gone or damaged was not reached either.
    // With the old days still there, the activity file was not reached. A 1.x
    // window may have added to it since, and that stays.
    if (stamp === "" || before.every(([date, day]) => missingFrom(value.days[date], day) === undefined)) {
      const since = Object.entries(value.days).flatMap(([date, day]) => {
        const gap = missingFrom(pending.before[date], day);
        return gap ? [[date, gap] as const] : [];
      });
      await writeWhole(this.at(EXTRAS), JSON.stringify(pending.extras));
      await writeWhole(
        this.at(ACTIVITY),
        JSON.stringify({ ...value, days: addDays(pending.days, Object.fromEntries(since)) })
      );
    }
    await fs.rm(this.at(PENDING), { force: true });
  }

  /**
   * Writes what changed and takes over the result. Called with the lock held.
   *
   * `almanac-2.json` goes first. Its absence is what tells that 2.0 has never
   * written here, so the copy of the 1.x file is made before either.
   */
  private async commit(
    disk: Loaded<Database>,
    days: Days | undefined,
    extras: Loaded<Extras>,
    changed: Extras | undefined,
    held: Held
  ): Promise<void> {
    let nextExtras = extras;
    let nextActivity = disk;
    const kept = dropExtrasBefore(changed ?? extras.value, this.oldest);
    const extrasText = JSON.stringify(kept);
    const outdated = extras.stamp !== "" && extrasText !== JSON.stringify(extras.value);
    if (days || changed || outdated) {
      if (extras.stamp === "" && disk.stamp !== "") {
        await this.copyBeforeUpgrade();
      }
      const value: Database = { ...disk.value, days: dropBefore(days ?? {}, this.oldest) };
      const text = JSON.stringify(value);
      const both = days !== undefined && changed !== undefined;
      const pending: Pending | undefined = both ? { before: disk.value.days, days, extras: kept } : undefined;
      // Everything is on the disk before anything is moved, so a full disk stops this while nothing has changed.
      const ready: Prepared[] = [];
      const write = async (name: string, content: string): Promise<Prepared> => {
        const file = await prepare(this.at(name), content);
        ready.push(file);
        return file;
      };
      let extrasMoved = false;
      try {
        const note = pending && (await write(PENDING, JSON.stringify(pending)));
        const extrasFile =
          extras.stamp === "" || changed || outdated ? await write(EXTRAS, extrasText) : undefined;
        const activityFile = days && (await write(ACTIVITY, text));
        if (!(await held())) {
          throw new Error("Another VS Code window took over the files. Try again.");
        }
        await note?.finish();
        if (extrasFile) {
          await extrasFile.finish();
          extrasMoved = true;
          nextExtras = { value: kept, text: extrasText, stamp: await this.stampAfterWrite(EXTRAS) };
        }
        if (activityFile) {
          await activityFile.finish();
          // From here on the delta is in the file. Nothing after may put it back.
          this.inFlight = {};
          nextActivity = { value, text, stamp: await this.stampAfterWrite(ACTIVITY) };
        }
      } catch (error) {
        await Promise.all(ready.map((file) => file.drop()));
        // The two files belong together, so a change that got half way is undone.
        // Should even that fail, the note stays, and the next step finishes the change.
        if (extrasMoved && changed) {
          await (extras.text ? writeWhole(this.at(EXTRAS), extras.text) : fs.rm(this.at(EXTRAS), { force: true }));
        }
        if (both) {
          await fs.rm(this.at(PENDING), { force: true });
        }
        throw error;
      }
      if (both) {
        // If this fails, the next step finds the change done and only removes the note.
        await fs.rm(this.at(PENDING), { force: true }).catch(() => undefined);
      }
    }
    this.adopt(nextActivity, nextExtras);
  }

  /** With no stamp the next read looks at the file itself, which is slower and never wrong. */
  private stampAfterWrite(name: string): Promise<string> {
    return stampOf(this.at(name)).catch(() => UNKNOWN);
  }

  private async copyBeforeUpgrade(): Promise<void> {
    try {
      await fs.copyFile(this.at(ACTIVITY), this.at(UPGRADE_COPY), fs.constants.COPYFILE_EXCL);
    } catch (error) {
      // There is one already, and the first copy is the one from before 2.0.
      if (!isCode(error, "EEXIST")) {
        throw error;
      }
    }
  }

  private adopt(activity: Loaded<Database>, extras: Loaded<Extras>): void {
    const moved = activity.text !== this.activity.text || extras.text !== this.extras.text;
    this.activity = activity;
    this.extras = extras;
    this.tracked = undefined;
    if (moved) {
      for (const listener of [...this.listeners]) {
        listener();
      }
    }
  }

  /**
   * The last write of this window. There is no next one to carry what it could
   * not land, so it tries a few times. VS Code allows about five seconds.
   */
  async close(): Promise<void> {
    this.listeners.clear();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await this.flush();
      if (Object.keys(this.delta).length === 0) {
        break;
      }
    }
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
