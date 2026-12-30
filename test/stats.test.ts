import { strict as assert } from "node:assert";
import { test } from "node:test";
import { resolveRange } from "../src/core/range";
import { reviewOf } from "../src/core/review";
import { averageActiveDay, levelOf, peakHour, scaleFor, totalsFor, weekHours, workedSpan } from "../src/core/stats";
import { day, daysOf } from "./helpers";

test("shades are cut against the busiest value, not against fixed hours", () => {
  const scale = scaleFor([0, 1000, 4000]);
  assert.deepEqual(scale.bounds, [1000, 2000, 3000, 4000]);
  assert.deepEqual([0, 1, 1000, 1001, 2500, 4000].map((value) => levelOf(value, scale)), [0, 1, 1, 2, 3, 4]);
});

test("every bound a legend prints is the top of the level it names", () => {
  const scale = scaleFor([7321]);
  scale.bounds.forEach((bound, index) => assert.equal(levelOf(bound, scale), index + 1));
  assert.deepEqual(scaleFor([]), { busiest: 0, bounds: [0, 0, 0, 0] });
});

test("totals add up every day of a range and nothing outside it", () => {
  const days = {
    "2026-08-01": day("2026-08-01", 60),
    "2026-08-02": { ...day("2026-08-02", { seconds: 600, hour: 9, language: "go", kind: "terminal" }), commits: 3 },
    "2026-08-03": { ...day("2026-08-03", { seconds: 300, hour: 9, language: "go", kind: "editor" }), commits: 2 },
  };
  const totals = totalsFor(days, "2026-08-02", "2026-08-05");
  assert.equal(totals.activeSeconds, 900);
  assert.equal(totals.activeDays, 2);
  assert.equal(totals.commits, 5, "commits of different days are added, not compared");
  assert.deepEqual(totals.languages, { go: 900 });
  assert.deepEqual(totals.signals, { terminal: 600, editor: 300 });
  assert.equal(averageActiveDay(totals), 450, "days with nothing on them are not in the average");
});

test("the busiest weekday is the best average, not the one a range holds more often", () => {
  // Two Mondays of 60 minutes and one Tuesday of 90.
  const days = daysOf({ "2026-08-03": 60, "2026-08-10": 60, "2026-08-04": 90 });
  const week = weekHours(days, "2026-08-03", "2026-08-10");
  assert.equal(week.busiestWeekday?.weekday, 1);
  assert.equal(week.rows[0]?.[9], 7200, "the same weekday of several weeks is one row");
  assert.equal(weekHours({}, "2026-08-03", "2026-08-10").busiestWeekday, undefined, "nothing tracked is not Monday");
});

test("the busiest hour is none when there was no work", () => {
  assert.equal(peakHour(new Array(24).fill(0)), undefined);
  assert.equal(peakHour(day("2026-08-01", { seconds: 60, hour: 22 }).hours), 22);
});

test("the stretch worked is one stretch, also across midnight", () => {
  const hours = (...on: number[]): number[] => Array.from({ length: 24 }, (_, hour) => (on.includes(hour) ? 60 : 0));
  assert.deepEqual(workedSpan(hours(9, 10, 17)), { from: 9, to: 18 });
  assert.deepEqual(workedSpan(hours(23, 0, 1)), { from: 23, to: 2 });
  assert.equal(workedSpan(hours()), undefined);
  assert.equal(workedSpan(hours(...Array.from({ length: 24 }, (_, hour) => hour))), "all day");
});

test("a review compares by repository, language and time of day, and keeps what stopped", () => {
  const work = (date: string, repo: string, language: string, hour: number, minutes: number) =>
    day(date, { seconds: minutes * 60, hour, language, project: { repo, folder: "." } });
  const days = {
    "2026-08-10": work("2026-08-10", "beta", "go", 14, 60),
    "2026-08-03": work("2026-08-03", "acme", "typescript", 9, 90),
    "2026-08-06": work("2026-08-06", "acme", "typescript", 9, 600),
  };
  const corrections = [{ id: "correction-1", date: "2026-08-10", seconds: 600, repo: "", note: "" }];
  // A Tuesday, so last week's Thursday must not be in the comparison.
  const review = reviewOf(days, corrections, resolveRange({ kind: "week", anchor: "2026-08-11" }, "2026-08-11"));
  assert.equal(review.now.activeSeconds, 3600);
  assert.equal(review.then.activeSeconds, 5400);
  assert.deepEqual(review.repos, [
    { key: "acme", now: 0, before: 5400 },
    { key: "beta", now: 3600, before: 0 },
  ]);
  assert.deepEqual(review.languages.map(({ key }) => key), ["typescript", "go"]);
  assert.deepEqual(review.dayParts.map(({ now, before }) => [now, before]), [[0, 0], [0, 5400], [3600, 0], [0, 0]]);
  assert.equal(review.correctedNow, 600, "time by hand is told apart");
});
