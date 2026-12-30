/**
 * Writes every screen to dist/preview, to look at in a browser.
 *
 * It is the real markup, stylesheet, script and content policy, with invented
 * data. Only what VS Code provides is made up: the class on the body, the
 * editor's colours for high contrast, and the API a webview talks to.
 *
 * Serve the repository's root and open /dist/preview/, for instance with
 * `python3 -m http.server`.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { keyOf, shift, weekdayOf, type DayKey } from "../src/core/day";
import type { Correction } from "../src/core/extras";
import type { RangeChoice } from "../src/core/range";
import { applyTick, emptyDay, type Days } from "../src/core/record";
import { cleanSettings } from "../src/core/settings";
import { emptyExtras } from "../src/core/extras";
import { exportOf, previewImport, readExport } from "../src/core/transfer";
import { dashboardView, type DashboardState, type DashboardTab } from "../src/ui/dashboardView";
import { page, type View } from "../src/ui/html";
import { importView } from "../src/ui/importView";
import { printPage } from "../src/ui/printPage";
import { reportOf, reportView, type ReportState } from "../src/ui/reportView";
import { todayView, type TodayState } from "../src/ui/todayView";

const OUT = "dist/preview";
const TODAY = process.env.PREVIEW_TODAY ?? keyOf(new Date());
const THEMES = {
  dark: "vscode-dark",
  light: "vscode-light",
  "hc-dark": "vscode-high-contrast",
  "hc-light": "vscode-high-contrast vscode-high-contrast-light",
} as const;
const HIGH_CONTRAST = {
  "hc-dark": { background: "#000000", foreground: "#ffffff", border: "#6fc3df", focus: "#f38518" },
  "hc-light": { background: "#ffffff", foreground: "#292929", border: "#0f4a85", focus: "#006bbd" },
};

/** The same numbers every time, so two previews can be compared. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}

const REPOS = [["acme-platform", "apps/web"], ["acme-platform", "services/billing"], ["acme-platform", "."], ["orbit-cli", "."], ["field-notes", "."], ["northwind-shop", "storefront"]] as const;
const LANGUAGES = ["typescript", "go", "markdown", "json", "css", "shellscript", "python"];
const KINDS = ["editor", "terminal", "editor", "debug", "tabs"] as const;

function inventedDays(): Days {
  const random = randomFrom(20260820);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
  const days: Days = {};
  for (let back = 430; back >= 0; back -= 1) {
    const date = shift(TODAY, -back);
    if (random() < (weekdayOf(date) >= 5 ? 0.75 : 0.07)) {
      continue;
    }
    let day = emptyDay(date);
    const blocks = 2 + Math.floor(random() * 6);
    for (let block = 0; block < blocks; block += 1) {
      const [repo, folder] = pick(REPOS);
      const tick = { hour: Math.floor(8 + random() * 11), language: pick(LANGUAGES), kind: pick(KINDS), project: { repo, folder } };
      day = applyTick(day, { ...tick, seconds: Math.round((900 + random() * 2700) / 15) * 15 });
    }
    days[date] = {
      ...day,
      edits: Math.round(random() * 900),
      saves: Math.round(random() * 60),
      files: 1 + Math.round(random() * 25),
      sessions: 1 + Math.round(random() * 4),
      commits: Math.round(random() * 6),
    };
  }
  return days;
}

const corrections: Correction[] = [
  { id: "preview-0001", date: shift(TODAY, -1), seconds: 5400, repo: "acme-platform", note: "Workshop at the customer, away from the desk" },
  { id: "preview-0002", date: TODAY, seconds: -900, repo: "", note: "Window left open during a call" },
  { id: "preview-0003", date: shift(TODAY, -9), seconds: 3600, repo: "orbit-cli", note: "" },
];

const configured: Record<string, unknown> = {
  "goals.dailyHours": 4,
  "goals.weeklyHours": 20,
  "goals.daysOff": ["saturday", "sunday"],
  clients: { "acme-platform": "Acme", "northwind-shop": "Northwind" },
  "report.rates": { Acme: 90, Northwind: 75.5 },
  "report.rounding": "15m",
};

const week: RangeChoice = { kind: "week", anchor: TODAY };
const written: string[] = [];

function write(name: string, screen: string, view: View): void {
  for (const [theme, bodyClass] of Object.entries(THEMES)) {
    const colours = theme in HIGH_CONTRAST ? HIGH_CONTRAST[theme as keyof typeof HIGH_CONTRAST] : undefined;
    const html = page("Almanac", screen, { css: "../../media/panel.css", script: "../../media/panel.js", origin: "'self'" }, view);
    const nonce = /nonce="([^"]+)"/.exec(html)?.[1] ?? "";
    const shim = `${
      colours
        ? `<style nonce="${nonce}">:root{--vscode-editor-background:${colours.background};--vscode-editor-foreground:${colours.foreground};--vscode-foreground:${colours.foreground};--vscode-contrastBorder:${colours.border};--vscode-focusBorder:${colours.focus}}</style>`
        : ""
    }<script nonce="${nonce}">window.sent=[];window.acquireVsCodeApi=()=>({postMessage:(message)=>window.sent.push(message)});</script>`;
    const file = `${name}.${theme}.html`;
    writeFileSync(`${OUT}/${file}`, html.replace("</head>", `${shim}</head>`).replace("<body>", `<body class="${bodyClass}">`));
    written.push(file);
  }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const full = { days: inventedDays(), corrections, settings: cleanSettings((key) => configured[key]), today: TODAY };
const none = { days: {}, corrections: [], settings: cleanSettings(() => undefined), today: TODAY };

const dashboard = (name: string, tab: DashboardTab, choice: RangeChoice, more: Partial<DashboardState> = {}): void =>
  write(`dashboard-${name}`, "dashboard", dashboardView({ ...full, tab, choice, formId: "preview-form", ...more }));
dashboard("week", "overview", week);
dashboard("month-day", "overview", { kind: "month", anchor: TODAY }, { day: shift(TODAY, -1) });
dashboard("year", "overview", { kind: "year", anchor: TODAY });
dashboard("custom", "overview", { kind: "custom", from: shift(TODAY, -40), to: shift(TODAY, -12) });
dashboard("review", "review", week);
dashboard("where", "where", { kind: "month", anchor: TODAY });
dashboard("when", "when", { kind: "year", anchor: TODAY });
dashboard("corrections", "corrections", { kind: "month", anchor: TODAY });
for (const tab of ["overview", "review", "where", "when", "corrections"] as const) {
  write(`dashboard-empty-${tab}`, "dashboard", dashboardView({ ...none, tab, choice: week, formId: "preview-form" }));
}

const report = (name: string, more: Partial<ReportState> = {}, state = full): void =>
  write(`report-${name}`, "report", reportView({ ...state, tab: "clients", choice: { kind: "month", anchor: TODAY }, filter: [], ...more }));
report("clients");
report("days", { tab: "days" });
report("filtered", { filter: ["acme-platform/apps"] });
report("empty", {}, none);

const sidebar = (name: string, state: typeof full, more: Partial<TodayState> = {}): void =>
  write(`today-${name}`, "today", todayView({
    ...state,
    choice: week,
    status: { state: "counting", reason: "Last activity: the terminal." },
    project: { repo: "acme-platform", folder: "apps/web" },
    ...more,
  }));
sidebar("counting", full);
sidebar("paused", full, { status: { state: "paused", reason: "Tracking is paused. Nothing is recorded until you resume it." } });
sidebar("empty", none, { status: { state: "stopped", reason: "Nothing has happened in this window yet." }, project: undefined });

const options = { oldest: shift(TODAY, -730), newId: () => "preview-new-id" };
const other = readExport(exportOf({ days: Object.fromEntries(Object.entries(full.days).slice(-60)), extras: { ...emptyExtras("preview-other"), corrections } }), TODAY);
const mine = { days: Object.fromEntries(Object.entries(full.days).slice(0, -30)) as Record<DayKey, Days[DayKey]>, extras: emptyExtras("preview-mine") };
write("import", "import", importView("almanac-export.json", previewImport(mine, other, options)));

const font = (name: string): string => readFileSync(`media/fonts/${name}`).toString("base64");
writeFileSync(
  `${OUT}/print.html`,
  printPage(reportOf({ ...full, tab: "clients", choice: { kind: "month", anchor: TODAY }, filter: [] }), full.settings, {
    text: font("geist.woff2"),
    mono: font("geist-mono.woff2"),
  })
);
written.push("print.html");

writeFileSync(
  `${OUT}/index.html`,
  `<!DOCTYPE html><meta charset="utf-8"><title>Almanac previews</title><ul>${written
    .map((name) => `<li><a href="${name}">${name}</a></li>`)
    .join("")}</ul>`
);
console.log(`Wrote ${written.length} pages to ${OUT}.`);
