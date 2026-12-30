import { fullDateText, type DayKey } from "../core/day";
import type { Correction } from "../core/extras";
import { duration, money, plural, rateText, signedDuration } from "../core/format";
import { resolveRange, type RangeChoice } from "../core/range";
import type { Days } from "../core/record";
import { buildReport, filterOptions, type Report, type Rounding } from "../core/report";
import type { Settings } from "../core/settings";
import { esc, type View } from "./html";
import { button, card, empty, header, note, rangePicker, stats, tabPanel, tabs } from "./parts";

export const REPORT_TABS = [
  { value: "clients", text: "By client" },
  { value: "days", text: "Day by day" },
] as const;
export type ReportTab = (typeof REPORT_TABS)[number]["value"];

export interface ReportState {
  days: Days;
  corrections: Correction[];
  settings: Settings;
  today: DayKey;
  tab: ReportTab;
  choice: RangeChoice;
  /** Repositories and folders to report on. Empty for all of them. */
  filter: readonly string[];
}

export const ROUNDING_WORDS: Record<Rounding, string> = {
  none: "not rounded",
  "15m": "each day rounded up to 15 minutes",
  "30m": "each day rounded up to 30 minutes",
  "1h": "each day rounded up to the hour",
};

export function reportOf(state: ReportState): Report {
  return buildReport(
    state.days,
    state.corrections,
    resolveRange(state.choice, state.today),
    state.settings.billing,
    state.filter
  );
}

export function reportView(state: ReportState): View {
  const report = reportOf(state);
  const { range } = report;
  const nothing = report.rows.length === 0;
  const body = nothing
    ? empty(
        "Nothing to report",
        state.filter.length > 0
          ? `Nothing you chose has time in ${range.short}. Clear the choice to see everything.`
          : state.settings.trackProjects
            ? `No repository has time in ${range.short}.`
            : "Repository tracking is off, so there is nothing to divide between clients. Turn on almanac.trackProjects.",
        "file"
      )
    : `${caveats(report, state.settings)}${state.tab === "clients" ? clientsTable(report) : daysTable(report)}`;
  return {
    body: `${header(
      "Client report",
      "Time per client, ready to bill.",
      `${button("Save as CSV", "exportCsv", { tone: "primary", disabled: nothing })}${button("Save to print", "exportPrint", { disabled: nothing })}`
    )}
    ${rangePicker(state.choice, range, state.today)}
    ${filterBox(state)}
    ${stats([
      {
        label: "Amount",
        value: report.cents === undefined ? "No rates" : money(report.cents, report.currency),
        note: report.cents === undefined ? "set an hourly rate below" : report.unrated.length ? `without ${plural(report.unrated.length, "client")}` : range.short,
      },
      { label: "Billable", value: duration(report.billable), note: ROUNDING_WORDS[report.rounding] },
      { label: "Tracked", value: duration(report.tracked), note: range.short },
      { label: "By hand", value: signedDuration(report.corrected), note: range.short },
    ])}
    ${tabs("Report", REPORT_TABS, state.tab)}${tabPanel(state.tab, body)}`,
    css: "",
  };
}

/** What a reader has to know before they send this to anyone. */
export function caveatTexts(report: Report, settings: Settings): string[] {
  return [
    ...(report.filter.length > 0 ? [`This covers only ${report.filter.join(", ")}.`] : []),
    ...(report.unrated.length > 0 && report.cents !== undefined
      ? [`The amount leaves out ${report.unrated.join(", ")}, which ${report.unrated.length === 1 ? "has" : "have"} no rate.`]
      : []),
    ...(report.unassigned !== 0
      ? [`${signedDuration(report.unassigned)} by hand has no repository, so it belongs to no client and is not in here.`]
      : []),
    ...(report.leftOut !== 0
      ? [`${signedDuration(report.leftOut)} by hand is for a whole repository, so a report on its folders leaves it out.`]
      : []),
    ...(settings.trackProjects && settings.concurrentProjects
      ? ["Each repository is timed in its own window, so two clients can both have the same hour."]
      : []),
  ];
}

/** Said beside the days, and only when somebody who adds them up would find another amount. */
export const CENTS_APART =
  "Each day is rounded by itself. A client's amount is all of its billable time at its rate, rounded once, so the days can add up to a little more or less.";

function caveats(report: Report, settings: Settings): string {
  return caveatTexts(report, settings).map(note).join("");
}

function filterBox(state: ReportState): string {
  const options = filterOptions(state.days, state.corrections, resolveRange(state.choice, state.today));
  // A choice that has no time in this range stays in the list, or it could not be taken back.
  const missing = state.filter.filter((key) => !options.some((option) => option.key === key));
  const all = [...options, ...missing.map((key) => ({ key, label: key, depth: 0, seconds: 0 }))];
  if (all.length === 0) {
    return "";
  }
  const said = state.filter.length === 0 ? "All repositories" : `${plural(state.filter.length, "choice")} of ${all.length}`;
  return `<details class="filter" data-key="filter"><summary><span>Repositories and folders</span><span class="muted">${said}</span></summary>
    <div class="options" role="group" aria-label="Repositories and folders">${all
      .map(
        ({ key, label, depth, seconds }) =>
          `<label class="depth-${Math.min(depth, 5)}"><input type="checkbox" data-check="filter" value="${esc(key)}"${
            state.filter.includes(key) ? " checked" : ""
          }><span>${esc(label)}</span><span class="number muted">${duration(seconds)}</span></label>`
      )
      .join("")}</div>
    <div class="actions">${button("Clear", "clearFilter", { tone: "plain", disabled: state.filter.length === 0 })}</div>
  </details>`;
}

function clientsTable(report: Report): string {
  const rows = report.clients
    .map((client) => {
      const rate =
        client.rate === undefined
          ? button("Set rate", "rate", { value: client.client, tone: "plain", label: `Set the rate for ${client.client}` })
          : button(rateText(client.rate, report.currency), "rate", {
              value: client.client,
              tone: "plain",
              label: `Change the rate for ${client.client}, now ${rateText(client.rate, report.currency)} an hour`,
            });
      return `<tr><th scope="row">${esc(client.client)}<span class="muted sub">${esc(client.repos.join(", "))}</span></th><td class="number">${
        client.days
      }</td><td class="number">${duration(client.tracked)}</td><td class="number">${signedDuration(client.corrected)}</td><td class="number">${duration(
        client.billable
      )}</td><td class="number">${rate}</td><td class="number">${
        client.cents === undefined ? '<span class="muted">none</span>' : `${esc(money(client.cents, report.currency))}`
      }</td></tr>`;
    })
    .join("");
  return card(
    "Clients",
    report.range.short,
    `<div class="scroll"><table class="table"><thead><tr><th scope="col">Client</th><th scope="col" class="number">Days</th><th scope="col" class="number">Tracked</th><th scope="col" class="number">By hand</th><th scope="col" class="number">Billable</th><th scope="col" class="number">Hourly rate</th><th scope="col" class="number">Amount</th></tr></thead><tbody>${rows}</tbody></table></div>${note(
      "A repository without a client is listed under its own name. Set one with Almanac: Set the client for this repository."
    )}`
  );
}

function daysTable(report: Report): string {
  return card(
    "Days",
    report.range.short,
    `<div class="scroll"><table class="table"><thead><tr><th scope="col">Day</th><th scope="col">Client</th><th scope="col">Repositories</th><th scope="col" class="number">Tracked</th><th scope="col" class="number">By hand</th><th scope="col" class="number">Billable</th><th scope="col" class="number">Amount</th></tr></thead><tbody>${report.rows
      .map(
        (row) =>
          `<tr><th scope="row">${fullDateText(row.date)}</th><td class="words">${esc(row.client)}</td><td class="words muted">${esc(
            row.repos.join(", ")
          )}</td><td class="number">${duration(row.tracked)}</td><td class="number">${signedDuration(row.corrected)}</td><td class="number">${duration(
            row.billable
          )}</td><td class="number">${row.cents === undefined ? "" : esc(money(row.cents, report.currency))}</td></tr>`
      )
      .join("")}</tbody></table></div>${report.centsApart ? note(CENTS_APART) : ""}`
  );
}
