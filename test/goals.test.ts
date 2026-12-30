import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Correction } from "../src/core/extras";
import { dailyProgress, goalDays, NO_GOALS, streakOf, weeklyProgress, type Goals } from "../src/core/goals";
import { daysOf } from "./helpers";

const goals = (more: Partial<Goals> = {}): Goals => ({ ...NO_GOALS, ...more });
const correction = (date: string, minutes: number): Correction => ({ id: `id-${date}-x`, date, seconds: minutes * 60, repo: "", note: "" });

test("no qualifying days means no streak", () => {
  assert.deepEqual(streakOf(daysOf({ "2026-08-01": 1 }), NO_GOALS, 5, "2026-08-01"), { current: 0, longest: 0, needsToday: 0 });
  assert.deepEqual(streakOf({}, NO_GOALS, 5, "2026-08-01"), { current: 0, longest: 0, needsToday: 0 });
});

test("days in a row build a streak", () => {
  const days = daysOf({ "2026-08-01": 30, "2026-08-02": 30, "2026-08-03": 30 });
  assert.deepEqual(streakOf(days, NO_GOALS, 5, "2026-08-03"), { current: 3, longest: 3, needsToday: 0 });
});

test("a streak does not break at breakfast, and says what today still needs", () => {
  const days = daysOf({ "2026-08-01": 30, "2026-08-02": 30, "2026-08-03": 2 });
  assert.deepEqual(streakOf(days, NO_GOALS, 5, "2026-08-03"), { current: 2, longest: 2, needsToday: 180 });
});

test("a missed day ends the current streak but not the longest", () => {
  const days = daysOf({ "2026-08-01": 30, "2026-08-02": 30, "2026-08-03": 30, "2026-08-10": 30 });
  const streak = streakOf(days, NO_GOALS, 5, "2026-08-12");
  assert.equal(streak.current, 0);
  assert.equal(streak.longest, 3);
});

// 2026-08-07 is a Friday.
test("days off are stepped over, and never lengthen a streak", () => {
  const days = daysOf({ "2026-08-06": 30, "2026-08-07": 30, "2026-08-10": 30 });
  const weekend = goals({ weekdaysOff: new Set([5, 6]) });
  assert.equal(streakOf(days, NO_GOALS, 5, "2026-08-10").current, 1, "without days off the weekend breaks it");
  assert.equal(streakOf(days, weekend, 5, "2026-08-10").current, 3);
  assert.deepEqual(streakOf(days, weekend, 5, "2026-08-09").needsToday, 0, "a day off asks for nothing");
  assert.equal(streakOf(days, weekend, 5, "2026-08-12").current, 0, "the missed Tuesday still ends it");
});

test("work on a day off still counts towards the streak", () => {
  const days = daysOf({ "2026-08-07": 30, "2026-08-08": 30, "2026-08-10": 30 });
  assert.equal(streakOf(days, goals({ weekdaysOff: new Set([5, 6]) }), 5, "2026-08-10").current, 3);
});

test("a single date off protects only that date", () => {
  const days = daysOf({ "2026-08-04": 30, "2026-08-06": 30 });
  assert.equal(streakOf(days, goals({ datesOff: new Set(["2026-08-05"]) }), 5, "2026-08-06").current, 2);
  assert.equal(streakOf(days, goals({ datesOff: new Set(["2026-08-03"]) }), 5, "2026-08-06").current, 1);
});

test("a daily goal counts tracked time and corrections, and stops at full", () => {
  const days = daysOf({ "2026-08-06": 90 });
  const four = goals({ dailySeconds: 4 * 3600 });
  assert.equal(dailyProgress(days, [], four, "2026-08-06")?.share, 0.375);
  const passed = dailyProgress(days, [correction("2026-08-06", 200)], four, "2026-08-06");
  assert.deepEqual([passed?.met, passed?.share, passed?.left], [true, 1, 0]);
  assert.equal(dailyProgress(days, [], NO_GOALS, "2026-08-06"), undefined);
  assert.equal(dailyProgress(days, [], goals({ dailySeconds: 60, datesOff: new Set(["2026-08-06"]) }), "2026-08-06"), undefined);
});

test("a weekly goal covers Monday to Sunday, days off included", () => {
  const days = daysOf({ "2026-08-02": 600, "2026-08-03": 60, "2026-08-08": 60, "2026-08-10": 600 });
  const weekly = goals({ weeklySeconds: 10 * 3600, weekdaysOff: new Set([5, 6]) });
  assert.equal(weeklyProgress(days, [correction("2026-08-05", 30)], weekly, "2026-08-06")?.seconds, 150 * 60);
});

test("days with a goal leave out days off and the time before Almanac was there", () => {
  const days = daysOf({ "2026-08-05": 300, "2026-08-06": 60, "2026-08-08": 300 });
  const four = goals({ dailySeconds: 4 * 3600, weekdaysOff: new Set([5, 6]) });
  assert.deepEqual(goalDays(days, [], four, "2026-08-03", "2026-08-09"), { met: 1, of: 3 });
  assert.equal(goalDays({}, [], four, "2026-08-03", "2026-08-09"), undefined);
});

test("too much taken from one day does not eat another day's time", () => {
  const days = daysOf({ "2026-08-03": 60, "2026-08-04": 60 });
  const twice = [correction("2026-08-03", -60), { ...correction("2026-08-03", -60), id: "id-again-x" }];
  assert.equal(weeklyProgress(days, twice, goals({ weeklySeconds: 7200 }), "2026-08-05")?.seconds, 3600);
});
