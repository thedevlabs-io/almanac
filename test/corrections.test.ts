import { strict as assert } from "node:assert";
import { test } from "node:test";
import { countedSeconds, readCorrection, type CorrectionInput } from "../src/core/corrections";
import type { Correction } from "../src/core/extras";
import { cleanSettings, withEntry } from "../src/core/settings";
import { day, daysOf, settingsWith } from "./helpers";

const DATE = "2026-08-20";
const days = { [DATE]: day(DATE, { seconds: 3600, hour: 9, project: { repo: "acme", folder: "." } }, 30) };
const form = { date: DATE, direction: "add", hours: "1", minutes: "30", repo: "acme", note: "Workshop" };

function read(input: Partial<CorrectionInput>, corrections: Correction[] = []): Correction | { problem: string } {
  return readCorrection({ ...form, ...input }, { days, corrections, today: "2026-08-21", oldest: "2026-08-01", id: "correction-1" });
}

test("a filled in form becomes a correction, and the tracked day is not touched", () => {
  assert.deepEqual(read({}), { id: "correction-1", date: DATE, seconds: 5400, repo: "acme", note: "Workshop" });
  assert.deepEqual(read({ direction: "remove", hours: "", minutes: "15" }), { id: "correction-1", date: DATE, seconds: -900, repo: "acme", note: "Workshop" });
  assert.equal(days[DATE].activeSeconds, 5400);
});

test("what cannot be right is refused, in words", () => {
  for (const [input, words] of [
    [{ date: "2026-02-31" }, /Choose a date/],
    [{ date: "2026-08-22" }, /today or an earlier day/],
    [{ date: "2026-07-31" }, /older than the history/],
    [{ hours: "0", minutes: "0" }, /more than zero/],
    [{ hours: "-1" }, /whole numbers/],
    [{ hours: "1.5" }, /whole numbers/],
    [{ hours: "24", minutes: "1" }, /24 hours at most/],
    [{ direction: "steal" }, /add or remove/],
  ] as [Partial<CorrectionInput>, RegExp][]) {
    const result = read(input);
    assert.ok("problem" in result, JSON.stringify(input));
    assert.match(result.problem, words);
  }
});

test("a repository is named alone, or no filter would find its time", () => {
  for (const repo of ["acme/web", "acme\\web", "/"]) {
    const result = read({ repo });
    assert.ok("problem" in result && /without a folder/.test(result.problem), repo);
  }
});

test("nothing can be removed that is not there", () => {
  const remove = (hours: string, repo: string, corrections: Correction[] = []): boolean =>
    "problem" in read({ direction: "remove", hours, minutes: "0", repo }, corrections);
  assert.equal(remove("1", "acme"), false);
  assert.equal(remove("1", "acme", [{ id: "correction-0", date: DATE, seconds: -60, repo: "acme", note: "" }]), true, "part of it was removed before");
  assert.equal(remove("1", "orbit"), true);
  assert.equal(remove("2", ""), true);
  assert.equal(countedSeconds(daysOf({ [DATE]: 1 }), [{ id: "correction-0", date: DATE, seconds: -900, repo: "", note: "" }], DATE), 0);
});

test("a note is one line of plain text", () => {
  const result = read({ note: `  a\nb\u0000\u202ec${"x".repeat(500)}` });
  assert.ok("note" in result);
  assert.match(result.note, /^a b c?x*/);
  assert.equal(result.note.length, 200);
});

test("settings that break their schema fall back, and can never delete history", () => {
  const { retentionDays, idleMs, goals, billing, streakMinMinutes, enabled } = settingsWith({
    retentionDays: "abc", idleMinutes: null, enabled: "no", "streak.minMinutes": Number.NaN,
    "goals.dailyHours": -3, "goals.daysOff": ["sunday", "someday", 4], "goals.datesOff": ["2026-12-25", "soon"],
    clients: { acme: "Acme", bad: 7 }, "report.rates": { Acme: 90, Orbit: -5, Text: "9" }, "report.currency": " eur ", "report.rounding": "2h",
  });
  assert.equal(retentionDays, 730);
  assert.equal(idleMs, 15 * 60 * 1000);
  assert.equal(enabled, true);
  assert.equal(streakMinMinutes, 5);
  assert.equal(goals.dailySeconds, 0);
  assert.deepEqual([...goals.weekdaysOff], [6]);
  assert.deepEqual([...goals.datesOff], ["2026-12-25"]);
  assert.deepEqual(billing, { clients: { acme: "Acme" }, rates: { Acme: 90 }, currency: "EUR", rounding: "none" });
  for (const value of [Number.NaN, 0, -5, 0.5]) {
    assert.equal(settingsWith({ retentionDays: value }).retentionDays, 730, String(value));
  }
});

test("the defaults here are the defaults in package.json", async () => {
  const { contributes } = JSON.parse(await (await import("node:fs/promises")).readFile("package.json", "utf8")) as {
    contributes: { configuration: { properties: Record<string, { default: unknown }> } };
  };
  const shipped = contributes.configuration.properties;
  assert.deepEqual(cleanSettings((key) => shipped[`almanac.${key}`]?.default), cleanSettings(() => undefined));
});

test("a client name that an object already has can be set and removed", () => {
  const with_ = withEntry<string>({}, "__proto__", "Acme");
  assert.deepEqual(Object.keys(with_), ["__proto__"]);
  assert.deepEqual(Object.keys(withEntry(with_, "__proto__", undefined)), []);
});
