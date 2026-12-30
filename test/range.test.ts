import { strict as assert } from "node:assert";
import { test } from "node:test";
import { daysBetween, shift, weekdayOf } from "../src/core/day";
import { parseRange, rangeBefore, resolveRange, stepRange, type RangeChoice } from "../src/core/range";

// A Wednesday.
const TODAY = "2026-12-30";

test("every range says in words which days it covers", () => {
  const label = (choice: RangeChoice): string => resolveRange(choice, TODAY).label;
  assert.equal(label({ kind: "week", anchor: TODAY }), "This week so far, 28 to 30 Dec 2026");
  assert.equal(label({ kind: "week", anchor: "2026-12-22" }), "Last week, 21 to 27 Dec 2026");
  assert.equal(label({ kind: "week", anchor: "2026-12-16" }), "Week of 14 to 20 Dec 2026");
  assert.equal(label({ kind: "month", anchor: TODAY }), "December 2026 so far, 1 to 30 Dec 2026");
  assert.equal(label({ kind: "month", anchor: "2026-11-05" }), "November 2026");
  assert.equal(label({ kind: "year", anchor: TODAY }), "52 weeks, 1 Jan to 30 Dec 2026");
  assert.equal(label({ kind: "custom", from: "2026-12-01", to: "2026-12-04" }), "1 to 4 Dec 2026");
});

test("no range reaches past today, and it still knows where it ends", () => {
  const week = resolveRange({ kind: "week", anchor: TODAY }, TODAY);
  assert.deepEqual([week.from, week.to, week.end], ["2026-12-28", TODAY, "2027-01-03"]);
  assert.equal(resolveRange({ kind: "week", anchor: "2030-01-01" }, TODAY).from, "2026-12-28");
  assert.equal(resolveRange({ kind: "custom", from: "2026-12-01", to: "2030-01-01" }, TODAY).to, TODAY);
});

test("a year is whole weeks, so no weekday is in it more often than another", () => {
  const { from, to } = resolveRange({ kind: "year", anchor: TODAY }, TODAY);
  assert.equal(daysBetween(from, to) + 1, 364);
  assert.equal((weekdayOf(to) + 1) % 7, weekdayOf(from));
});

test("custom dates the wrong way round are swapped, and an endless one is cut", () => {
  const swapped = resolveRange({ kind: "custom", from: "2026-12-04", to: "2026-12-01" }, TODAY);
  assert.deepEqual([swapped.from, swapped.to], ["2026-12-01", "2026-12-04"]);
  const endless = resolveRange({ kind: "custom", from: "1000-01-01", to: TODAY }, TODAY);
  assert.equal(daysBetween(endless.from, endless.to) + 1, 3650);
});

test("stepping back and forward comes back to the same days, and stops at today", () => {
  for (const choice of [
    { kind: "week", anchor: "2026-10-14" },
    { kind: "month", anchor: "2026-03-31" },
    { kind: "custom", from: "2026-10-01", to: "2026-10-10" },
  ] as RangeChoice[]) {
    const start = resolveRange(choice, TODAY);
    const back = stepRange(choice, TODAY, -1);
    assert.ok(resolveRange(back, TODAY).to < start.from, "the one before ends before this one starts");
    const again = resolveRange(stepRange(back, TODAY, 1), TODAY);
    assert.deepEqual([again.from, again.to], [start.from, start.to]);
  }
  assert.deepEqual(stepRange({ kind: "month", anchor: TODAY }, TODAY, 1), { kind: "month" });
  assert.deepEqual(stepRange({ kind: "week", anchor: shift(TODAY, -7) }, TODAY, 1), { kind: "week" });
});

test("a range that is not over is held against the same days before it", () => {
  const week = rangeBefore(resolveRange({ kind: "week", anchor: TODAY }, TODAY));
  assert.deepEqual([week.from, week.to], ["2026-12-21", "2026-12-23"]);
  const month = rangeBefore(resolveRange({ kind: "month", anchor: TODAY }, TODAY));
  assert.deepEqual([month.from, month.to], ["2026-11-01", "2026-11-30"]);
  const whole = rangeBefore(resolveRange({ kind: "month", anchor: "2026-03-10" }, TODAY));
  assert.deepEqual([whole.from, whole.to], ["2026-02-01", "2026-02-28"], "a whole month against a whole month");
});

test("a range from a webview is checked before it is used", () => {
  assert.deepEqual(parseRange({ kind: "week" }), { kind: "week" });
  for (const value of [null, "week", {}, { kind: "decade" }, { kind: "custom", from: "x", to: TODAY }, { kind: "custom" }]) {
    assert.equal(parseRange(value), undefined);
  }
});

test("the current week without a day in it moves on at midnight", () => {
  const sunday = resolveRange({ kind: "week" }, "2026-12-27");
  const monday = resolveRange({ kind: "week" }, "2026-12-28");
  assert.deepEqual([sunday.from, sunday.to, monday.from], ["2026-12-21", "2026-12-27", "2026-12-28"]);
});
