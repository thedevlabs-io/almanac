import { strict as assert } from "node:assert";
import { test } from "node:test";
import { shift } from "../src/core/day";
import { emptyExtras, type Correction } from "../src/core/extras";
import type { Days } from "../src/core/record";
import { exportOf, previewImport, readExport } from "../src/core/transfer";
import { dashboardView, DASHBOARD_TABS, type DashboardState } from "../src/ui/dashboardView";
import { esc, page, policy, Sizes, type View } from "../src/ui/html";
import { importView } from "../src/ui/importView";
import { printPage } from "../src/ui/printPage";
import { reportOf, reportView, REPORT_TABS, type ReportState } from "../src/ui/reportView";
import { todayView, type TodayState } from "../src/ui/todayView";
import { day, settingsWith } from "./helpers";

// A Wednesday.
const TODAY = "2026-12-30";
/** Somebody could name a folder, a client or a file anything. */
const EVIL = `"><img src=x onerror=alert(1)>'&`;

const work = (date: string, minutes: number, repo = EVIL) =>
  day(
    date,
    { seconds: minutes * 60, hour: 23, language: EVIL, kind: "terminal", project: { repo, folder: `apps/${EVIL}` } },
    { seconds: 60, hour: 0, language: "go", kind: "editor", project: { repo, folder: "." } }
  );
const days: Days = Object.fromEntries(
  Array.from({ length: 40 }, (_, index) => shift(TODAY, -index)).map((date, index) => [date, work(date, 10 + index * 3, index % 2 ? EVIL : "acme")])
);
const corrections: Correction[] = [
  { id: "correction-1", date: TODAY, seconds: 5400, repo: EVIL, note: EVIL },
  { id: "correction-2", date: shift(TODAY, -1), seconds: -600, repo: "", note: "" },
];
const settings = settingsWith({
  "goals.dailyHours": 4, "goals.weeklyHours": 20, "goals.daysOff": ["sunday"], clients: { acme: EVIL }, "report.rates": { [EVIL]: 90 },
  "report.currency": "<b>", concurrentProjects: true,
});
const full = { days, corrections, settings, today: TODAY };
const none = { days: {}, corrections: [], settings: settingsWith(), today: TODAY };
const month = { kind: "month", anchor: TODAY } as const;

const dashboard = (more: Partial<DashboardState> = {}): View => dashboardView({ ...full, tab: "overview", choice: month, formId: "form-id-1", ...more });
const report = (more: Partial<ReportState> = {}): View => reportView({ ...full, tab: "clients", choice: month, filter: [], ...more });
const sidebar = (more: Partial<TodayState> = {}): View =>
  todayView({ ...full, choice: month, status: { state: "counting", reason: "Last activity: a file." }, project: { repo: EVIL, folder: EVIL }, ...more });

function importScreen(): View {
  const file = readExport(exportOf({ days, extras: { ...emptyExtras("other-computer"), corrections } }), TODAY);
  return importView(EVIL, previewImport({ days: {}, extras: emptyExtras("this-computer") }, file, { oldest: "2025-01-01", newId: () => "made-up-id" }));
}

const screens: [string, View][] = [
  ...DASHBOARD_TABS.flatMap(({ value: tab }): [string, View][] => [
    [`dashboard ${tab}`, dashboard({ tab, day: TODAY })],
    [`dashboard ${tab}, a year`, dashboard({ tab, choice: { kind: "year", anchor: TODAY } })],
    [`dashboard ${tab}, custom`, dashboard({ tab, choice: { kind: "custom", from: shift(TODAY, -3), to: TODAY } })],
    [`dashboard ${tab}, empty`, dashboardView({ ...none, tab, choice: month, formId: "form-id-1" })],
  ]),
  ...REPORT_TABS.flatMap(({ value: tab }): [string, View][] => [
    [`report ${tab}`, report({ tab })],
    [`report ${tab}, filtered`, report({ tab, filter: [EVIL, "gone/src"] })],
    [`report ${tab}, empty`, reportView({ ...none, tab, choice: month, filter: [] })],
  ]),
  ["today", sidebar()],
  ["today, empty", todayView({ ...none, choice: month, status: { state: "stopped", reason: "Nothing." }, project: undefined })],
  ["import", importScreen()],
];

for (const [name, view] of screens) {
  test(`${name}: nothing typed by a person becomes markup, and no style or handler is inline`, () => {
    assert.doesNotMatch(view.body, /<img|<b>|<script/i);
    assert.doesNotMatch(view.body.replace(/"[^"]*"/g, '""'), /<[^>]*\son[a-z]+=/i);
    assert.doesNotMatch(view.body, /<[a-z][^>]*\sstyle=/i);
    assert.doesNotMatch(view.body, /undefined|NaN|\[object/);
    assert.match(view.css, /^(\.s\d+\{(width|height|bottom):\d+\.\d\d%\})*$/, "only sizes reach the stylesheet");
  });

  test(`${name}: every id is there once, and every tag that opens closes`, () => {
    const ids = [...view.body.matchAll(/\sid="([^"]*)"/g)].map(([, id]) => id);
    assert.equal(new Set(ids).size, ids.length);
    const text = view.body.replace(/"[^"]*"/g, '""');
    for (const tag of ["div", "section", "table", "tr", "td", "th", "button", "span", "details", "ul", "li", "p", "form", "dl"]) {
      const opened = text.match(new RegExp(`<${tag}[\\s>]`, "g"))?.length ?? 0;
      assert.equal(text.match(new RegExp(`</${tag}>`, "g"))?.length ?? 0, opened, tag);
    }
  });

  test(`${name}: every button has a name, and says which days it is about`, () => {
    for (const [button] of view.body.matchAll(/<button[^]*?<\/button>/g)) {
      const words = button.replace(/<svg[^]*?<\/svg>/g, "").replace(/<[^>]*>/g, "").trim();
      assert.ok(words || /aria-label="[^"]+"/.test(button), button);
    }
    if (!name.startsWith("import")) {
      assert.match(view.body, /class="covers">[^<]*20\d\d</);
    }
    assert.ok((view.body.match(/button primary/g)?.length ?? 0) <= 1, "one orange button at most");
  });
}

test("the policy lets nothing load that did not ship, and leaves no way out", () => {
  const rules = policy("https://webview.example", "abc");
  assert.match(rules, /default-src 'none'/);
  assert.doesNotMatch(rules, /unsafe|connect-src|\*|img-src|data:/);
  const html = page("Almanac", "dashboard", { css: "panel.css", script: "panel.js", origin: "https://webview.example" }, dashboard());
  const nonce = /<style nonce="([^"]+)"/.exec(html)?.[1];
  assert.ok(nonce && nonce.length >= 22);
  assert.ok(html.includes(`&#39;nonce-${nonce}&#39;`));
  assert.ok(html.includes(`<script nonce="${nonce}"`));
  const again = page("Almanac", "dashboard", { css: "a", script: "b", origin: "c" }, dashboard());
  assert.ok(!again.includes(nonce), "a nonce is used once");
});

test("a size is a number between 0 and 100, whatever goes in", () => {
  const sizes = new Sizes();
  for (const share of [Number.NaN, Infinity, -1, 2, 0.333]) {sizes.percent("width", share);}
  assert.equal(sizes.css, ".s0{width:0.00%}.s1{width:100.00%}.s2{width:33.30%}");
});

test("escaping covers text and quoted attributes", () => {
  assert.equal(esc(`<a b="c" d='e'>&`), "&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;");
});

test("a calendar shows every day, seven to a week, and says what it is worth", () => {
  const { body } = dashboard({ choice: { kind: "year", anchor: TODAY } });
  const squares = /<div class="squares"[^>]*>([^]*?)<\/div>/.exec(body)?.[1] ?? "";
  const cells = squares.match(/<button|<span><\/span>/g) ?? [];
  assert.equal(squares.match(/<button/g)?.length, 364, "empty days are squares too");
  assert.equal(cells.length % 7, 3, "it ends on a Wednesday");
  assert.match(squares, /data-level="0"[^>]*Nothing tracked/);
  assert.match(body, /Time per day<\/span>.*none.*to \d+/, "the legend names real durations");
});

test("a month name that has no room is left out rather than run into the next", () => {
  const { body } = dashboard({ choice: { kind: "custom", from: "2026-08-28", to: "2026-12-30" } });
  const months = [...(/<div class="months"[^>]*>([^]*?)<\/div>/.exec(body)?.[1] ?? "").matchAll(/<span>([^<]*)<\/span>/g)].map(([, name]) => name);
  assert.deepEqual(months.filter(Boolean), ["Sep", "Oct", "Nov", "Dec"], "three days of August are too narrow");
});

test("time by hand is told apart wherever it is counted", () => {
  assert.match(dashboard().body, /and \+1h 20m by hand/);
  assert.match(dashboard().body, /Added by hand/);
  assert.match(dashboard({ tab: "corrections" }).body, /By hand[^]*Together/);
  assert.match(sidebar().body, /tracked, and \+1h 30m by hand/);
  assert.match(report().body, /By hand/);
  assert.match(report().body, /-10m by hand has no repository/);
});

test("an open day uses the same figures as the range it is in", () => {
  const body = dashboard({ choice: { kind: "custom", from: TODAY, to: TODAY }, day: TODAY }).body;
  assert.equal(body.match(/<strong>11m<\/strong>|class="value">11m</g)?.length, 3, "stat, average and day card");
  assert.match(body, /between 23:00 and 01:00/, "a night over midnight is one stretch");
  assert.match(dashboard({ day: "2025-01-01" }).body, /Nothing is tracked on this day/);
});

test("both screens say when repository time is counted per window", () => {
  assert.match(dashboard({ tab: "where" }).body, /timed in its own window/);
  assert.match(report().body, /timed in its own window/);
  const off = { ...settings, concurrentProjects: false };
  assert.doesNotMatch(dashboard({ tab: "where", settings: off }).body, /timed in its own window/);
  assert.doesNotMatch(report({ settings: off }).body, /timed in its own window/);
});

test("a choice with no time in the range stays in the list, so it can be taken back", () => {
  const { body } = report({ filter: ["gone/src"] });
  assert.match(body, /value="gone\/src" checked/);
  assert.match(body, /Nothing you chose has time/);
});

test("the printed report loads nothing, and holds what the screen does", () => {
  const state: ReportState = { ...full, tab: "clients", choice: month, filter: [] };
  const html = printPage(reportOf(state), settings, { text: "AAAA", mono: "BBBB" });
  assert.match(html, /default-src 'none'; style-src 'unsafe-inline'; font-src data:/);
  assert.doesNotMatch(html, /<script|<img|<b>|<link|https?:/i);
  assert.match(html, /December 2026 so far, 1 to 30 Dec 2026/);
  assert.match(html, /has no repository/);
});

test("where the days add up to other cents than the amount, the days say so", () => {
  const three = Object.fromEntries([0, 1, 2].map((back) => shift(TODAY, -back)).map((date) => [date, day(date, { seconds: 1000, hour: 9, project: { repo: "acme", folder: "." } })]));
  const state = (rate: number): ReportState => ({
    days: three, corrections: [], settings: settingsWith({ "report.rates": { acme: rate } }), today: TODAY, tab: "days", choice: month, filter: [],
  });
  const print = (rate: number): string => printPage(reportOf(state(rate)), state(rate).settings, { text: "", mono: "" });
  const words = /Each day is rounded by itself/;
  assert.match(reportView(state(100)).body, words);
  assert.doesNotMatch(reportView({ ...state(100), tab: "clients" }).body, words);
  assert.match(print(100), words);
  assert.match(print(100), /worked out from the exact time/, "0.83 hours at 100 is not 83.33");
  for (const text of [reportView(state(36)).body, reportView(state(0)).body, print(0)]) {
    assert.doesNotMatch(text, words);
    assert.doesNotMatch(text, /exact time/);
  }
});

test("where VS Code runs elsewhere, no screen says that the data is on this computer", () => {
  assert.match(dashboard().body, /on this computer only/);
  assert.match(dashboard({ elsewhere: true }).body, /only on the machine that runs this workspace/);
  const options = { oldest: "2025-01-01", newId: () => "made-up-id" };
  const file = readExport(exportOf({ days: { [TODAY]: day(TODAY, 30) }, extras: emptyExtras("other-computer") }), TODAY);
  const html = importView("x", previewImport({ days, extras: emptyExtras("this-computer") }, file, options)).body;
  assert.match(html, /from somewhere else/);
  for (const text of [html, dashboard({ elsewhere: true }).body]) {
    assert.doesNotMatch(text, /computer/);
  }
});

test("a file that only changes corrections can be merged", () => {
  const options = { oldest: "2025-01-01", newId: () => "made-up-id" };
  const one: Correction = { id: "correction-9", date: TODAY, seconds: 600, repo: "", note: "" };
  const here = { days, extras: { ...emptyExtras("this-computer"), corrections: [one] } };
  const file = readExport(exportOf({ days, extras: { ...emptyExtras("this-computer"), deleted: [one.id] } }), TODAY);
  const { body } = importView("x", previewImport(here, file, options));
  assert.match(body, /Corrections it deletes<\/dt><dd>1/);
  assert.doesNotMatch(body, /disabled/);
});

test("a weekday off has no button that could not undo it", () => {
  const off = settingsWith({ "goals.dailyHours": 4, "goals.daysOff": ["wednesday"] });
  const marked = settingsWith({ "goals.dailyHours": 4, "goals.datesOff": [TODAY] });
  const open = (with_: typeof off): string => dashboardView({ ...full, settings: with_, tab: "overview", choice: month, formId: "form-id-1", day: TODAY }).body;
  const side = (with_: typeof off): string => sidebar({ settings: with_ }).body;
  for (const html of [open(off), side(off)]) {assert.doesNotMatch(html, /data-send="dayOff"/);}
  for (const html of [open(marked), side(marked)]) {assert.match(html, /Not a day off/);}
});

test("the hours of a week can be read as a table too", () => {
  assert.match(dashboard({ tab: "when" }).body, /<summary>Show as a table[^]*23:00/);
});

test("an import says when it had to work out whose file it is", () => {
  const options = { oldest: "2025-01-01", newId: () => "made-up-id" };
  const here = { days, extras: emptyExtras("this-computer") };
  const text = (value: object): string => importView("x", previewImport(here, readExport(JSON.stringify({ version: 2, ...value }), TODAY), options)).body;
  const longer = { ...days[TODAY], activeSeconds: 700 };
  assert.match(text({ days: { ...days, [TODAY]: longer } }), /Its days match the ones here/);
  assert.match(text({ days: { [TODAY]: day(TODAY, { seconds: 900, hour: 5 }) } }), /do not match the ones here/);
  assert.doesNotMatch(text({ days: { ...days, [TODAY]: longer }, almanac: { id: "this-computer" } }), /does not say which/);
});

test("the goal line leaves room for its label under the top of the chart", () => {
  const { css } = dashboardView({ ...full, days: { [TODAY]: day(TODAY, 30) }, corrections: [], tab: "overview", choice: { kind: "week" }, formId: "form-id-1" });
  const [, at] = /bottom:([\d.]+)%/.exec(css) ?? [];
  assert.ok(Number(at) > 0 && Number(at) < 88, `${at}`);
});
