import { strict as assert } from "node:assert";
import { test } from "node:test";
import { emptyExtras, trackedDays, type Correction } from "../src/core/extras";
import { sumOf } from "../src/core/maps";
import { addDays, type Days } from "../src/core/record";
import { applyImport, exportOf, ImportProblem, previewImport, readExport, type ExportFile, type State } from "../src/core/transfer";
import { day, daysOf } from "./helpers";

const TODAY = "2026-08-31";
let ids = 0;
const options = { oldest: "2025-01-01", newId: () => `made-up-id-${(ids += 1)}` };

const state = (id: string, days: Days, more: Partial<State["extras"]> = {}): State => ({ days, extras: { ...emptyExtras(id), ...more } });
const fileOf = (from: State): ExportFile => readExport(exportOf(from), TODAY);
/** What 1.x exports: the bare database. */
const oldFileOf = (days: Days): ExportFile => readExport(JSON.stringify({ version: 2, days }), TODAY);
const secondsIn = ({ days, extras }: State): number => sumOf(Object.values(trackedDays(days, extras)).map((each) => each.activeSeconds));
const merge = (into: State, ...files: ExportFile[]): State => files.reduce((now, file) => applyImport(now, file, "merge", options), into);

const work = (date: string, hour: number, minutes: number, repo = "acme") =>
  day(date, { seconds: minutes * 60, hour, language: "go", kind: "editor", project: { repo, folder: "." } });

const mine = state("computer-one", { "2026-08-20": work("2026-08-20", 9, 60), "2026-08-21": work("2026-08-21", 10, 60) });
const other = state("computer-two", { "2026-08-20": work("2026-08-20", 20, 30), "2026-08-25": work("2026-08-25", 9, 30) });
const hours = (count: number): number => count * 3600;

test("time from another computer is added, and the same file twice adds nothing more", () => {
  const once = merge(mine, fileOf(other));
  assert.equal(secondsIn(once), hours(3));
  assert.deepEqual(merge(once, fileOf(other)), once);
});

test("a later export of the other computer only brings what is new in it", () => {
  const once = merge(mine, fileOf(other));
  const grown = state("computer-two", addDays(other.days, { "2026-08-25": work("2026-08-25", 11, 30) }));
  assert.equal(secondsIn(merge(once, fileOf(grown))), hours(3.5));
  assert.equal(secondsIn(merge(once, fileOf(grown), fileOf(other))), hours(3.5), "and an older one takes nothing back");
});

test("this computer's own export is compared and not added", () => {
  assert.deepEqual(merge(mine, fileOf(mine)), mine);
  const lost = state("computer-one", { "2026-08-21": work("2026-08-21", 10, 60) });
  const back = merge(lost, fileOf(mine));
  assert.equal(secondsIn(back), hours(2), "a day that went missing comes back");
  assert.deepEqual(back.days, lost.days, "without a change to the file 1.x windows share");
  assert.deepEqual(merge(back, fileOf(mine)), back);
});

test("a 1.x export says not where it is from, and still does not double", () => {
  assert.deepEqual(merge(mine, oldFileOf(mine.days)), mine, "it was made here");
  const later = state("computer-one", addDays(mine.days, { "2026-08-21": work("2026-08-21", 15, 45), "2026-08-22": work("2026-08-22", 9, 10) }));
  assert.equal(secondsIn(merge(later, oldFileOf(mine.days))), secondsIn(later), "it was made here, some time ago");
  const once = merge(mine, oldFileOf(other.days));
  assert.equal(secondsIn(once), hours(3));
  assert.deepEqual(merge(once, oldFileOf(other.days)), once, "it was made elsewhere, and imported before");
});

test("a computer that sent a 1.x export and then a 2.0 one is still one computer", () => {
  const grown = state("computer-two", addDays(other.days, { "2026-08-26": work("2026-08-26", 9, 60) }));
  const both = merge(mine, oldFileOf(other.days), fileOf(grown));
  assert.equal(secondsIn(both), hours(4));
  assert.deepEqual(Object.keys(both.extras.sources), ["computer-two"]);
  assert.equal(secondsIn(merge(both, oldFileOf(other.days))), hours(4));
});

test("an export carries what was imported, and three computers in a circle do not multiply", () => {
  const third = state("computer-three", { "2026-08-20": work("2026-08-20", 14, 60) });
  const two = merge(other, fileOf(third));
  const one = merge(mine, fileOf(two), fileOf(third));
  assert.equal(secondsIn(one), hours(4));
  const again = merge(two, fileOf(one));
  assert.equal(secondsIn(again), hours(4));
  assert.equal(secondsIn(merge(one, fileOf(again))), hours(4));
  assert.equal(secondsIn(merge(again, fileOf(one))), hours(4));
});

test("two computers in use on the same day are both counted", () => {
  const a = state("computer-one", { "2026-08-20": work("2026-08-20", 9, 60, "acme") });
  const b = oldFileOf({ "2026-08-20": work("2026-08-20", 9, 60, "orbit") });
  assert.equal(secondsIn(merge(a, b)), hours(2));
});

test("the same commits on two computers do not make them one computer", () => {
  const commits = (date: string) => ({ ...day(date), commits: 4 });
  const here = state("computer-one", { "2026-08-20": work("2026-08-20", 9, 60), "2026-08-19": commits("2026-08-19") });
  const there = { "2026-08-21": work("2026-08-21", 9, 60), "2026-08-19": commits("2026-08-19"), "2026-08-20": commits("2026-08-20") };
  const once = merge(here, oldFileOf(there));
  assert.equal(secondsIn(once), hours(2));
  assert.equal(Object.keys(once.extras.sources).length, 1);
  assert.equal(trackedDays(once.days, once.extras)["2026-08-19"]?.commits, 4, "and they count once");
  assert.equal(previewImport(here, oldFileOf(there), options).merge.newDays, 1);
});

test("days that only differ in when, in what or where they were spent are not the same work", () => {
  const base = { seconds: 3600, hour: 9, language: "go", kind: "editor", project: { repo: "acme", folder: "." } } as const;
  for (const change of [{ hour: 10 }, { language: "css" }, { kind: "debug" }, { project: { repo: "acme", folder: "api" } }] as const) {
    const here = state("computer-one", { "2026-08-20": day("2026-08-20", base) });
    const file = oldFileOf({ "2026-08-20": day("2026-08-20", { ...base, ...change }) });
    assert.equal(secondsIn(merge(here, file)), hours(2), JSON.stringify(change));
    assert.equal(previewImport(here, file, options).merge.changedDays, 1);
  }
});

test("much the same work on two computers is still two computers' work", () => {
  const here = state("computer-one", { "2026-08-20": work("2026-08-20", 9, 50) });
  const there = { "2026-08-20": work("2026-08-20", 9, 20), "2026-08-21": work("2026-08-21", 9, 300) };
  const grown = state("computer-two", { ...there, "2026-08-22": work("2026-08-22", 9, 120) });
  for (const file of [oldFileOf(there), fileOf(state("computer-two", there))]) {
    const once = merge(here, file);
    assert.equal(secondsIn(once), 370 * 60);
    assert.equal(secondsIn(merge(once, file)), 370 * 60);
    assert.equal(secondsIn(merge(once, fileOf(grown), file)), 490 * 60);
  }
});

test("a new computer with an hour of work takes in the old one's history whole", () => {
  const fresh = state("computer-new", { "2026-08-20": work("2026-08-20", 9, 20) });
  const old = { "2026-08-19": work("2026-08-19", 9, 125), "2026-08-20": work("2026-08-20", 9, 30) };
  assert.equal(secondsIn(merge(fresh, oldFileOf(old))), 175 * 60);
  assert.equal(secondsIn(merge(fresh, fileOf(state("computer-old", old)))), 175 * 60);
});

test("two files with ids are told apart even when one day holds the other", () => {
  const a = state("computer-two", { "2026-08-20": work("2026-08-20", 9, 60) });
  const b = state("computer-three", { "2026-08-20": work("2026-08-20", 9, 30) });
  assert.equal(secondsIn(merge(state("computer-one", {}), fileOf(a), fileOf(b))), hours(1.5));
  assert.equal(secondsIn(merge(a, fileOf(b))), hours(1.5));
});

test("a history copied to a second computer counts once, and what each did after that is added", () => {
  const shared = Object.fromEntries(["2026-08-01", "2026-08-02", "2026-08-03"].map((date) => [date, work(date, 9, 60)]));
  const first = state("computer-one", { ...shared, "2026-08-04": work("2026-08-04", 9, 60), "2026-08-06": work("2026-08-06", 9, 180) });
  const second = state("computer-two", { ...shared, "2026-08-05": work("2026-08-05", 9, 60), "2026-08-06": work("2026-08-06", 9, 240) });
  const both = merge(first, fileOf(second));
  assert.equal(secondsIn(both), hours(12), "3 in common, 4 and 5 on their own");
  assert.equal(previewImport(first, fileOf(second), options).sharedUntil, "2026-08-03");
  assert.deepEqual(merge(both, fileOf(second)), both);
  const grown = state("computer-two", { ...second.days, "2026-08-07": work("2026-08-07", 9, 60) });
  assert.equal(secondsIn(merge(both, fileOf(grown))), hours(13));
  // The shared days have aged out, and the two are still known to be one until then.
  const late = { ...options, oldest: "2026-08-03" };
  assert.equal(secondsIn(applyImport(both, fileOf(second), "merge", late)), hours(10));
  const third = merge(state("computer-three", {}), fileOf(first), fileOf(second), fileOf(both), fileOf(first));
  assert.equal(secondsIn(third), hours(12));
});

test("the day a computer was copied on is one reading, since it cannot be divided", () => {
  const shared = Object.fromEntries(["2026-08-01", "2026-08-02", "2026-08-03"].map((date) => [date, work(date, 9, 60)]));
  const on = (hour: number, minutes: number) => ({ "2026-08-04": addDays({ d: work("2026-08-04", 9, 60) }, { d: work("2026-08-04", hour, minutes) }).d! });
  const first = state("computer-one", { ...shared, ...on(14, 30) });
  const second = state("computer-two", { ...shared, ...on(16, 30), "2026-08-05": work("2026-08-05", 9, 60) });
  assert.equal(secondsIn(merge(first, fileOf(second))), hours(6), "the morning once, and both afternoons");
});

test("a correction that was replaced elsewhere is replaced here, and the preview counts both", () => {
  const correction = (id: string, seconds: number): Correction => ({ id, date: "2026-08-20", seconds, repo: "acme", note: "" });
  const before = merge(mine, fileOf(state("computer-two", other.days, { corrections: [correction("correction-1", 600)] })));
  const file = fileOf(state("computer-two", other.days, { corrections: [correction("correction-2", 1200)], deleted: ["correction-1"] }));
  const { merge: said, replace } = previewImport(before, file, options);
  assert.deepEqual([said.newCorrections, said.goneCorrections, replace.goneCorrections], [1, 1, 1]);
  assert.deepEqual(merge(before, file).extras.corrections, [correction("correction-2", 1200)]);
});

test("a source without a name takes its real one when another computer knows it", () => {
  const two = merge(state("computer-two", {}), oldFileOf(mine.days));
  const three = merge(state("computer-three", {}), oldFileOf(mine.days));
  assert.equal(secondsIn(merge(two, fileOf(three))), hours(2), "both had the same 1.x file");
  const named = merge(two, fileOf(mine), fileOf(three));
  assert.deepEqual(Object.keys(named.extras.sources), ["computer-one"]);
  assert.equal(secondsIn(named), hours(2));
  assert.deepEqual(merge(mine, fileOf(two)), mine, "and at home it is known for this computer's own");
});

test("however files go around, every computer's time counts once", () => {
  // A small generator with a fixed start, so a failure can be run again.
  let seed = 7;
  const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  for (let round = 0; round < 60; round += 1) {
    const names = ["computer-one", "computer-two", "computer-three"];
    const all = names.map((name) => state(name, {}));
    // What each has of each: the days as they were in the newest file that got there.
    const known: Days[][] = names.map(() => names.map(() => ({})));
    // Files with ids may hold the same kind of work. Without one, only the work can tell them apart.
    const mixed = round % 2 === 1;
    for (let step = 0; step < 40; step += 1) {
      const [from, to] = [random(3), random(3)];
      const sender = all[from]!;
      if (from === to) {
        const date = `2026-08-${10 + random(6)}`;
        const more = { [date]: work(date, 9 + random(3), 10 + random(20), mixed ? `repo-${from}` : "acme") };
        all[from] = { ...sender, days: addDays(sender.days, more) };
        known[from]![from] = all[from]!.days;
      } else if (Object.keys(trackedDays(sender.days, sender.extras)).length > 0) {
        const old = mixed && random(2) === 0 && Object.keys(sender.days).length > 0;
        all[to] = merge(all[to]!, old ? oldFileOf(sender.days) : fileOf(sender));
        for (const who of old ? [from] : [0, 1, 2]) {
          const news = known[from]![who]!;
          if (secondsIn(state("x", news)) > secondsIn(state("x", known[to]![who]!))) {
            known[to]![who] = news;
          }
        }
      }
      all.forEach((each, index) =>
        assert.equal(secondsIn(each), sumOf(known[index]!.map((days) => secondsIn(state("x", days)))), `round ${round}, step ${step}`)
      );
    }
  }
});

test("replacing leaves the file and nothing else, and the file is still known afterwards", () => {
  const replaced = applyImport(mine, fileOf(other), "replace", options);
  assert.equal(secondsIn(replaced), hours(1));
  assert.notEqual(replaced.extras.id, mine.extras.id);
  const worked = { ...replaced, days: { "2026-08-31": work("2026-08-31", 9, 60) } };
  assert.equal(secondsIn(merge(worked, fileOf(other))), hours(2), "merging the same file later adds nothing");
  const restored = applyImport(worked, fileOf(mine), "replace", options);
  assert.deepEqual(trackedDays(restored.days, restored.extras), mine.days);
});

test("corrections travel once, and a deleted one does not come back", () => {
  const correction: Correction = { id: "correction-1", date: "2026-08-20", seconds: 600, repo: "acme", note: "Call" };
  const from = state("computer-two", other.days, { corrections: [correction] });
  const once = merge(mine, fileOf(from));
  assert.deepEqual(once.extras.corrections, [correction]);
  assert.deepEqual(merge(once, fileOf(from)), once);
  const without: State = { ...once, extras: { ...once.extras, corrections: [], deleted: ["correction-1"] } };
  assert.deepEqual(merge(without, fileOf(from)).extras.corrections, []);
});

test("days older than the history that is kept are left out, and the preview says how many", () => {
  const from = state("computer-two", { "2024-05-01": work("2024-05-01", 9, 60), ...other.days });
  assert.equal(secondsIn(merge(mine, fileOf(from))), hours(3));
  assert.equal(previewImport(mine, fileOf(from), options).tooOld, 1);
});

test("the preview says exactly what each choice then does", () => {
  for (const file of [fileOf(other), fileOf(mine), oldFileOf(other.days)]) {
    const preview = previewImport(mine, file, options);
    assert.equal(preview.before, secondsIn(mine));
    assert.equal(preview.merge.seconds, secondsIn(merge(mine, file)));
    assert.equal(preview.replace.seconds, secondsIn(applyImport(mine, file, "replace", options)));
  }
  const preview = previewImport(mine, fileOf(other), options);
  assert.deepEqual([preview.from, preview.to, preview.days], ["2026-08-20", "2026-08-25", 2]);
  assert.deepEqual([preview.merge.newDays, preview.merge.changedDays, preview.replace.lostDays], [1, 1, 1]);
  assert.equal(preview.ownData, false);
  assert.equal(previewImport(mine, fileOf(mine), options).ownData, true);
});

test("an export is still a file that 1.x would read", () => {
  const { version, days } = JSON.parse(exportOf(mine)) as { version: number; days: Days };
  assert.equal(version, 2);
  assert.deepEqual(days, mine.days);
});

test("a file that is not an export is refused in words", () => {
  for (const [text, words] of [
    ["", /not JSON/],
    ["{", /not JSON/],
    ["[]", /not an Almanac export/],
    ['{"days":{}}', /not an Almanac export/],
    ['{"version":2,"days":[]}', /not an Almanac export/],
    ['{"version":3,"days":{}}', /newer version/],
    ['{"version":2,"days":{},"almanac":{"format":2}}', /newer version/],
    ['{"version":2,"days":{}}', /nothing in this file/],
  ] as [string, RegExp][]) {
    assert.throws(() => readExport(text, TODAY), (error: Error) => error instanceof ImportProblem && words.test(error.message), text);
  }
});

test("what cannot be true is left out and counted", () => {
  const file = readExport(
    `\uFEFF${JSON.stringify({
      version: 2,
      days: {
        ...daysOf({ "2026-08-20": 60, "2026-08-21": 26 * 60, "2027-01-01": 60 }),
        soon: {},
        "2026-08-22": 5,
        "2026-08-23": { activeSeconds: 60, projects: { ["x".repeat(300)]: 60 } },
      },
      almanac: { format: 1, id: "NOT AN ID", sources: { "bad id": {} }, corrections: [{ id: "correction-1", date: "2027-01-01", seconds: 60 }] },
    })}`,
    TODAY
  );
  assert.deepEqual(Object.keys(file.days), ["2026-08-20"]);
  assert.equal(file.id, undefined);
  assert.equal(file.ignored, 7);
});

test("a hostile file changes no prototype and stores no absolute path", () => {
  const text = `{"version":2,"days":{"__proto__":{"activeSeconds":60},"2026-08-20":{"activeSeconds":60,"languages":{"__proto__":60},"projects":{"__proto__":{"folders":{"/Users/me/secret":60}}}}}}`;
  const after = merge(state("computer-one", {}), readExport(text, TODAY));
  assert.equal(({} as Record<string, unknown>).activeSeconds, undefined);
  const stored = JSON.stringify(after);
  assert.doesNotMatch(stored, /secret/);
  assert.equal(secondsIn(after), 60);
});
