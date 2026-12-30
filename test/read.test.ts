import { strict as assert } from "node:assert";
import { test } from "node:test";
import { emptyExtras, readExtras } from "../src/core/extras";
import { streakOf, NO_GOALS } from "../src/core/goals";
import { readDatabase, SCHEMA_VERSION, UnreadableFile } from "../src/core/read";
import { totalsFor } from "../src/core/stats";
import { fixture, readJson } from "./helpers";

/** What 1.5.1's own code made of the same file. See scripts/make-fixtures.mjs. */
interface Expected {
  totals: Record<string, unknown> & { seconds: number };
  perDay: Record<string, Record<string, unknown> & { seconds: number }>;
  streaks: { current: number; longest: number };
}

/** 1.5.1 dropped this count of 0.x, which had another name then. 2.0 keeps it. */
const LOST_BY_1X = "0.3.0";

function same(ours: ReturnType<typeof totalsFor>, theirs: Expected["totals"], where: string): void {
  const { seconds, ...rest } = theirs;
  assert.deepEqual(ours, { ...rest, activeSeconds: seconds }, where);
}

for (const version of ["0.3.0", "1.5.1"]) {
  test(`a file that ${version} wrote has the same totals as in 1.5.1`, async () => {
    const { days } = readDatabase(await readJson(fixture(`activity-${version}.json`)));
    const expected = await readJson<Expected>(fixture(`expected-${version}.json`));
    if (version === LOST_BY_1X) {
      assert.ok(totalsFor(days, "2026-08-01", "2026-08-31").composition.blockChars > 0);
      for (const day of Object.values(days)) {
        day.composition.blockChars = 0;
      }
    }
    assert.ok(expected.totals.seconds > 0);
    same(totalsFor(days, "2026-08-01", "2026-08-31"), expected.totals, "the month");
    for (const [date, one] of Object.entries(expected.perDay)) {
      same(totalsFor(days, date, date), one, date);
    }
    const streak = streakOf(days, NO_GOALS, 5, "2026-08-11");
    assert.deepEqual([streak.current, streak.longest], [expected.streaks.current, expected.streaks.longest]);
  });
}

test("a 1.x file that is read and written again is the same file", async () => {
  const file = await readJson(fixture("activity-1.5.1.json"));
  assert.deepEqual(JSON.parse(JSON.stringify(readDatabase(file))), file);
});

test("a missing or dayless file starts empty", () => {
  for (const value of [null, undefined, {}, { version: 2 }]) {
    assert.deepEqual(readDatabase(value), { version: SCHEMA_VERSION, days: {} });
  }
});

test("a file that is no usable shape is refused, not silently emptied", () => {
  // Starting empty would write that emptiness over the original within seconds.
  for (const value of [42, "nope", [], { days: 7 }, { days: [] }, { days: "x" }, { days: null }]) {
    assert.throws(() => readDatabase(value), UnreadableFile, JSON.stringify(value));
  }
});

test("a file from a newer version is refused rather than read down", () => {
  assert.throws(() => readDatabase({ version: SCHEMA_VERSION + 1, days: {} }), UnreadableFile);
  assert.doesNotThrow(() => readDatabase({ version: 1, days: {} }));
  assert.throws(() => readExtras({ ...emptyExtras("some-computer"), version: 2 }), UnreadableFile);
});

test("a 0.x map of folder names becomes one repository per name", () => {
  const { days } = readDatabase({ version: 1, days: { "2026-08-01": { activeSeconds: 3600, projects: { acme: 2400, notes: 1200 } } } });
  assert.deepEqual(days["2026-08-01"]?.projects, {
    acme: { seconds: 2400, folders: { ".": 2400 } },
    notes: { seconds: 1200, folders: { ".": 1200 } },
  });
});

test("the folders decide what a repository's total is, unless there are none", () => {
  const { days } = readDatabase({
    days: {
      "2026-08-02": { projects: { acme: { seconds: 999, folders: { ".": 100, "apps/web": 200 } }, notes: { seconds: 3600 } } },
    },
  });
  assert.deepEqual(days["2026-08-02"]?.projects, {
    acme: { seconds: 300, folders: { ".": 100, "apps/web": 200 } },
    notes: { seconds: 3600, folders: { ".": 3600 } },
  });
});

test("a key that is not a date is dropped, and so is __proto__", () => {
  const { days } = readDatabase(JSON.parse('{"days":{"not-a-date":{},"2026-02-31":{},"__proto__":{"activeSeconds":9},"2026-08-03":{}}}'));
  assert.deepEqual(Object.keys(days), ["2026-08-03"]);
  assert.equal(Object.getPrototypeOf(days), Object.prototype);
});

test("bad numbers become zero and cost only their own field", () => {
  const day = readDatabase({ days: { "2026-08-04": { activeSeconds: -5, edits: "many", saves: 3, hours: ["x", 10] } } }).days["2026-08-04"];
  assert.equal(day?.activeSeconds, 0);
  assert.equal(day?.edits, 0);
  assert.equal(day?.saves, 3);
  assert.deepEqual(day?.hours.slice(0, 3), [0, 10, 0]);
  assert.equal(day?.hours.length, 24);
});

test("how text arrived is no longer measured, and what 1.x and 0.x measured is kept", () => {
  const { days } = readDatabase({
    days: {
      "2026-08-01": { composition: { typedChars: 1, blockChars: 2, blockCount: 3 } },
      "2026-08-02": { composition: { typedChars: 4, insertedChars: 5 } },
    },
  });
  assert.deepEqual(days["2026-08-01"]?.composition, { typedChars: 1, blockChars: 2, blockCount: 3 });
  assert.deepEqual(days["2026-08-02"]?.composition, { typedChars: 4, blockChars: 5, blockCount: 0 });
});

test("a correction in a damaged file costs only itself, and a deleted one stays deleted", () => {
  const good = { id: "correction-1", date: "2026-08-01", seconds: 600, repo: "acme", note: "Call" };
  const extras = readExtras({
    ...emptyExtras("some-computer"),
    corrections: [good, { ...good, id: "x" }, { ...good, id: "correction-2", date: "2026-02-31" }, { ...good, id: "correction-3", seconds: 0 }, { ...good, id: "correction-4", seconds: 1e9 }, { ...good, id: "correction-5" }, null],
    deleted: ["correction-5", 7],
  });
  assert.deepEqual(extras.corrections, [good]);
  assert.deepEqual(extras.deleted, ["correction-5"]);
  assert.throws(() => readExtras({ version: 1 }), UnreadableFile);
});
