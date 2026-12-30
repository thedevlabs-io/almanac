import { strict as assert } from "node:assert";
import { test } from "node:test";
import { reportCsv, csvText } from "../src/core/csv";
import type { Correction } from "../src/core/extras";
import { money, rateText } from "../src/core/format";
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

test("an amount is a client's whole billable time at the rate, rounded once", () => {
  const days = Object.fromEntries(
    ["2026-08-01", "2026-08-02", "2026-08-03"].map((date) => [date, day(date, work("acme", 1000), work("notes", 1000))])
  );
  const report = buildReport(days, [], days_("2026-08-01", "2026-08-03"), billing({ rates: { acme: 100 } }));
  assert.equal(report.rows[0]?.cents, 2778, "1000 seconds at 100 an hour is 27.777");
  assert.equal(report.cents, 8333, "3000 seconds are 83.333, and not three times 27.78");
  assert.equal(report.centsApart, true);
  assert.deepEqual(report.unrated, ["notes"], "and it says whose time is not in it");
  assert.equal(buildReport(days, [], days_("2026-08-01"), billing()).cents, undefined, "no rate is not an amount of zero");
  assert.equal(buildReport(days, [], days_("2026-08-01"), billing({ rates: { acme: 0 } })).cents, 0, "a rate of zero is");
});

test("10h 30m at 75.50 is 792.75, however the days were rounded", () => {
  const dates = Array.from({ length: 9 }, (_, index) => `2026-08-0${index + 1}`);
  const quarters = [6, 4, 5, 4, 5, 5, 4, 5, 4];
  const days = Object.fromEntries(dates.map((date, index) => [date, day(date, work("shop", (quarters[index] ?? 0) * 900 - 60))]));
  const range = days_("2026-08-01", "2026-08-09");
  const report = buildReport(days, [], range, billing({ rates: { shop: 75.5 }, rounding: "15m" }));
  assert.equal(report.billable, 10.5 * 3600);
  assert.equal(report.clients[0]?.cents, 79275);
  assert.equal(report.cents, 79275);
  assert.notEqual(report.rows.reduce((sum, row) => sum + (row.cents ?? 0), 0), 79275);
  assert.equal(report.centsApart, true);
});

test("the total is the clients' amounts, and a rate changes nothing but amounts", () => {
  const dates = ["2026-08-01", "2026-08-02", "2026-08-03"];
  const days = Object.fromEntries(dates.map((date) => [date, day(date, work("acme", 1000, "src"), work("acme", 500), work("orbit", 1000), work("free", 1000))]));
  const hand = [byHand("2026-08-02", -1600, "acme"), byHand("2026-08-03", 100, "orbit")];
  const built = (rates: Record<string, number>, filter: string[] = []) =>
    buildReport(days, hand, days_("2026-08-01", "2026-08-03"), billing({ rates }), filter);
  for (const filter of [[], ["acme"], ["acme/src", "orbit"]]) {
    const report = built({ acme: 100, orbit: 33.33, free: 0 }, filter);
    for (const client of report.clients) {
      assert.equal(client.cents, Math.round((client.billable * (client.rate ?? 0)) / 36), client.client);
    }
    assert.equal(report.cents, report.clients.reduce((sum, { cents = 0 }) => sum + cents, 0));
    const bare = ({ clients, rows, tracked, billable, corrected }: ReturnType<typeof built>) => ({
      tracked, billable, corrected, rows: rows.map(({ cents: _, ...row }) => row), clients: clients.map(({ cents: _, rate: __, ...row }) => row),
    });
    assert.deepEqual(bare(report), bare(built({}, filter)));
  }
  assert.equal(built({ free: 0 }).centsApart, false, "nothing to explain at a rate of zero");
  assert.equal(built({}).centsApart, false);
  assert.equal(buildReport(days, [], days_("2026-08-01"), billing({ rates: { acme: 100 } })).centsApart, false, "nor on one day");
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

test("the amounts in the CSV add up to the report, client by client", () => {
  let seed = 3;
  const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  for (let round = 0; round < 200; round += 1) {
    const dates = Array.from({ length: 28 }, (_, index) => `2026-08-${String(index + 1).padStart(2, "0")}`);
    const days = Object.fromEntries(
      dates.map((date) => [date, day(date, work("acme", 15 * random(900)), work("orbit", 15 * random(900), "app"), work("notes", 60))])
    );
    const hand = dates.slice(0, 5).map((date) => byHand(date, 60 * (random(200) - 150), "acme"));
    const rates = { acme: random(20000) / 100, orbit: round % 5 === 0 ? 0 : random(200000) / 1000 };
    const rounding = round % 2 ? "15m" : "none";
    const report = buildReport(days, hand, days_("2026-08-01", "2026-08-28"), billing({ rates, rounding }), round % 3 ? [] : ["acme", "orbit/app"]);
    const lines = reportCsv(report).trimEnd().split("\n").slice(1).map((line) => line.split(","));
    const cents = (client?: string): number =>
      lines.filter((line) => !client || line[1] === client).reduce((sum, line) => sum + Math.round(Number(line[7]) * 100), 0);
    assert.equal(cents(), report.cents);
    for (const client of report.clients) {
      assert.equal(cents(client.client), client.cents ?? 0);
    }
    lines.forEach((line, index) => {
      const own = report.rows[index]?.cents;
      assert.equal(line[7] === "", own === undefined, "no rate, no amount");
      assert.ok(Number(line[7]) >= 0 && Math.abs(Math.round(Number(line[7]) * 100) - (own ?? 0)) <= 1);
    });
  }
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

test("an amount has the decimals of its currency, and a finer rate is shown whole", () => {
  const dates = ["2026-08-01", "2026-08-02"];
  const days = Object.fromEntries(dates.map((date) => [date, day(date, work("acme", 5400))]));
  const built = (currency: string, rate: number) => buildReport(days, [], days_("2026-08-01", "2026-08-02"), billing({ currency, rates: { acme: rate } }));
  const yen = built("JPY", 5001);
  assert.deepEqual([yen.rows[0]?.cents, yen.cents, yen.centsApart], [7502, 15003, true]);
  assert.equal(money(yen.cents ?? 0, "JPY"), "\u00a515,003");
  assert.match(reportCsv(yen), /,5001,7502,JPY\n.*,5001,7501,JPY\n$/);
  const dinar = built("KWD", 12.345);
  assert.equal(dinar.cents, 37035);
  assert.match(reportCsv(dinar), /,12\.345,18\.518,KWD/);
  const fine = built("USD", 75.555);
  assert.equal(fine.cents, 22667);
  assert.match(reportCsv(fine), /,75\.555,113\.33,USD/);
  assert.equal(rateText(75.555, "USD"), "$75.555");
  assert.equal(rateText(90, "USD"), "$90.00");
  assert.equal(rateText(75.5, "not a code"), "75.50 not a code");
});

test("no rate is too odd for a report", () => {
  const days = { "2026-08-01": day("2026-08-01", work("acme", 86400)) };
  for (const rate of [1e300, Number.MAX_VALUE, Infinity, NaN, -1]) {
    assert.equal(buildReport(days, [], days_("2026-08-01"), billing({ rates: { acme: rate } })).cents, undefined, String(rate));
  }
  assert.equal(buildReport(days, [], days_("2026-08-01"), billing({ rates: { acme: 999999.99 } })).cents, 2399999976);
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
