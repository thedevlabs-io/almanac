import { strict as assert } from "node:assert";
import { test } from "node:test";
import { duration, hourSpan, hoursDecimal, languageName, money, percent, plural, signedDuration } from "../src/core/format";

test("a fresh install shows seconds rather than sitting at zero", () => {
  assert.equal(duration(0), "0m");
  assert.equal(duration(-10), "0m");
  assert.equal(duration(30), "30s");
  assert.equal(duration(59), "59s");
});

test("durations read the way a person would say them", () => {
  assert.equal(duration(60), "1m");
  assert.equal(duration(3600), "1h");
  assert.equal(duration(3660), "1h 1m");
  assert.equal(duration(7 * 3600 + 25 * 60), "7h 25m");
});

test("decimal hours are what an invoice wants", () => {
  assert.equal(hoursDecimal(3600), "1.00");
  assert.equal(hoursDecimal(5400), "1.50");
  assert.equal(hoursDecimal(-10), "0.00");
});

test("language ids become names, and unknown ones are title cased", () => {
  assert.equal(languageName("typescriptreact"), "TSX");
  assert.equal(languageName("csharp"), "C#");
  assert.equal(languageName("befunge"), "Befunge");
});

test("plurals", () => {
  assert.equal(plural(1, "day"), "1 day");
  assert.equal(plural(2, "day"), "2 days");
});

test("a duration just under a minute does not print as 60s", () => {
  assert.equal(duration(59.7), "1m");
  assert.equal(duration(59.4), "59s");
});

test("time by hand always carries its sign, and nothing has none", () => {
  assert.equal(signedDuration(4800), "+1h 20m");
  assert.equal(signedDuration(-900), "-15m");
  assert.equal(signedDuration(0), "0m");
});

test("a small share is not rounded to nothing", () => {
  assert.equal(percent(0), "0%");
  assert.equal(percent(0.004), "<1%");
  assert.equal(percent(0.5), "50%");
  assert.equal(percent(Number.NaN), "0%");
});

test("the last hour of a day ends at midnight and not at 24:00", () => {
  assert.equal(hourSpan(23), "23:00 to 00:00");
});

test("an unknown currency is printed as typed rather than throwing", () => {
  assert.equal(money(123456, "USD"), "$1,234.56");
  assert.equal(money(1050, "not a code"), "10.50 not a code");
});

test("a language called like something every object has is still a name", () => {
  assert.equal(languageName("constructor"), "Constructor");
});
