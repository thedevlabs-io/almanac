import { strict as assert } from "node:assert";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import * as path from "node:path";
import { test } from "node:test";
import { keyOf, shift } from "../src/core/day";
import type { Correction, Extras } from "../src/core/extras";
import type { Database } from "../src/core/read";
import type { Tick } from "../src/core/record";
import { readExport } from "../src/core/transfer";
import { Store } from "../src/storage/store";
import { fixture, readJson, tempDir } from "./helpers";

const TODAY = keyOf(new Date());
const DATE = shift(TODAY, -1);
const at = (seconds: number, more: Partial<Tick> = {}): Tick => ({ seconds, hour: 9, ...more });
const correction: Correction = { id: "correction-1", date: DATE, seconds: 600, repo: "acme", note: "Call" };

async function opened(directory: string, retention = 3650): Promise<Store> {
  const store = new Store(directory, () => retention);
  await store.load();
  return store;
}
const activity = (directory: string): Promise<Database> => readJson(directory, "activity.json");
const extras = (directory: string): Promise<Extras> => readJson(directory, "almanac-2.json");
const names = async (directory: string): Promise<string[]> => (await fs.readdir(directory)).sort();

/** 1.5.1's own store, as it shipped. */
interface OldStore {
  load(): Promise<void>;
  flush(): Promise<void>;
  sync(): Promise<void>;
  dispose(): void;
  addTick(date: string, tick: Tick): void;
  day(date: string): { activeSeconds: number };
}
const { Store: OldStore } = createRequire(path.resolve("package.json"))(fixture("store-1.5.1.cjs")) as {
  Store: new (directory: string, retention: () => number) => OldStore;
};

test("a first run writes nothing just for looking", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  assert.deepEqual(store.days, {});
  await store.sync();
  assert.deepEqual(await names(directory), []);
});

test("a tick is written, in the format of 1.x", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60, { kind: "terminal", project: { repo: "acme", folder: "apps/web" } }));
  await store.flush();
  const { version, days } = await activity(directory);
  assert.equal(version, 2);
  assert.equal(days[DATE]?.activeSeconds, 60);
  assert.deepEqual(days[DATE]?.projects, { acme: { seconds: 60, folders: { "apps/web": 60 } } });
  assert.deepEqual(await names(directory), ["activity.json", "almanac-2.json"], "and no temporary file or lock stays");
});

/* Coming from 1.x */

test("the first write keeps a copy of the 1.x file, and later ones do not touch it", async () => {
  const directory = await tempDir();
  const original = await fs.readFile(fixture("activity-1.5.1.json"), "utf8");
  await fs.writeFile(path.join(directory, "activity.json"), original);
  const store = await opened(directory);
  assert.deepEqual(await names(directory), ["activity.json"], "looking is not writing");
  const before = store.day("2026-08-03").activeSeconds;

  store.addTick("2026-08-03", at(60));
  await store.flush();
  const copy = path.join(directory, "activity.before-2.0.json");
  assert.equal(await fs.readFile(copy, "utf8"), original, "byte for byte");
  store.addTick("2026-08-03", at(60));
  await store.flush();
  assert.equal(await fs.readFile(copy, "utf8"), original);
  assert.equal((await activity(directory)).days["2026-08-03"]?.activeSeconds, before + 120);
});

test("a correction made before any tick also makes the copy first", async () => {
  const directory = await tempDir();
  await fs.copyFile(fixture("activity-0.3.0.json"), path.join(directory, "activity.json"));
  const store = await opened(directory);
  await store.addCorrection(correction);
  assert.equal(await fs.readFile(path.join(directory, "activity.before-2.0.json"), "utf8"), await fs.readFile(fixture("activity-0.3.0.json"), "utf8"));
});

test("without its copy, the upgrade does not write", async () => {
  const directory = await tempDir();
  const original = await fs.readFile(fixture("activity-1.5.1.json"), "utf8");
  await fs.writeFile(path.join(directory, "activity.json"), original);
  const store = await opened(directory);
  const copyFile = fs.copyFile;
  const real = createRequire(path.resolve("package.json"))("node:fs/promises") as { copyFile: typeof copyFile };
  real.copyFile = () => Promise.reject(new Error("disk full"));
  try {
    store.addTick("2026-08-03", at(60));
    await store.flush();
    await assert.rejects(store.addCorrection(correction), /disk full/);
  } finally {
    real.copyFile = copyFile;
  }
  assert.equal(await fs.readFile(path.join(directory, "activity.json"), "utf8"), original);
  assert.deepEqual(await names(directory), ["activity.json"]);
  await store.flush();
  assert.ok((await names(directory)).includes("activity.before-2.0.json"), "and it works once the disk does");
});

test("a 1.x window beside a 2.0 window loses nothing on either side", async () => {
  const directory = await tempDir();
  await fs.copyFile(fixture("activity-1.5.1.json"), path.join(directory, "activity.json"));
  const old = new OldStore(directory, () => 3650);
  await old.load();
  const store = await opened(directory);
  const before = store.day("2026-08-03").activeSeconds;

  await store.addCorrection({ ...correction, date: "2026-08-03" });
  for (let round = 0; round < 3; round += 1) {
    old.addTick("2026-08-03", at(15, { kind: "terminal", language: "go", project: { repo: "acme", folder: "." } }));
    store.addTick("2026-08-03", at(30, { kind: "editor" }));
    store.addTick(DATE, at(15));
    await Promise.all([old.flush(), store.flush()]);
  }
  await old.flush();
  await store.flush();
  await old.sync();
  assert.equal(store.day("2026-08-03").activeSeconds, before + 135);
  assert.equal(old.day("2026-08-03").activeSeconds, before + 135, "1.x shows what 2.0 tracked");
  assert.equal(old.day(DATE).activeSeconds, 45);
  assert.equal(store.corrections.length, 1, "and what it does not know about survives it");
  assert.ok(!(await names(directory)).some((name) => name.endsWith(".corrupt")), "neither set the other's file aside");
  old.dispose();
  await store.close();
});

/* Several windows */

test("two windows on one file keep each other's minutes", async () => {
  const directory = await tempDir();
  const [a, b] = [await opened(directory), await opened(directory)];
  a.addTick(DATE, at(60, { language: "typescript" }));
  a.count(DATE, "sessions");
  await a.flush();
  b.addTick(DATE, at(30, { language: "go" }));
  b.addTick(TODAY, at(15));
  await b.flush();
  a.addTick(DATE, at(15, { hour: 10 }));
  await a.flush();
  const day = (await activity(directory)).days[DATE];
  assert.equal(day?.activeSeconds, 105);
  assert.deepEqual(day?.languages, { typescript: 60, go: 30 });
  assert.deepEqual([day?.sessions, day?.hours[9], day?.hours[10]], [1, 90, 15]);
  await b.sync();
  assert.equal(b.day(DATE).activeSeconds, 105);
});

test("many windows writing at once lose nothing", async () => {
  const directory = await tempDir();
  const stores = await Promise.all(Array.from({ length: 6 }, () => opened(directory)));
  for (let round = 0; round < 4; round += 1) {
    await Promise.all(
      stores.map((store) => {
        store.addTick(DATE, at(15));
        return store.flush();
      })
    );
  }
  await Promise.all(stores.map((store) => store.close()));
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 6 * 4 * 15);
});

test("two windows opened for the first time agree on one id", async () => {
  const directory = await tempDir();
  const [a, b] = [await opened(directory), await opened(directory)];
  await a.addCorrection(correction);
  const { id } = await extras(directory);
  await b.addCorrection({ ...correction, id: "correction-2" });
  const after = await extras(directory);
  assert.equal(after.id, id);
  assert.equal(after.corrections.length, 2);
});

test("a window that only reads is told when another wrote, and once per change", async () => {
  const directory = await tempDir();
  const [writer, reader] = [await opened(directory), await opened(directory)];
  let changes = 0;
  reader.onDidChange(() => (changes += 1));
  await reader.sync();
  assert.equal(changes, 0);
  writer.addTick(DATE, at(60));
  await writer.flush();
  await reader.sync();
  await reader.sync();
  assert.equal(changes, 1);
  assert.equal(reader.day(DATE).activeSeconds, 60);
});

test("a window notices another one's writes, and never takes its own for them", async () => {
  const directory = await tempDir();
  const first = await opened(directory);
  first.addTick(DATE, at(60));
  await first.flush();
  first.addTick(DATE, at(60));
  await first.flush();
  await first.addCorrection(correction);
  await first.sync();
  assert.equal(first.otherWindowSeen, false);
  const second = await opened(directory);
  assert.equal(second.otherWindowSeen, false, "the first read is not another window");
  second.addTick(DATE, at(30));
  await second.flush();
  assert.equal(second.otherWindowSeen, false);
  await first.sync();
  assert.equal(first.otherWindowSeen, true);
  assert.equal(first.day(DATE).activeSeconds, 150);

  const alone = await opened(await tempDir());
  alone.addTick(DATE, at(60));
  await alone.flush();
  await alone.clear();
  await alone.sync();
  assert.equal(alone.otherWindowSeen, false, "clearing is this window's own write");
});

test("commits are read whole by every window, so the larger reading wins and is not written twice", async () => {
  const directory = await tempDir();
  const [a, b] = [await opened(directory), await opened(directory)];
  a.setCommits(DATE, 3);
  await a.flush();
  b.setCommits(DATE, 5);
  await b.flush();
  await a.sync();
  const before = await fs.stat(path.join(directory, "activity.json"));
  a.setCommits(DATE, 2);
  a.setCommits(DATE, 5);
  await a.flush();
  const after = await fs.stat(path.join(directory, "activity.json"));
  assert.equal(after.mtimeMs, before.mtimeMs, "the file was rewritten for nothing");
  assert.equal((await activity(directory)).days[DATE]?.commits, 5);
});

test("a listener that reads in the middle of a write sees each second once", async () => {
  const store = await opened(await tempDir());
  const seen: number[] = [];
  store.onDidChange(() => seen.push(store.day(DATE).activeSeconds));
  store.addTick(DATE, at(60));
  await store.flush();
  assert.deepEqual(seen, [60]);
});

test("time that arrives during a write is not lost with it", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  const writing = store.flush();
  await Promise.resolve();
  store.addTick(DATE, at(15));
  assert.equal(store.day(DATE).activeSeconds, 75);
  await writing;
  await store.flush();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 75);
});

/* The lock */

test("a lock left by a window that died is cleared", async () => {
  const directory = await tempDir();
  const lock = path.join(directory, "activity.json.lock");
  await fs.writeFile(lock, "");
  const old = new Date(Date.now() - 60 * 1000);
  await fs.utimes(lock, old, old);
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.flush();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 60);
  await assert.rejects(fs.stat(lock));
});

test("a lock that another window holds puts a write off without losing it", async () => {
  const directory = await tempDir();
  const lock = path.join(directory, "activity.json.lock");
  const store = await opened(directory);
  await fs.writeFile(lock, "");
  store.addTick(DATE, at(60));
  await store.flush();
  await assert.rejects(fs.stat(path.join(directory, "activity.json")), "nothing was written past the lock");
  assert.equal(await fs.readFile(lock, "utf8"), "", "and the lock is still the other window's");
  assert.equal(store.day(DATE).activeSeconds, 60);
  await fs.rm(lock);
  await store.flush();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 60);
});

test("the last write of a window waits for the lock", async () => {
  const directory = await tempDir();
  const lock = path.join(directory, "activity.json.lock");
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await fs.writeFile(lock, "");
  setTimeout(() => void fs.rm(lock), 500);
  await store.close();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 60);
});

test("deleting while another window holds the lock fails out loud", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.flush();
  const lock = path.join(directory, "activity.json.lock");
  await fs.writeFile(lock, "");
  await assert.rejects(store.clear(), /Another VS Code window/);
  assert.equal(Object.keys((await activity(directory)).days).length, 1);
});

/* Trouble with files */

for (const [name, text] of [["activity.json", "{ this is not json"], ["activity.json", '{"days":"gone"}'], ["activity.json", '{"version":3,"days":{}}'], ["almanac-2.json", "[]"]] as const) {
  test(`${name} holding ${text} is set aside, not written over`, async () => {
    const directory = await tempDir();
    await fs.writeFile(path.join(directory, name), text);
    const store = await opened(directory);
    store.addTick(DATE, at(60));
    await store.flush();
    const kept = (await names(directory)).filter((each) => each.endsWith(".corrupt"));
    assert.equal(kept.length, 1);
    assert.equal(await fs.readFile(path.join(directory, kept[0] ?? ""), "utf8"), text);
    assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 60);
  });
}

test("a second damaged file does not replace the first", async () => {
  const directory = await tempDir();
  for (const text of ["broken 0", "broken 1"]) {
    await fs.writeFile(path.join(directory, "activity.json"), text);
    await opened(directory);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal((await names(directory)).filter((name) => name.endsWith(".corrupt")).length, 2);
});

test("a write that failed is tried again with everything in it", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  // A folder where the file should go makes the write fail.
  await fs.mkdir(path.join(directory, "activity.json"));
  await store.flush();
  assert.equal(store.day(DATE).activeSeconds, 60);
  await fs.rmdir(path.join(directory, "activity.json"));
  store.addTick(DATE, at(60));
  await store.flush();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 120);
});

/* Keeping and deleting */

test("old days go and the rest stays, in both files", async () => {
  const directory = await tempDir();
  const [old, recent] = [shift(TODAY, -400), shift(TODAY, -5)];
  await fs.writeFile(
    path.join(directory, "activity.json"),
    JSON.stringify({ version: 2, days: { [old]: { activeSeconds: 100 }, [recent]: { activeSeconds: 200 } } })
  );
  const wide = await opened(directory);
  await wide.addCorrection({ ...correction, date: old });
  await wide.addCorrection({ ...correction, id: "correction-2", date: recent });
  const store = await opened(directory, 30);
  assert.deepEqual(Object.keys(store.days), [recent]);
  assert.deepEqual((await extras(directory)).corrections.map(({ date }) => date), [recent]);
  assert.deepEqual(Object.keys((await activity(directory)).days), [recent]);
});

test("deleting everything also deletes every copy Almanac made", async () => {
  const directory = await tempDir();
  await fs.copyFile(fixture("activity-1.5.1.json"), path.join(directory, "activity.json"));
  await fs.writeFile(path.join(directory, "activity.json.2026-08-20T09-30-00.corrupt"), "old");
  for (const left of ["activity.json.tmp", "activity.json.1.ab.tmp", "almanac-2.json.1.ab.tmp", "before-import-x.json.1.ab.tmp", "activity.json.lock.ab.stale"]) {
    await fs.writeFile(path.join(directory, left), "left by a crash");
  }
  await fs.writeFile(path.join(directory, "somebody-elses.json"), "{}");
  const store = await opened(directory);
  await store.addCorrection(correction);
  await store.import(readExport(await store.export(), TODAY), "merge");
  store.addTick(DATE, at(60));
  const { id } = await extras(directory);
  await store.clear();
  assert.deepEqual(await names(directory), ["activity.json", "almanac-2.json", "somebody-elses.json"]);
  assert.deepEqual((await activity(directory)).days, {});
  const after = await extras(directory);
  assert.deepEqual([after.corrections, after.sources, after.deleted], [[], {}, []]);
  assert.notEqual(after.id, id);
  assert.deepEqual(store.days, {});
});

/* Corrections and imports */

test("a correction never touches the tracked figures, and a deleted one is remembered", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.flush();
  const before = await fs.readFile(path.join(directory, "activity.json"), "utf8");
  await store.addCorrection(correction);
  assert.deepEqual(store.corrections, [correction]);
  assert.equal(store.day(DATE).activeSeconds, 60);
  await store.removeCorrection(correction.id);
  assert.deepEqual(store.corrections, []);
  assert.deepEqual((await extras(directory)).deleted, [correction.id]);
  assert.equal(await fs.readFile(path.join(directory, "activity.json"), "utf8"), before);
});

test("an import makes a backup first, and importing that backup undoes it", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.addCorrection(correction);
  const other = await opened(await tempDir());
  other.addTick(TODAY, at(300));
  const backup = await store.import(readExport(await other.export(), TODAY), "replace");
  assert.equal(store.day(DATE).activeSeconds, 0);
  assert.equal(store.day(TODAY).activeSeconds, 300);
  await store.import(readExport(await fs.readFile(backup, "utf8"), TODAY), "replace");
  assert.equal(store.day(DATE).activeSeconds, 60);
  assert.equal(store.day(TODAY).activeSeconds, 0);
  assert.deepEqual(store.corrections, [correction]);
});

test("the same export imported twice into real files adds nothing", async () => {
  const [store, other] = [await opened(await tempDir()), await opened(await tempDir())];
  store.addTick(DATE, at(60));
  other.addTick(DATE, at(300, { hour: 20 }));
  const file = readExport(await other.export(), TODAY);
  await store.import(file, "merge");
  await store.import(file, "merge");
  await store.import(readExport(await store.export(), TODAY), "merge");
  assert.equal(store.day(DATE).activeSeconds, 360);
  store.addTick(DATE, at(15));
  await store.flush();
  assert.equal(store.day(DATE).activeSeconds, 375, "and tracking goes on over it");
});

test("with no backup there is no import", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  const other = await opened(await tempDir());
  other.addTick(TODAY, at(300));
  const file = readExport(await other.export(), TODAY);
  const real = createRequire(path.resolve("package.json"))("node:fs/promises") as typeof fs;
  const { writeFile } = real;
  real.writeFile = ((target: string, ...rest: [string]) =>
    String(target).includes("before-import") ? Promise.reject(new Error("disk full")) : writeFile(target, ...rest)) as typeof writeFile;
  try {
    await assert.rejects(store.import(file, "replace"), /disk full/);
  } finally {
    real.writeFile = writeFile;
  }
  assert.equal(store.day(DATE).activeSeconds, 60);
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 60);
});

test("a change that gets half way leaves both files as they were", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.addCorrection(correction);
  await store.flush();
  const before = await extras(directory);
  const real = createRequire(path.resolve("package.json"))("node:fs/promises") as typeof fs;
  const { rename } = real;
  for (const file of ["activity.json", "almanac-2.json"]) {
    let failed = false;
    real.rename = (from, to) => {
      if (!failed && String(to).endsWith(file)) {
        failed = true;
        return Promise.reject(new Error("disk full"));
      }
      return rename(from, to);
    };
    try {
      await assert.rejects(store.clear(), /disk full/);
    } finally {
      real.rename = rename;
    }
    await store.sync();
    assert.deepEqual(await extras(directory), before);
    assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 60);
  }
});

test("a crash anywhere in a change leaves the old data or the new, and nothing in between", async () => {
  const other = await opened(await tempDir());
  other.addTick(TODAY, at(300));
  const file = readExport(await other.export(), TODAY);
  const real = createRequire(path.resolve("package.json"))("node:fs/promises") as typeof fs;
  const { rename, rm, cp } = real;
  const changes: [(store: Store) => Promise<unknown>, number][] = [
    [(store) => store.clear(), 0],
    [(store) => store.import(file, "replace"), 300],
    [(store) => store.import(file, "merge"), 360],
  ];
  for (const [change, after] of changes) {
    const directory = await tempDir();
    const store = await opened(directory);
    store.addTick(DATE, at(60));
    await store.addCorrection(correction);
    await store.flush();
    // The folder as it was before each step that changes it: what a crash there would leave.
    const crashes: string[] = [];
    const snapshot = async (target: unknown): Promise<void> => {
      if (String(target).startsWith(directory)) {
        const copy = await tempDir();
        await cp(directory, copy, { recursive: true });
        await rm(path.join(copy, "activity.json.lock"), { force: true });
        crashes.push(copy);
      }
    };
    real.rename = async (from, to) => (await snapshot(from), rename(from, to));
    real.rm = async (target, options) => (await snapshot(target), rm(target, options));
    try {
      await change(store);
    } finally {
      Object.assign(real, { rename, rm });
    }
    const seconds = (each: Store): number => each.day(DATE).activeSeconds + each.day(TODAY).activeSeconds;
    const seen = new Set<string>();
    for (const crash of crashes) {
      const again = await opened(crash);
      seen.add(`${seconds(again)} and ${again.corrections.length}`);
      assert.ok(!(await names(crash)).includes("almanac-2.pending.json"));
      again.addTick(DATE, at(15));
      await again.flush();
      const total = Object.values((await opened(crash)).days).reduce((sum, day) => sum + day.activeSeconds, 0);
      assert.ok(total === 75 || total === after + 15, `${total} after ${after}`);
    }
    const now = `${after} and ${after === 360 ? 1 : 0}`;
    assert.deepEqual([...seen].sort(), ["60 and 1", now].sort());
    assert.equal(seconds(store), after);
  }
});

test("on a disk that is full nothing changes, now or later", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.addCorrection(correction);
  await store.flush();
  store.addTick(DATE, at(15));
  const real = createRequire(path.resolve("package.json"))("node:fs/promises") as typeof fs;
  const { writeFile } = real;
  for (const from of ["almanac-2.pending.json", "almanac-2.json", "activity.json."]) {
    let full = false;
    real.writeFile = ((target: string, ...rest: [string, { flag: string }]) => {
      const name = path.basename(String(target));
      full ||= name.startsWith(from) && !name.includes(".lock");
      return full && !name.includes(".lock") ? Promise.reject(new Error("disk full")) : writeFile(target, ...rest);
    }) as typeof writeFile;
    try {
      await assert.rejects(store.clear(), /disk full/, from);
    } finally {
      real.writeFile = writeFile;
    }
    const other = await opened(directory);
    assert.equal(other.day(DATE).activeSeconds, 60, from);
    assert.deepEqual(other.corrections, [correction]);
    assert.equal(store.day(DATE).activeSeconds, 75, "and what was not written yet is still there");
    assert.ok(!(await names(directory)).some((name) => name.endsWith(".tmp")));
  }
  await store.flush();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 75);
});

test("a window that hung while another took the lock writes nothing over it", async () => {
  const directory = await tempDir();
  const [slow, quick] = [await opened(directory), await opened(directory)];
  quick.addTick(DATE, at(60));
  await quick.flush();
  slow.addTick(DATE, at(30));
  const lock = path.join(directory, "activity.json.lock");
  const real = createRequire(path.resolve("package.json"))("node:fs/promises") as typeof fs;
  const { writeFile } = real;
  let hung = false;
  real.writeFile = (async (target: string, ...rest: [string]) => {
    await writeFile(target, ...rest);
    if (!hung && path.basename(String(target)).startsWith("activity.json.") && String(target).endsWith(".tmp")) {
      hung = true;
      const old = new Date(Date.now() - 60 * 1000);
      await fs.utimes(lock, old, old);
      quick.addTick(DATE, at(60));
      await quick.flush();
    }
  }) as typeof writeFile;
  try {
    await slow.flush();
  } finally {
    real.writeFile = writeFile;
  }
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 120);
  await slow.flush();
  assert.equal((await activity(directory)).days[DATE]?.activeSeconds, 150);
});

test("the id in an export is the one this computer goes on with", async () => {
  const directory = await tempDir();
  await fs.copyFile(fixture("activity-1.5.1.json"), path.join(directory, "activity.json"));
  const first = JSON.parse(await (await opened(directory)).export()) as { almanac: { id: string } };
  const store = await opened(directory);
  const second = JSON.parse(await store.export()) as { almanac: { id: string } };
  assert.equal(second.almanac.id, first.almanac.id);
});

test("a change is finished when the file it was about to replace is gone", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.addCorrection(correction);
  await store.flush();
  const { days } = await activity(directory);
  const kept = { ...(await extras(directory)), sources: { "computer-two": days } };
  for (const text of [undefined, "\0\0\0\0"]) {
    await fs.writeFile(path.join(directory, "almanac-2.pending.json"), JSON.stringify({ before: days, days: {}, extras: kept }));
    await (text === undefined ? fs.rm(path.join(directory, "activity.json")) : fs.writeFile(path.join(directory, "activity.json"), text));
    assert.equal((await opened(directory)).day(DATE).activeSeconds, 60);
  }
});

test("what a 1.x window added after such a crash stays", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.flush();
  const { days } = await activity(directory);
  const pending = { before: days, days: {}, extras: { ...(await extras(directory)), id: "a-new-id-for-it" } };
  await fs.writeFile(path.join(directory, "almanac-2.pending.json"), JSON.stringify(pending));
  const old = new OldStore(directory, () => 3650);
  await old.load();
  old.addTick(DATE, at(20));
  await old.flush();
  old.dispose();
  assert.equal((await opened(directory)).day(DATE).activeSeconds, 20);
  assert.equal((await extras(directory)).id, "a-new-id-for-it");
});

test("a damaged file of its own does not make this computer a stranger to its exports", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60));
  await store.addCorrection(correction);
  const file = readExport(await store.export(), TODAY);
  const { id } = await extras(directory);
  const target = path.join(directory, "almanac-2.json");
  await fs.writeFile(target, (await fs.readFile(target, "utf8")).slice(0, 90));
  const again = await opened(directory);
  await again.import(file, "merge");
  assert.equal(again.day(DATE).activeSeconds, 60);
  assert.deepEqual(again.corrections, [correction]);
  assert.equal((await extras(directory)).id, id);
});

test("a 0.x file that 1.x went on writing is still known for the same work", async () => {
  const directory = await tempDir();
  await fs.copyFile(fixture("activity-0.3.0.json"), path.join(directory, "activity.json"));
  const old = new OldStore(directory, () => 3650);
  await old.load();
  old.addTick(DATE, at(60));
  await old.flush();
  old.dispose();
  const store = await opened(directory);
  const total = (): number => Object.values(store.days).reduce((sum, day) => sum + day.activeSeconds, 0);
  const before = total();
  await store.import(readExport(await fs.readFile(fixture("activity-0.3.0.json"), "utf8"), TODAY), "merge");
  assert.equal(total(), before);
});

test("what is stored holds no absolute path, file name or event", async () => {
  const directory = await tempDir();
  const store = await opened(directory);
  store.addTick(DATE, at(60, { language: "go", kind: "editor", project: { repo: "acme", folder: "apps/web" } }));
  store.count(DATE, "files");
  await store.addCorrection(correction);
  await store.flush();
  const { days } = await activity(directory);
  assert.deepEqual(Object.keys(days[DATE] ?? {}).sort(), [
    "activeSeconds", "composition", "date", "edits", "files", "hours", "languages", "projects", "saves", "sessions", "signals",
  ]);
  const text = JSON.stringify([await activity(directory), await extras(directory)]);
  assert.ok(!text.includes(directory));
});
