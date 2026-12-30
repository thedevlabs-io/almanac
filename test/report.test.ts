import { strict as assert } from "node:assert";
import { test } from "node:test";
import { reportCsv, csvText } from "../src/core/csv";
import type { Correction } from "../src/core/extras";
import { resolveRange, type DateRange } from "../src/core/range";
import type { Days, Tick } from "../src/core/record";
import { buildReport, clientOf, filterOptions, roundUp, selects, type Billing } from "../src/core/report";
import { day } from "./helpers";

const TODAY = "2026-08-31";
const days_ = (from: string, to = from): DateRange => resolveRange({ kind: "custom", from, to }, TODAY);
const billing = (more: Partial<Billing> = {}): Billing => ({ clients: {}, rates: {}, currency: "USD", rounding: "none", ...more });
const work = (repo: string, seconds: number, folder = "."): Tick => ({ seconds, hour: 10, project: { repo, folder } });
const byHand = (date: string, seconds: number, repo = "", id = `id-${date}-${seconds}`): Correction => ({ id, date, seconds, repo, note: "" });

test("rounding always rounds up, because rounding down bills less than was worked", () => {
  assert.equal(roundUp(0, "15m"), 0);
  assert.equal(roundUp(1, "15m"), 900);
  assert.equal(roundUp(900, "15m"), 900);
  assert.equal(roundUp(901, "15m"), 1800);
  assert.equal(roundUp(3601, "1h"), 7200);
  assert.equal(roundUp(1234, "none"), 1234);
  assert.equal(roundUp(-60, "15m"), 0);
});

test("a repository without a client reports under its own name rather than vanishing", () => {
  assert.equal(clientOf("acme-api", { "acme-api": "Acme" }), "Acme");
  assert.equal(clientOf("notes", { "acme-api": "Acme" }), "notes");
  assert.equal(clientOf("acme-api", { "acme-api": "   " }), "acme-api");
  assert.equal(clientOf("constructor", {}), "constructor");
});

test("repositories that share a client are one line per day", () => {
  const days = { "2026-08-01": day("2026-08-01", work("acme-web", 1800), work("acme-api", 3600), work("notes", 600)) };
  const report = buildReport(days, [], days_("2026-08-01"), billing({ clients: { "acme-api": "Acme", "acme-web": "Acme" } }));
  assert.deepEqual(report.rows.map(({ client, tracked, repos }) => [client, tracked, repos]), [
    ["Acme", 5400, ["acme-api", "acme-web"]],
    ["notes", 600, ["notes"]],
  ]);
});

test("rounding is per client per day, and the raw time stays beside it", () => {
  const days = { "2026-08-01": day("2026-08-01", work("acme", 60)), "2026-08-02": day("2026-08-02", work("acme", 60)) };
  const report = buildReport(days, [], days_("2026-08-01", "2026-08-02"), billing({ rounding: "1h" }));
  assert.equal(report.tracked, 120);
  assert.equal(report.billable, 7200);
  assert.equal(report.clients[0]?.days, 2);
});

test("an amount is the rate times the billable time, and its rows add up to it", () => {
  const days = Object.fromEntries(
    ["2026-08-01", "2026-08-02", "2026-08-03"].map((date) => [date, day(date, work("acme", 1000), work("notes", 1000))])
  );
  const report = buildReport(days, [], days_("2026-08-01", "2026-08-03"), billing({ rates: { acme: 100 } }));
  assert.equal(report.rows[0]?.cents, 2778, "1000 seconds at 100 an hour is 27.777");
  assert.equal(report.cents, 3 * 2778, "the total is what the printed rows add up to");
  assert.deepEqual(report.unrated, ["notes"], "and it says whose time is not in it");
  assert.equal(buildReport(days, [], days_("2026-08-01"), billing()).cents, undefined, "no rate is not an amount of zero");
  assert.equal(buildReport(days, [], days_("2026-08-01"), billing({ rates: { acme: 0 } })).cents, 0, "a rate of zero is");
});

test("time by hand is billed with its client and shown apart from the tracked time", () => {
  const days = { "2026-08-01": day("2026-08-01", work("acme", 3600)) };
  const corrections = [byHand("2026-08-01", 1800, "acme"), byHand("2026-08-02", 900, "acme"), byHand("2026-08-02", 700)];
  const report = buildReport(days, corrections, days_("2026-08-01", "2026-08-02"), billing({ rounding: "15m" }));
  assert.deepEqual(report.rows.map(({ date, tracked, corrected, billable }) => [date, tracked, corrected, billable]), [
    ["2026-08-01", 3600, 1800, 5400],
    ["2026-08-02", 0, 900, 900],
  ]);
  assert.equal(report.unassigned, 700, "a correction for a whole day belongs to no client, and the report says so");
});

test("time taken away never makes a bill negative", () => {
  const report = buildReport({ "2026-08-01": day("2026-08-01", work("acme", 600)) }, [byHand("2026-08-01", -900, "acme")], days_("2026-08-01"), billing({ rates: { acme: 50 } }));
  assert.equal(report.billable, 0);
  assert.equal(report.cents, 0);
});

test("days with no repository time make no rows", () => {
  const report = buildReport({ "2026-08-01": day("2026-08-01", 60) }, [], days_("2026-08-01"), billing());
  assert.deepEqual(report.rows, []);
});

/* Narrowing to repositories and folders */

const mixed: Days = {
  "2026-08-20": day(
    "2026-08-20",
    work("acme", 3600, "src/core"),
    work("acme", 1800, "src/ui"),
    work("acme", 900),
    work("orbit", 2700, "app")
  ),
};
const trackedWith = (filter: string[]): number => buildReport(mixed, [], days_("2026-08-20"), billing(), filter).tracked;

test("a folder takes everything beneath it along, and a name prefix is not a path", () => {
  assert.equal(selects(["acme/src"], "acme", "src/core"), true);
  assert.equal(selects(["acme/src"], "acme", "src"), true);
  assert.equal(selects(["acme/src"], "acme", "srcery"), false);
  assert.equal(selects(["acme/src"], "acme", "."), false);
  assert.equal(selects(["acme"], "acme", "src/ui"), true);
  assert.equal(selects(["acme"], "acme-web", "."), false);
  assert.equal(selects([], "orbit", "app"), true);
  assert.equal(trackedWith(["acme/src"]), 5400);
  assert.equal(trackedWith(["acme/src/ui", "orbit"]), 4500);
});

test("filtering never invents or loses time: the parts are the whole", () => {
  const parts = ["acme/src/core", "acme/src/ui", "acme/.", "orbit"].map((key) => trackedWith([key]));
  assert.equal(parts.reduce((sum, each) => sum + each, 0), trackedWith([]));
});

test("the choices are every repository and folder, with time by hand in one not tracked", () => {
  const options = filterOptions(mixed, [byHand("2026-08-20", 60, "travel")], days_("2026-08-20"));
  assert.deepEqual(
    options.map(({ key, depth, seconds }) => [key, depth, seconds]),
    [
      ["acme", 0, 6300],
      ["acme/src", 1, 5400],
      ["acme/src/core", 2, 3600],
      ["acme/src/ui", 2, 1800],
      ["acme/.", 1, 900],
      ["orbit", 0, 2700],
      ["orbit/app", 1, 2700],
      ["travel", 0, 0],
    ]
  );
});

/* CSV */

test("the CSV starts with the columns of 1.x and quotes what would break it", () => {
  const days = { "2026-08-01": day("2026-08-01", work("repo", 3600)) };
  const name = 'Ac"me, Ltd';
  const csv = reportCsv(buildReport(days, [byHand("2026-08-01", -1800, "repo")], days_("2026-08-01"), billing({ clients: { repo: name }, rates: { [name]: 90 } })));
  assert.deepEqual(csv.trimEnd().split("\n"), [
    "date,client,repositories,tracked_hours,billable_hours,by_hand_hours,rate,amount,currency",
    '2026-08-01,"Ac""me, Ltd",repo,1.00,0.50,-0.50,90.00,45.00,USD',
  ]);
});

test("a filtered CSV holds only what was chosen", () => {
  const csv = reportCsv(buildReport(mixed, [], days_("2026-08-20"), billing(), ["orbit"]));
  assert.match(csv, /orbit/);
  assert.doesNotMatch(csv, /acme/);
});

test("no name can become a formula in a spreadsheet", () => {
  for (const name of [
    "=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", "\n=1", " =1", "  \t @x", "\u00a0=1", "\u0000=1",
    "\uff1d1", "\uff0b1", "\uff0d1", "\uff201", '=HYPERLINK("http://example.com";"x")', "=cmd|' /C calc'!A0",
  ]) {
    const field = csvText(name);
    const read = field.startsWith('"') ? field.slice(1, -1).replace(/""/g, '"') : field;
    assert.equal(read, `'${name}`, JSON.stringify(name));
    assert.ok(!/^[=+\-@\t\r\n]/.test(field));
  }
  assert.equal(csvText("Acme - North"), "Acme - North", "a sign further in is only a sign");
  assert.equal(csvText("acme-web"), "acme-web");
});

test("a field cannot start a new row or column", () => {
  for (const name of ["a,b", "a\nb", "a\rb", "a;b", "a\tb", 'a"b']) {
    assert.match(csvText(name), /^".*"$/s);
  }
});

test("half a cent is billed as a whole one", () => {
  const cents = (seconds: number, rate: number): (number | undefined)[] =>
    buildReport({ "2026-08-01": day("2026-08-01", work("acme", seconds)) }, [], days_("2026-08-01"), billing({ rates: { acme: rate } })).rows.map(
      (row) => row.cents
    );
  assert.deepEqual(cents(900, 0.58), [15]);
  assert.deepEqual(cents(3600, 100), [10000]);
});

test("a report on folders says what it leaves out", () => {
  const days = { "2026-08-01": day("2026-08-01", work("acme", 3600, "api"), work("orbit", 60)) };
  const hand = [byHand("2026-08-01", 1800, "acme"), byHand("2026-08-01", 60, "orbit")];
  const built = (filter: string[]) => buildReport(days, hand, days_("2026-08-01"), billing(), filter);
  assert.equal(built(["acme/api"]).leftOut, 1800);
  assert.equal(built(["acme"]).leftOut, 0);
  assert.equal(built([]).leftOut, 0);
});

test("a sign after a semicolon or a line break starts no formula either", () => {
  assert.equal(csvText("Acme;=1"), "\"Acme;'=1\"");
  assert.equal(csvText("Acme; +1"), "\"Acme;' +1\"");
  assert.equal(csvText("Acme\n=1"), "\"Acme\n'=1\"");
  assert.equal(csvText("Acme; one"), '"Acme; one"');
});
