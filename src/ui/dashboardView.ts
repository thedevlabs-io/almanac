import { correctedSeconds, correctionsIn, countedBetween } from "../core/corrections";
import { dateText, daysBetween, fullDateText, shift, spanText, WEEKDAYS, type DayKey } from "../core/day";
import { MAX_NOTE, type Correction } from "../core/extras";
import { duration, hourSpan, hourText, languageName, percent, plural, signalName, signedDuration } from "../core/format";
import { goalDays, isDayOff, streakOf } from "../core/goals";
import { ranked } from "../core/maps";
import { repoTally, treesOf, type FolderNode } from "../core/project";
import { resolveRange, type DateRange, type RangeChoice } from "../core/range";
import { dayIn, hasAnything, type Days } from "../core/record";
import { reviewOf } from "../core/review";
import type { Settings } from "../core/settings";
import { averageActiveDay, busiestDay, firstDay, peakHour, totalsFor, weekHours, workedSpan, type Totals } from "../core/stats";
import { comparison, dayColumns, heatmap, hourColumns, weekGrid } from "./charts";
import { esc, Sizes, type View } from "./html";
import {
  bar,
  button,
  byHand,
  card,
  empty,
  facts,
  header,
  note,
  rangePicker,
  shareTable,
  stats,
  tabPanel,
  tabs,
} from "./parts";

export const DASHBOARD_TABS = [
  { value: "overview", text: "Overview" },
  { value: "review", text: "Review" },
  { value: "where", text: "Where" },
  { value: "when", text: "When" },
  { value: "corrections", text: "Corrections" },
] as const;
export type DashboardTab = (typeof DASHBOARD_TABS)[number]["value"];

export interface DashboardState {
  days: Days;
  corrections: Correction[];
  settings: Settings;
  today: DayKey;
  /** Whether the data is on another machine than the person, as with VS Code in a browser. */
  elsewhere?: boolean;
  /** The id that the correction in the form will get, so that sending the form twice saves it once. */
  formId: string;
  tab: DashboardTab;
  choice: RangeChoice;
  /** A day that was clicked, shown in full. */
  day?: DayKey | undefined;
  /** The day the correction form starts with. */
  correct?: DayKey | undefined;
}

/** Everything the tabs read, worked out once. */
interface Context extends DashboardState {
  range: DateRange;
  totals: Totals;
  corrected: number;
  sizes: Sizes;
}

/** Up to two months fit as columns. Anything longer is a calendar. */
const MOST_COLUMNS = 62;

export function dashboardView(state: DashboardState): View {
  const range = resolveRange(state.choice, state.today);
  const sizes = new Sizes();
  const context: Context = {
    ...state,
    range,
    sizes,
    totals: totalsFor(state.days, range.from, range.to),
    corrected: correctedSeconds(state.corrections, range.from, range.to),
  };
  const body = {
    overview,
    review,
    where,
    when,
    corrections: correctionsTab,
  }[state.tab](context);
  return {
    body: `${header(
      "Almanac",
      state.elsewhere ? "How you work, only on the machine that runs this workspace." : "How you work, on this computer only.",
      `${button("Client report", "open", { value: "report" })}${button("Export", "open", { value: "export", tone: "plain" })}`
    )}${tabs("Dashboard", DASHBOARD_TABS, state.tab)}${rangePicker(state.choice, range, state.today)}${tabPanel(state.tab, body)}`,
    css: sizes.css,
  };
}

function overview(context: Context): string {
  const { days, corrections, settings, today, range, totals, corrected, sizes, day } = context;
  const first = firstDay(days);
  if (first === undefined && corrections.length === 0) {
    return empty(
      "Nothing is tracked yet",
      "Almanac counts while this VS Code window has focus and you are using it. The first minutes show up here within half a minute.",
      "clock",
      `${button("How it counts", "open", { value: "tour" })}${button("Import an export", "open", { value: "import" })}`
    );
  }
  const streak = streakOf(days, settings.goals, settings.streakMinMinutes, today);
  const goal = goalDays(days, corrections, settings.goals, range.from, range.to);
  const busiest = busiestDay(days, range.from, range.to);
  const long = daysBetween(range.from, range.end) >= MOST_COLUMNS;
  const yearFrom = shift(today, -363);
  const calendar = (from: DayKey, to: DayKey): string =>
    card("Every day", spanText(from, to), heatmap(days, from, to, day), "wide");
  return `${stats([
    { label: "Tracked", value: duration(totals.activeSeconds), note: [range.short, byHand(corrected)].filter(Boolean).join(", and ") },
    { label: "Average day", value: duration(averageActiveDay(totals)), note: `over ${plural(totals.activeDays, "active day")}` },
    goal
      ? { label: "Goal met", value: `${goal.met} of ${goal.of}`, note: `days with ${duration(settings.goals.dailySeconds)}` }
      : { label: "Busiest day", value: busiest ? duration(dayIn(days, busiest).activeSeconds) : "0m", note: busiest ? fullDateText(busiest) : range.short },
    { label: "Commits", value: totals.commits.toLocaleString("en"), note: range.short },
    {
      label: "Streak today",
      value: plural(streak.current, "day"),
      note: streak.needsToday > 0 ? `${duration(streak.needsToday)} more today keeps it` : `longest ${plural(streak.longest, "day")}`,
    },
  ])}
  <div class="grid">
    ${
      long
        ? calendar(range.from, range.to)
        : card(
            "Per day",
            range.short,
            dayColumns(sizes, {
              days, corrections, from: range.from, to: range.to, end: range.end, selected: day,
              goalSeconds: settings.goals.dailySeconds,
            }),
            "wide"
          )
    }
    ${long ? "" : calendar(yearFrom, today)}
    ${day ? dayCard(context, day) : ""}
    ${card("Repositories", range.short, repoTable(context, 5))}
    ${card("Languages", range.short, languageTable(context, 5))}
    ${card(
      "Counts",
      range.short,
      facts([
        ["Sessions", totals.sessions.toLocaleString("en")],
        ["Files touched, per day", totals.files.toLocaleString("en")],
        ["Saves", totals.saves.toLocaleString("en")],
        ["Edits", totals.edits.toLocaleString("en")],
      ])
    )}
    ${onRecord(days, corrections, first, today, settings)}
  </div>`;
}

function onRecord(days: Days, corrections: Correction[], first: DayKey | undefined, today: DayKey, settings: Settings): string {
  const all = totalsFor(days, first ?? today, today);
  const hand = correctedSeconds(corrections, "", today);
  return card(
    "All on record",
    first ? `since ${dateText(first)}` : "",
    `${facts([
      ["Tracked", duration(all.activeSeconds)],
      ...(hand === 0 ? [] : [["By hand", signedDuration(hand)] as [string, string]]),
      ["Active days", all.activeDays.toLocaleString("en")],
    ])}${note(`Days older than ${plural(settings.retentionDays, "day")} are deleted. See almanac.retentionDays.`)}`
  );
}

/** One day in full. The same arithmetic as a range, over one day, so the two cannot disagree. */
function dayCard({ days, corrections, sizes, settings }: Context, date: DayKey): string {
  const totals = totalsFor(days, date, date);
  const hand = correctionsIn(corrections, date, date);
  const span = workedSpan(totals.hours);
  const spanWords = span === "all day" ? "all 24 hours" : span ? `between ${hourText(span.from)} and ${hourText(span.to)}` : "";
  const marked = settings.goals.datesOff.has(date);
  const off = isDayOff(settings.goals, date);
  const actions = `<div class="actions">${button("Correct this day", "correct", { value: date })}${
    // A weekday off is a setting for every week, so a single day cannot undo it.
    off && !marked ? "" : button(marked ? "Not a day off" : "Mark as a day off", "dayOff", { value: date })
  }${button("Close", "day", { value: "", tone: "plain", icon: "close" })}</div>`;
  const known = hasAnything(dayIn(days, date));
  const body =
    !known && hand.length === 0
      ? `<p>Nothing is tracked on this day.</p>`
      : `<p class="figure"><strong>${duration(totals.activeSeconds)}</strong> ${esc(
          [spanWords, byHand(hand.reduce((sum, each) => sum + each.seconds, 0))].filter(Boolean).join(", ")
        )}</p>
        ${totals.activeSeconds > 0 ? hourColumns(sizes, totals.hours, `Time per hour on ${fullDateText(date)}`) : ""}
        <div class="split">
          ${shareTable(sizes, "Repository", ranked(repoTally(totals.projects)).map(([name, seconds]) => ({ name, seconds })), { limit: 6 })}
          ${shareTable(sizes, "Language", ranked(totals.languages).map(([key, seconds]) => ({ name: languageName(key), seconds })), { limit: 6 })}
        </div>
        ${facts([
          ["Sessions", String(totals.sessions)],
          ["Files", String(totals.files)],
          ["Saves", String(totals.saves)],
          ["Commits", String(totals.commits)],
        ])}`;
  return card(fullDateText(date), off ? "Day off" : "", `${body}${actions}`, "wide day");
}

function review(context: Context): string {
  const { days, corrections, range, sizes } = context;
  const result = reviewOf(days, corrections, range);
  const { now, then, before } = result;
  if (now.activeSeconds === 0 && then.activeSeconds === 0) {
    return empty("Nothing to compare", `No time is tracked in ${range.short}, or in ${before.label} before it.`);
  }
  const difference = now.activeSeconds - then.activeSeconds;
  const verdict =
    difference === 0
      ? "The same as before"
      : `${duration(Math.abs(difference))} ${difference > 0 ? "more" : "less"}${
          then.activeSeconds > 0 ? `, ${percent(Math.abs(difference) / then.activeSeconds)}` : ""
        }`;
  const names = { now: "Now", before: "Before" };
  const counts = (label: string, a: number, b: number): string =>
    `<tr><th scope="row">${label}</th><td class="number">${a.toLocaleString("en")}</td><td class="number muted">${b.toLocaleString(
      "en"
    )}</td><td class="number">${a === b ? "0" : `${a > b ? "+" : "-"}${Math.abs(a - b).toLocaleString("en")}`}</td></tr>`;
  return `<p class="verdict"><strong>${esc(verdict)}</strong> ${esc(
    `${range.short} against ${before.label}${range.to < range.end ? ", the same days, since this one is not over" : ""}.`
  )}</p>
  <div class="legend"><span class="stop"><span class="swatch tracked"></span>Now: ${esc(range.short)}</span><span class="stop"><span class="swatch before"></span>Before: ${esc(
    before.label
  )}</span></div>
  <div class="grid">
    ${card("In total", "", `<table class="table"><thead><tr><td></td><th scope="col" class="number">Now</th><th scope="col" class="number">Before</th><th scope="col" class="number">Change</th></tr></thead><tbody>
      <tr><th scope="row">Tracked</th><td class="number">${duration(now.activeSeconds)}</td><td class="number muted">${duration(
        then.activeSeconds
      )}</td><td class="number">${signedDuration(difference)}</td></tr>
      ${
        result.correctedNow || result.correctedThen
          ? `<tr><th scope="row">By hand</th><td class="number">${signedDuration(result.correctedNow)}</td><td class="number muted">${signedDuration(
              result.correctedThen
            )}</td><td class="number">${signedDuration(result.correctedNow - result.correctedThen)}</td></tr>`
          : ""
      }
      ${counts("Active days", now.activeDays, then.activeDays)}${counts("Sessions", now.sessions, then.sessions)}${counts("Commits", now.commits, then.commits)}
    </tbody></table>`)}
    ${card("Time of day", "", comparison(sizes, "Hours", result.dayParts, names))}
    ${card("Repositories", "", result.repos.length ? comparison(sizes, "Repository", result.repos, { ...names, limit: 8 }) : "<p>No repository time in either.</p>")}
    ${card("Languages", "", result.languages.length ? comparison(sizes, "Language", result.languages, { ...names, limit: 8, name: languageName }) : "<p>No language time in either.</p>")}
  </div>`;
}

function repoTable({ totals, sizes }: Context, limit: number): string {
  const rows = ranked(repoTally(totals.projects)).map(([name, seconds]) => ({ name, seconds }));
  return rows.length ? shareTable(sizes, "Repository", rows, { limit }) : "<p>No repository time in this range.</p>";
}

function languageTable({ totals, sizes }: Context, limit: number): string {
  const rows = ranked(totals.languages).map(([key, seconds]) => ({ name: languageName(key), seconds }));
  return rows.length ? shareTable(sizes, "Language", rows, { limit }) : "<p>No language time in this range.</p>";
}

function where(context: Context): string {
  const { totals, range, sizes, settings } = context;
  const trees = treesOf(totals.projects);
  if (trees.length === 0 && ranked(totals.languages).length === 0) {
    return empty(
      "No repositories in this range",
      settings.trackProjects
        ? `Open a folder and work in it, and it shows up here. Nothing is on record for ${range.short}.`
        : "Repository tracking is off. Turn on almanac.trackProjects to see where your time goes."
    );
  }
  const all = trees.reduce((sum, tree) => sum + tree.total, 0);
  return `${settings.trackProjects && settings.concurrentProjects ? note("Each repository is timed in its own window, so these can add up to more than the time tracked.") : ""}
  <div class="grid">
    ${card("Repositories", range.short, trees.length ? trees.map((tree) => repoTree(sizes, tree, all)).join("") : "<p>No repository time in this range.</p>")}
    ${card("Languages", range.short, languageTable(context, 20))}
  </div>`;
}

function repoTree(sizes: Sizes, tree: FolderNode, all: number): string {
  const line = `<span class="name">${esc(tree.name)}</span><span class="number">${duration(tree.total)}</span><span class="number muted">${percent(
    tree.total / all
  )}</span>${bar(sizes, tree.total / all)}`;
  if (tree.children.length === 0) {
    return `<div class="tree"><div class="line">${line}</div></div>`;
  }
  const folders = (nodes: FolderNode[]): string =>
    `<ul>${nodes
      .map(
        (node) =>
          `<li><span class="line"><span class="name">${esc(node.name)}</span><span class="number">${duration(node.total)}</span><span class="muted own">${
            node.seconds > 0 && node.children.length > 0 ? `${duration(node.seconds)} in the folder itself` : ""
          }</span></span>${node.children.length ? folders(node.children) : ""}</li>`
      )
      .join("")}</ul>`;
  const root =
    tree.seconds > 0
      ? `<li><span class="line"><span class="name muted">repository root</span><span class="number">${duration(tree.seconds)}</span><span></span></span></li>`
      : "";
  return `<details class="tree" data-key="${esc(`tree:${tree.name}`)}"><summary class="line">${line}</summary>${folders(tree.children).replace(
    /<\/ul>$/,
    `${root}</ul>`
  )}</details>`;
}

function when({ days, totals, range, sizes }: Context): string {
  if (totals.activeSeconds === 0) {
    return empty("No hours in this range", `Nothing is tracked in ${range.short}.`);
  }
  const week = weekHours(days, range.from, range.to);
  const peak = peakHour(totals.hours);
  return `${stats([
    { label: "Busiest hour", value: peak === undefined ? "None" : hourSpan(peak), note: range.short },
    {
      label: "Busiest weekday",
      value: week.busiestWeekday ? (WEEKDAYS[week.busiestWeekday.weekday] ?? "") : "None",
      note: week.busiestWeekday ? `${duration(week.busiestWeekday.average)} on average` : range.short,
    },
    { label: "Sessions", value: totals.sessions.toLocaleString("en"), note: "started after 5 minutes away" },
  ])}
  <div class="grid">
    ${card("Hour of the day", range.short, hourColumns(sizes, totals.hours, "Time per hour of the day"))}
    ${card(
      "What kept the clock running",
      range.short,
      shareTable(sizes, "Signal", ranked(totals.signals).map(([key, seconds]) => ({ name: signalName(key), seconds })))
    )}
    ${card("Weekday and hour", range.short, weekGrid(week), "wide")}
  </div>`;
}

function correctionsTab({ days, corrections, range, totals, corrected, today, correct = today, formId }: Context): string {
  const list = [...correctionsIn(corrections, range.from, range.to)].sort((a, b) => b.date.localeCompare(a.date));
  const repos = [...new Set([...Object.values(days).flatMap((day) => Object.keys(day.projects)), ...corrections.map(({ repo }) => repo)])]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const form = `<form class="correct" data-form="correct"><input type="hidden" name="id" value="${esc(formId)}">
    <div class="field"><label for="c-date">Day</label><input class="input" id="c-date" name="date" type="date" max="${today}" value="${correct}" required></div>
    <fieldset class="field"><legend>What to do</legend><div class="segmented">
      <label><input type="radio" name="direction" value="add" checked><span>Add</span></label>
      <label><input type="radio" name="direction" value="remove"><span>Remove</span></label>
    </div></fieldset>
    <fieldset class="field"><legend>Time</legend><div class="time">
      <label><input class="input" name="hours" type="number" min="0" max="24" value="0"> hours</label>
      <label><input class="input" name="minutes" type="number" min="0" max="59" value="30"> minutes</label>
    </div></fieldset>
    <div class="field"><label for="c-repo">Repository</label><input class="input" id="c-repo" name="repo" list="repos" autocomplete="off" aria-describedby="c-repo-note"><datalist id="repos">${repos
      .map((repo) => `<option value="${esc(repo)}"></option>`)
      .join("")}</datalist><p id="c-repo-note" class="hint">Leave empty for the day as a whole. Only time with a repository reaches a client report.</p></div>
    <div class="field"><label for="c-note">Note</label><input class="input" id="c-note" name="note" maxlength="${MAX_NOTE}" autocomplete="off" placeholder="Workshop, away from the desk"></div>
    <p class="problem" role="alert"></p>
    <div class="actions"><button class="button primary" type="submit">Save correction</button></div>
  </form>`;
  const table = list.length
    ? `<div class="scroll"><table class="table"><thead><tr><th scope="col">Day</th><th scope="col" class="number">Time</th><th scope="col">Repository</th><th scope="col">Note</th><td></td></tr></thead><tbody>${list
        .map(
          ({ id, date, seconds, repo, note: words }) =>
            `<tr><th scope="row">${fullDateText(date)}</th><td class="number">${signedDuration(seconds)}</td><td>${
              repo ? esc(repo) : '<span class="muted">whole day</span>'
            }</td><td class="words">${esc(words)}</td><td>${button("Delete", "deleteCorrection", {
              value: id,
              tone: "plain",
              label: `Delete ${signedDuration(seconds)} on ${fullDateText(date)}`,
            })}</td></tr>`
        )
        .join("")}</tbody></table></div>`
    : `<p>No corrections in ${esc(range.short)}.</p>`;
  return `${stats([
    { label: "Tracked", value: duration(totals.activeSeconds), note: range.short },
    { label: "By hand", value: signedDuration(corrected), note: plural(list.length, "correction") },
    { label: "Together", value: duration(countedBetween(days, corrections, range.from, range.to)), note: "what goals count" },
  ])}
  <div class="grid">
    ${card("Correct a day", "", form)}
    ${card("Corrections", range.short, `${table}${note("Tracked time is never edited. A correction is kept beside it, and goals and client reports show both.")}`)}
  </div>`;
}
