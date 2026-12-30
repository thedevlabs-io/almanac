"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// dist/fixtures/1.5.1/store.ts
var store_exports = {};
__export(store_exports, {
  Store: () => Store,
  migrate: () => migrate,
  streaks: () => streaks,
  totalsFor: () => totalsFor
});
module.exports = __toCommonJS(store_exports);

// dist/fixtures/1.5.1/src/storage/store.ts
var fs = __toESM(require("fs/promises"));
var path = __toESM(require("path"));

// dist/fixtures/1.5.1/src/core/day.ts
var MS_PER_DAY = 24 * 60 * 60 * 1e3;
function pad(value) {
  return value < 10 ? `0${value}` : String(value);
}
function keyOf(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function dateOf(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}
function shift(key, count) {
  const date = dateOf(key);
  date.setDate(date.getDate() + count);
  return keyOf(date);
}
function daysBetween(from, to) {
  return Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / MS_PER_DAY);
}
function range(from, to) {
  const days = [];
  const total = daysBetween(from, to);
  for (let i = 0; i <= total; i += 1) {
    days.push(shift(from, i));
  }
  return days;
}

// dist/fixtures/1.5.1/src/core/composition.ts
var KEYSTROKE_MAX = 4;
function classify(change) {
  if (change.multiline) {
    return "block";
  }
  return change.inserted <= KEYSTROKE_MAX && change.removed <= KEYSTROKE_MAX ? "typed" : "block";
}
function emptyComposition() {
  return { typedChars: 0, blockChars: 0, blockCount: 0 };
}
function foldChange(composition, change) {
  if (change.inserted <= 0) {
    return composition;
  }
  if (classify(change) === "typed") {
    return { ...composition, typedChars: composition.typedChars + change.inserted };
  }
  return {
    ...composition,
    blockChars: composition.blockChars + change.inserted,
    blockCount: composition.blockCount + 1
  };
}
function mergeComposition(a, b) {
  return {
    typedChars: a.typedChars + b.typedChars,
    blockChars: a.blockChars + b.blockChars,
    blockCount: a.blockCount + b.blockCount
  };
}

// dist/fixtures/1.5.1/src/core/project.ts
var REPO_ROOT = ".";
function emptyProjectRecord() {
  return { seconds: 0, folders: {} };
}
function addProjectTime(projects, ref, seconds) {
  const existing = projects[ref.repo] ?? emptyProjectRecord();
  return {
    ...projects,
    [ref.repo]: {
      seconds: existing.seconds + seconds,
      folders: {
        ...existing.folders,
        [ref.folder]: (existing.folders[ref.folder] ?? 0) + seconds
      }
    }
  };
}
function mergeProjectRecord(a, b) {
  const folders = { ...a.folders };
  for (const [folder, seconds] of Object.entries(b.folders)) {
    folders[folder] = (folders[folder] ?? 0) + seconds;
  }
  return { seconds: a.seconds + b.seconds, folders };
}

// dist/fixtures/1.5.1/src/core/types.ts
var SCHEMA_VERSION = 2;
function emptyDay(date) {
  return {
    date,
    activeSeconds: 0,
    languages: {},
    projects: {},
    hours: new Array(24).fill(0),
    signals: {},
    edits: 0,
    saves: 0,
    files: 0,
    sessions: 0,
    composition: emptyComposition()
  };
}
function emptyDatabase() {
  return { version: SCHEMA_VERSION, days: {} };
}

// dist/fixtures/1.5.1/src/core/migrate.ts
function migrateProjects(value) {
  const projects = {};
  if (!isRecord(value)) {
    return projects;
  }
  for (const [name, entry] of Object.entries(value)) {
    if (typeof entry === "number") {
      const seconds = finite(entry);
      projects[name] = { seconds, folders: { [REPO_ROOT]: seconds } };
      continue;
    }
    if (isRecord(entry)) {
      const folders = {};
      const rawFolders = isRecord(entry.folders) ? entry.folders : {};
      let sum = 0;
      for (const [folder, seconds] of Object.entries(rawFolders)) {
        const value2 = finite(seconds);
        folders[folder] = value2;
        sum += value2;
      }
      if (sum === 0 && finite(entry.seconds) > 0) {
        sum = finite(entry.seconds);
        folders[REPO_ROOT] = sum;
      }
      projects[name] = { seconds: sum, folders };
    }
  }
  return projects;
}
function migrateDay(date, value) {
  const base = emptyDay(date);
  if (!isRecord(value)) {
    return base;
  }
  return {
    ...base,
    activeSeconds: finite(value.activeSeconds),
    languages: numberMap(value.languages),
    projects: migrateProjects(value.projects),
    hours: hourBuckets(value.hours),
    signals: numberMap(value.signals),
    edits: finite(value.edits),
    saves: finite(value.saves),
    files: finite(value.files),
    sessions: finite(value.sessions),
    ...typeof value.commits === "number" ? { commits: finite(value.commits) } : {},
    composition: migrateComposition(value.composition)
  };
}
function migrateComposition(value) {
  if (!isRecord(value)) {
    return emptyComposition();
  }
  return {
    typedChars: finite(value.typedChars),
    blockChars: finite(value.blockChars),
    blockCount: finite(value.blockCount)
  };
}
var UnreadableDatabase = class extends Error {
  constructor(reason) {
    super(`activity.json is not usable: ${reason}`);
    this.name = "UnreadableDatabase";
  }
};
function migrate(value) {
  if (value === null || value === void 0) {
    return emptyDatabase();
  }
  if (!isRecord(value)) {
    throw new UnreadableDatabase(`expected an object, found ${Array.isArray(value) ? "an array" : typeof value}`);
  }
  if (typeof value.version === "number" && value.version > SCHEMA_VERSION) {
    throw new UnreadableDatabase(
      `written by schema version ${value.version}, and this build understands ${SCHEMA_VERSION}`
    );
  }
  if (value.days === void 0) {
    return emptyDatabase();
  }
  if (!isRecord(value.days)) {
    throw new UnreadableDatabase("its `days` field is not a map of days");
  }
  const days = {};
  for (const [date, record] of Object.entries(value.days)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      days[date] = migrateDay(date, record);
    }
  }
  return { version: SCHEMA_VERSION, days };
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function finite(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}
function numberMap(value) {
  const result = {};
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      result[key] = finite(entry);
    }
  }
  return result;
}
function hourBuckets(value) {
  const hours = new Array(24).fill(0);
  if (Array.isArray(value)) {
    for (let i = 0; i < 24; i += 1) {
      hours[i] = finite(value[i]);
    }
  }
  return hours;
}

// dist/fixtures/1.5.1/src/core/record.ts
function applyTick(record, tick) {
  if (tick.seconds <= 0) {
    return record;
  }
  const next = {
    ...record,
    activeSeconds: record.activeSeconds + tick.seconds,
    languages: { ...record.languages },
    hours: [...record.hours],
    signals: { ...record.signals }
  };
  if (tick.language) {
    next.languages[tick.language] = (next.languages[tick.language] ?? 0) + tick.seconds;
  }
  if (tick.project) {
    next.projects = addProjectTime(record.projects, tick.project, tick.seconds);
  }
  if (tick.kind) {
    next.signals[tick.kind] = (next.signals[tick.kind] ?? 0) + tick.seconds;
  }
  const hour = Math.min(Math.max(Math.trunc(tick.hour), 0), 23);
  next.hours[hour] = (next.hours[hour] ?? 0) + tick.seconds;
  return next;
}
function addProjectSeconds(record, project, seconds) {
  if (seconds <= 0) {
    return record;
  }
  return { ...record, projects: addProjectTime(record.projects, project, seconds) };
}
function bump(record, counter, by = 1) {
  return { ...record, [counter]: record[counter] + by };
}
function addChange(record, change) {
  return { ...record, composition: foldChange(record.composition ?? emptyComposition(), change) };
}
function setCommits(record, commits) {
  return { ...record, commits };
}
function mergeDay(a, b) {
  const languages = { ...a.languages };
  for (const [language, seconds] of Object.entries(b.languages)) {
    languages[language] = (languages[language] ?? 0) + seconds;
  }
  const signals = { ...a.signals };
  for (const [kind, seconds] of Object.entries(b.signals)) {
    signals[kind] = (signals[kind] ?? 0) + seconds;
  }
  const projects = { ...a.projects };
  for (const [repo, record] of Object.entries(b.projects)) {
    const existing = projects[repo];
    projects[repo] = existing ? mergeProjectRecord(existing, record) : record;
  }
  const hours = a.hours.map((seconds, hour) => seconds + (b.hours[hour] ?? 0));
  const commits = a.commits === void 0 ? b.commits : b.commits === void 0 ? a.commits : Math.max(a.commits, b.commits);
  return {
    date: a.date,
    activeSeconds: a.activeSeconds + b.activeSeconds,
    languages,
    projects,
    hours,
    signals,
    edits: a.edits + b.edits,
    saves: a.saves + b.saves,
    files: a.files + b.files,
    sessions: a.sessions + b.sessions,
    ...commits === void 0 ? {} : { commits },
    composition: mergeComposition(a.composition, b.composition)
  };
}
function mergeDays(days, delta) {
  const merged = { ...days };
  for (const [date, record] of Object.entries(delta)) {
    const existing = merged[date];
    merged[date] = existing ? mergeDay(existing, record) : record;
  }
  return merged;
}
function dayIn(days, date) {
  return days[date] ?? emptyDay(date);
}
function prune(days, oldestToKeep) {
  const kept = {};
  for (const [date, record] of Object.entries(days)) {
    if (date >= oldestToKeep) {
      kept[date] = record;
    }
  }
  return kept;
}

// dist/fixtures/1.5.1/src/storage/store.ts
var FILE_NAME = "activity.json";
var WRITE_DELAY_MS = 2e3;
var DEFAULT_RETENTION_DAYS = 730;
var LOCK_STALE_MS = 10 * 1e3;
var LOCK_ATTEMPTS = 8;
var LOCK_RETRY_MS = 25;
var Store = class {
  constructor(directory, retentionDays) {
    this.directory = directory;
    this.retentionDays = retentionDays;
  }
  base = emptyDatabase();
  baseStamp = "";
  baseText = "";
  /** What the last `read` saw, kept so a sync that writes nothing can still adopt it. */
  diskText = "";
  diskStamp = "";
  /** This window's contribution since the last successful write. */
  delta = {};
  /** The contribution a write in progress has taken, still shown until it lands. */
  inFlight = {};
  view;
  loaded = false;
  timer;
  /** Serialises syncs, so two can never interleave on the same file. */
  syncing = Promise.resolve();
  movedUnderneath = false;
  listeners = /* @__PURE__ */ new Set();
  get file() {
    return path.join(this.directory, FILE_NAME);
  }
  get lockFile() {
    return `${this.file}.lock`;
  }
  /**
   * Fires when a sync found the file changed by another window. The dashboard
   * and the status bar re-render on it, so a second window's minutes appear
   * without waiting for this one to write.
   */
  onDidChange(listener) {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }
  async load() {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    await this.sync();
  }
  /**
   * VS Code does not coerce a settings value that violates the contributed
   * schema, so `retentionDays` can arrive as a string or NaN. Left unguarded
   * that produces an invalid date, a `"NaN-NaN-NaN"` key, and a prune that
   * deletes every day the user has.
   */
  get retention() {
    const configured = this.retentionDays();
    return Number.isFinite(configured) && configured >= 1 ? Math.floor(configured) : DEFAULT_RETENTION_DAYS;
  }
  pruned(days) {
    return prune(days, shift(keyOf(/* @__PURE__ */ new Date()), -this.retention));
  }
  /**
   * Whether the file has ever moved under this window since it read or wrote
   * it. In practice that is another VS Code window writing; a sync client or a
   * hand edit would read the same way, and is close enough to warrant the same
   * question.
   */
  get otherWindowSeen() {
    return this.movedUnderneath;
  }
  get days() {
    return this.snapshot.days;
  }
  get snapshot() {
    if (!this.view) {
      this.view = {
        ...this.base,
        days: mergeDays(mergeDays(this.base.days, this.inFlight), this.delta)
      };
    }
    return this.view;
  }
  day(date) {
    return dayIn(this.days, date);
  }
  get dirty() {
    return Object.keys(this.delta).length > 0;
  }
  update(date, change) {
    this.delta = { ...this.delta, [date]: change(dayIn(this.delta, date)) };
    this.view = void 0;
    this.schedule();
  }
  addTick(date, tick) {
    this.update(date, (record) => applyTick(record, tick));
  }
  addProjectTime(date, project, seconds) {
    this.update(date, (record) => addProjectSeconds(record, project, seconds));
  }
  count(date, counter, by = 1) {
    this.update(date, (record) => bump(record, counter, by));
  }
  addChange(date, change) {
    this.update(date, (record) => addChange(record, change));
  }
  /**
   * Commits merge by max across windows, so a reading no larger than what is
   * already shown would change nothing and is not written. That also means a
   * count never goes down: a rebase that squashes today's commits keeps the
   * higher figure until the day is pruned.
   */
  setCommits(date, commits) {
    if ((this.day(date).commits ?? -1) >= commits) {
      return;
    }
    this.update(date, (record) => setCommits(record, commits));
  }
  /**
   * Deletes everything, including what other windows have written. A window
   * that still holds an unwritten delta will add those few seconds back on its
   * next write, which is honest: they happened.
   */
  async clear() {
    this.delta = {};
    this.inFlight = {};
    this.view = void 0;
    await this.run(async () => {
      const done = await this.withLock(async () => {
        const empty = emptyDatabase();
        const written = await this.persist(empty);
        this.adopt(empty, written.text, written.stamp);
      });
      if (!done) {
        throw new Error("Almanac could not delete activity.json: another window is writing it. Try again.");
      }
    });
  }
  schedule() {
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = void 0;
      void this.flush();
    }, WRITE_DELAY_MS);
  }
  /** Writes now if anything changed. Safe to call concurrently. */
  async flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = void 0;
    }
    return this.sync();
  }
  /**
   * Brings this window up to date with the file, writing its delta if it has
   * one. Cheap when nothing moved: a stat, and no read when the stamp matches.
   */
  async sync() {
    return this.run(() => this.reconcile());
  }
  run(step) {
    this.syncing = this.syncing.then(step, step);
    return this.syncing;
  }
  async reconcile() {
    const taken = this.delta;
    this.delta = {};
    this.inFlight = taken;
    const writing = Object.keys(taken).length > 0;
    try {
      const done = await this.withLock(async () => {
        const disk = await this.read();
        const merged = this.pruned(writing ? mergeDays(disk.days, taken) : disk.days);
        const next = { ...disk, days: merged };
        if (writing || Object.keys(merged).length !== Object.keys(disk.days).length) {
          const written = await this.persist(next);
          this.adopt(next, written.text, written.stamp);
        } else {
          this.adopt(next, this.diskText, this.diskStamp);
        }
      });
      if (!done) {
        this.restore();
      }
    } catch (error) {
      this.restore();
      console.error("[Almanac] could not save activity data:", error);
    }
  }
  /**
   * Puts a delta that failed to land back in front of anything added since.
   * Only what is still in flight: a delta the rename already carried to disk
   * has been moved into `base`, and replaying it would count it twice.
   */
  restore() {
    this.delta = mergeDays(this.inFlight, this.delta);
    this.inFlight = {};
    this.view = void 0;
    if (this.dirty) {
      this.schedule();
    }
  }
  /**
   * The file as it is now. Skips the parse when the stamp says nothing has
   * moved since this window last read or wrote it, which is the common case
   * with a single window open.
   */
  async read() {
    let stamp = "";
    try {
      const stat2 = await fs.stat(this.file);
      stamp = `${stat2.ino}:${stat2.mtimeMs}:${stat2.size}`;
    } catch (error) {
      if (error?.code !== "ENOENT") {
        throw error;
      }
      this.diskText = "";
      this.diskStamp = "";
      return emptyDatabase();
    }
    if (stamp === this.baseStamp) {
      this.diskText = this.baseText;
      this.diskStamp = stamp;
      return this.base;
    }
    if (this.baseStamp !== "") {
      this.movedUnderneath = true;
    }
    const text = await fs.readFile(this.file, "utf8");
    this.diskText = text;
    this.diskStamp = stamp;
    try {
      return migrate(JSON.parse(text));
    } catch (error) {
      await this.quarantine(error);
      this.diskText = "";
      this.diskStamp = "";
      return emptyDatabase();
    }
  }
  /**
   * Moves an unreadable file aside rather than overwriting it. Stamped, so a
   * second failure cannot discard the first casualty, which would be the one
   * holding the most history.
   */
  async quarantine(reason) {
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
    const kept = `${this.file}.${stamp}.corrupt`;
    try {
      await fs.rename(this.file, kept);
      console.error(`[Almanac] activity.json could not be read (${String(reason)}); kept as ${kept}`);
    } catch (error) {
      console.error("[Almanac] activity.json could not be read or renamed:", error);
    }
  }
  /**
   * Written to a temporary file and renamed, because rename is atomic. Writing
   * in place means a crash mid-write leaves a truncated file, which is the one
   * way this extension could lose a year of history.
   */
  async persist(database) {
    const text = JSON.stringify(database);
    const temporary = `${this.file}.${process.pid}.tmp`;
    await fs.mkdir(this.directory, { recursive: true });
    await fs.writeFile(temporary, text, "utf8");
    await fs.rename(temporary, this.file);
    this.inFlight = {};
    const stamp = await fs.stat(this.file).then((stat2) => `${stat2.ino}:${stat2.mtimeMs}:${stat2.size}`).catch(() => "");
    return { text, stamp };
  }
  adopt(database, text, stamp) {
    const changed = text !== this.baseText;
    this.base = database;
    this.baseText = text;
    this.baseStamp = stamp;
    this.view = void 0;
    if (changed) {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }
  /**
   * Runs `step` while holding the lock file, and returns false when the lock
   * could not be taken in time. The wait is bounded and short: a delta that
   * misses this write simply rides the next one, two seconds later.
   */
  async withLock(step) {
    await fs.mkdir(this.directory, { recursive: true });
    for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
      const handle = await fs.open(this.lockFile, "wx").catch((error) => {
        if (error.code !== "EEXIST") {
          throw error;
        }
        return void 0;
      });
      if (handle) {
        try {
          await handle.close();
          await step();
        } finally {
          await fs.rm(this.lockFile, { force: true });
        }
        return true;
      }
      await this.clearStaleLock();
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
    console.error("[Almanac] activity.json is locked by another window; will retry");
    return false;
  }
  /**
   * Stolen by rename rather than removed, so two windows finding the same
   * stale lock cannot both "clear" it: only one rename succeeds, and the
   * other's removal can no longer hit a lock the winner has since created.
   */
  async clearStaleLock() {
    const stolen = `${this.lockFile}.${process.pid}.stale`;
    try {
      const stat2 = await fs.stat(this.lockFile);
      if (Date.now() - stat2.mtimeMs > LOCK_STALE_MS) {
        await fs.rename(this.lockFile, stolen);
        await fs.rm(stolen, { force: true });
      }
    } catch {
    }
  }
  dispose() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = void 0;
    }
    this.listeners.clear();
  }
};

// dist/fixtures/1.5.1/src/core/aggregate.ts
function emptyTotals() {
  return {
    seconds: 0,
    languages: {},
    projects: {},
    signals: {},
    hours: new Array(24).fill(0),
    edits: 0,
    saves: 0,
    files: 0,
    sessions: 0,
    commits: 0,
    composition: emptyComposition(),
    activeDays: 0
  };
}
function totalsFor(days, from, to) {
  const totals = emptyTotals();
  for (const date of range(from, to)) {
    const day = days[date];
    if (!day) {
      continue;
    }
    totals.seconds += day.activeSeconds;
    totals.edits += day.edits;
    totals.saves += day.saves;
    totals.files += day.files;
    totals.sessions += day.sessions;
    totals.commits += day.commits ?? 0;
    totals.composition = mergeComposition(totals.composition, day.composition ?? emptyComposition());
    if (day.activeSeconds > 0) {
      totals.activeDays += 1;
    }
    for (const [language, seconds] of Object.entries(day.languages)) {
      totals.languages[language] = (totals.languages[language] ?? 0) + seconds;
    }
    for (const [kind, seconds] of Object.entries(day.signals ?? {})) {
      totals.signals[kind] = (totals.signals[kind] ?? 0) + seconds;
    }
    for (const [repo, record] of Object.entries(day.projects ?? {})) {
      const existing = totals.projects[repo];
      totals.projects[repo] = existing ? mergeProjectRecord(existing, record) : record;
    }
    for (let hour = 0; hour < 24; hour += 1) {
      totals.hours[hour] = (totals.hours[hour] ?? 0) + (day.hours[hour] ?? 0);
    }
  }
  return totals;
}

// dist/fixtures/1.5.1/src/core/streaks.ts
var DEFAULT_MIN_MINUTES = 5;
function qualifies(record, minMinutes) {
  return (record?.activeSeconds ?? 0) >= minMinutes * 60;
}
function qualifyingDays(days, minMinutes = DEFAULT_MIN_MINUTES) {
  return Object.keys(days).filter((date) => qualifies(days[date], minMinutes)).sort();
}
function streaks(days, today, minMinutes = DEFAULT_MIN_MINUTES) {
  const qualifying = qualifyingDays(days, minMinutes);
  if (qualifying.length === 0) {
    return { current: 0, longest: 0 };
  }
  let longest = 1;
  let run = 1;
  for (let i = 1; i < qualifying.length; i += 1) {
    const previous = qualifying[i - 1];
    const day = qualifying[i];
    run = daysBetween(previous, day) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const last = qualifying[qualifying.length - 1];
  const gap = daysBetween(last, today);
  const current = gap === 0 || gap === 1 ? trailingRun(qualifying) : 0;
  return { current, longest, lastQualifying: last };
}
function trailingRun(qualifying) {
  let run = 1;
  for (let i = qualifying.length - 1; i > 0; i -= 1) {
    if (daysBetween(qualifying[i - 1], qualifying[i]) !== 1) {
      break;
    }
    run += 1;
  }
  return run;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Store,
  migrate,
  streaks,
  totalsFor
});
