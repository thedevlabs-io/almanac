import { countedSeconds } from "../core/corrections";
import {
  daysIn,
  fullDateText,
  MONTHS,
  shift,
  spanText,
  startOfWeek,
  WEEKDAYS,
  weekdayOf,
  type DayKey,
} from "../core/day";
import type { Correction } from "../core/extras";
import { duration, hourSpan, hourText, languageName, signedDuration } from "../core/format";
import { ranked, sumOf } from "../core/maps";
import { repoTally } from "../core/project";
import { dayIn, type Days } from "../core/record";
import type { Change } from "../core/review";
import { levelOf, scaleFor, type WeekHours } from "../core/stats";
import { esc, type Sizes } from "./html";
import { bar, legend } from "./parts";

/** The top of an axis: a whole number of hours that halves cleanly. */
function axisTop(seconds: number): number {
  const hours = seconds / 3600;
  const top = [1, 2, 4, 6, 8, 10, 12, 16, 20, 24].find((each) => hours <= each) ?? Math.ceil(hours / 10) * 10;
  return top * 3600;
}

function axis(top: number): string {
  return `<div class="axis" aria-hidden="true"><span>${duration(top)}</span><span>${duration(top / 2)}</span><span>0</span></div>`;
}

function asTable(columns: string[], rows: string[][]): string {
  return `<details class="as-table"><summary>Show as a table</summary><div class="scroll"><table class="table"><thead><tr>${columns
    .map((column, index) => `<th scope="col"${index ? ' class="number"' : ""}>${esc(column)}</th>`)
    .join("")}</tr></thead><tbody>${rows
    .map(
      ([first = "", ...rest]) =>
        `<tr><th scope="row">${esc(first)}</th>${rest.map((cell) => `<td class="number">${esc(cell)}</td>`).join("")}</tr>`
    )
    .join("")}</tbody></table></div></details>`;
}

export interface DayChart {
  days: Days;
  corrections: Correction[];
  from: DayKey;
  to: DayKey;
  /** Days up to here get a place on the chart, so a week that is not over still has seven. */
  end: DayKey;
  goalSeconds: number;
  selected?: DayKey | undefined;
}

/**
 * One column per day. Time added by hand stands on top in its own pattern, and
 * time taken away has no height to show, so the tooltip and the table say it.
 */
export function dayColumns(sizes: Sizes, chart: DayChart): string {
  const { days, corrections, goalSeconds } = chart;
  const dates = daysIn(chart.from, chart.end);
  const parts = dates.map((date) => {
    const tracked = dayIn(days, date).activeSeconds;
    const counted = countedSeconds(days, corrections, date);
    const corrected = sumOf(corrections.filter((each) => each.date === date).map(({ seconds }) => seconds));
    return { date, tracked, corrected, added: Math.max(0, counted - tracked) };
  });
  // The goal's label stands on its line, so there is room for it under the top.
  const top = axisTop(Math.max(goalSeconds * 1.15, ...parts.map(({ tracked, added }) => tracked + added)));
  const few = dates.length <= 7;
  const columns = parts
    .map(({ date, tracked, corrected, added }, index) => {
      const said = `${duration(tracked)} tracked${corrected ? `, ${signedDuration(corrected)} by hand` : ""}`;
      const name = few ? `${WEEKDAYS[weekdayOf(date)]} ${Number(date.slice(8))}` : String(Number(date.slice(8)));
      const quiet = !few && dates.length > 12 && index % 5 !== 0;
      return `<button type="button" class="column${date === chart.selected ? " on" : ""}" data-send="day" data-value="${date}" data-tip="${esc(
        `${duration(tracked + Math.min(0, corrected) + added)}\n${fullDateText(date)}\n${said}`
      )}" aria-label="${esc(`${fullDateText(date)}: ${said}`)}"${date > chart.to ? " disabled" : ""}><span class="plot">${
        added > 0 ? `<span class="hand ${sizes.percent("height", added / top)}"></span>` : ""
      }${tracked > 0 ? `<span class="fill ${sizes.percent("height", tracked / top)}"></span>` : ""}</span><span class="name${
        quiet ? " quiet" : ""
      }">${name}</span></button>`;
    })
    .join("");
  const goal =
    goalSeconds > 0
      ? `<span class="goal-layer"><span class="goal-line ${sizes.percent("bottom", goalSeconds / top)}"><span>Goal ${duration(goalSeconds)}</span></span></span>`
      : "";
  const key = parts.some(({ added }) => added > 0)
    ? `<div class="legend"><span class="stop"><span class="swatch tracked"></span>Tracked</span><span class="stop"><span class="swatch hand"></span>Added by hand</span></div>`
    : "";
  return `<div class="columns${few ? "" : " many"}">${axis(top)}<div class="area" data-roving="1" role="group" aria-label="Time per day">${goal}${columns}</div></div>${key}${asTable(
    ["Day", "Tracked", "By hand"],
    parts
      .filter(({ date }) => date <= chart.to)
      .map(({ date, tracked, corrected }) => [fullDateText(date), duration(tracked), signedDuration(corrected)])
  )}`;
}

/** A label narrower than this many weeks runs into the next one. */
const MIN_LABEL_WEEKS = 3;

/** The month above the week it starts in, or nothing where two names would run together. */
function monthLabels(dates: DayKey[]): string[] {
  const labels = Array.from({ length: Math.ceil(dates.length / 7) }, () => "");
  const starts = dates
    .map((date, index) => ({ month: date.slice(0, 7), week: Math.floor(index / 7) }))
    .filter(({ month }, index, all) => month !== "" && month !== all[index - 1]?.month);
  starts.forEach(({ month, week }, index) => {
    if ((starts[index + 1]?.week ?? labels.length) - week >= MIN_LABEL_WEEKS) {
      labels[week] = MONTHS[Number(month.slice(5)) - 1] ?? "";
    }
  });
  return labels;
}

/** A square per day, a column per week. The first and last weeks are filled up with blanks. */
export function heatmap(days: Days, from: DayKey, to: DayKey, selected?: DayKey): string {
  const first = startOfWeek(from);
  const dates = daysIn(first, to);
  const scale = scaleFor(daysIn(from, to).map((date) => dayIn(days, date).activeSeconds));
  const weeks = Math.ceil(dates.length / 7);
  const squares = dates.map((date) =>
    date < from
      ? "<span></span>"
      : `<button type="button" class="square${date === selected ? " on" : ""}" data-level="${levelOf(
          dayIn(days, date).activeSeconds,
          scale
        )}" data-send="day" data-value="${date}" ${dayTip(days, date)}></button>`
  );
  const months = monthLabels(dates.map((date) => (date < from ? "" : date)));
  const perWeek = Array.from({ length: weeks }, (_, week) => {
    const monday = shift(first, week * 7);
    const start = monday < from ? from : monday;
    const sunday = shift(monday, 6);
    const end = sunday > to ? to : sunday;
    const values = daysIn(start, end).map((date) => dayIn(days, date).activeSeconds);
    return [spanText(start, end), duration(sumOf(values)), String(values.filter((value) => value > 0).length)];
  });
  return `<div class="heat"><div class="weekdays" aria-hidden="true">${WEEKDAYS.map((name, row) =>
    row % 2 === 0 && row < 6 ? `<span>${name}</span>` : "<span></span>"
  ).join("")}</div><div class="scroll" data-end><div class="months" aria-hidden="true">${months
    .map((name) => `<span>${name}</span>`)
    .join("")}</div><div class="squares" data-roving="7" role="group" aria-label="Time per day, ${esc(
    spanText(from, to)
  )}">${squares.join("")}</div></div></div>${legend(scale, "day")}${asTable(["Week", "Tracked", "Active days"], perWeek)}`;
}

/** What a square is worth, with where most of it went, so finding a day needs no clicks. */
function dayTip(days: Days, date: DayKey): string {
  const day = dayIn(days, date);
  const repo = ranked(repoTally(day.projects))[0]?.[0];
  const language = ranked(day.languages)[0]?.[0];
  const most = [repo, language && languageName(language)].filter(Boolean).join(", ");
  const time = day.activeSeconds > 0 ? duration(day.activeSeconds) : "Nothing tracked";
  return `data-tip="${esc(`${time}\n${fullDateText(date)}${most ? `\nMostly ${most}` : ""}`)}" aria-label="${esc(
    `${fullDateText(date)}: ${time}${most ? `, mostly ${most}` : ""}`
  )}"`;
}

/** 24 columns, against the busiest hour. */
export function hourColumns(sizes: Sizes, hours: number[], label: string): string {
  const top = axisTop(Math.max(...hours));
  return `<div class="columns many">${axis(top)}<div class="area" role="group" aria-label="${esc(label)}">${hours
    .map(
      (seconds, hour) =>
        `<span class="column" data-tip="${esc(`${duration(seconds)}\n${hourSpan(hour)}`)}"><span class="plot">${
          seconds > 0 ? `<span class="fill ${sizes.percent("height", seconds / top)}"></span>` : ""
        }</span><span class="name${hour % 6 ? " quiet" : ""}">${String(hour).padStart(2, "0")}</span></span>`
    )
    .join("")}</div></div>${asTable(
    ["Hour", "Time"],
    hours.map((seconds, hour): [string, number] => [hourSpan(hour), seconds]).filter(([, seconds]) => seconds > 0).map(
      ([name, seconds]) => [name, duration(seconds)]
    )
  )}`;
}

/** Seven rows of 24. Shaded against its own busiest hour, and with its own legend for that reason. */
export function weekGrid({ rows }: WeekHours): string {
  const scale = scaleFor(rows.flat());
  return `<div class="scroll"><table class="week-grid"><thead><tr><td></td>${Array.from({ length: 24 }, (_, hour) =>
    hour % 6 === 0 ? `<th scope="colgroup" colspan="6">${hourText(hour)}</th>` : ""
  ).join("")}<th scope="col" class="number">Total</th></tr></thead><tbody>${rows
    .map(
      (row, weekday) =>
        `<tr><th scope="row">${WEEKDAYS[weekday]}</th>${row
          .map(
            (seconds, hour) =>
              `<td><span class="square" data-level="${levelOf(seconds, scale)}" data-tip="${esc(
                `${seconds > 0 ? duration(seconds) : "Nothing tracked"}\n${WEEKDAYS[weekday]}, ${hourSpan(hour)}`
              )}"></span></td>`
          )
          .join("")}<td class="number">${duration(sumOf(row))}</td></tr>`
    )
    .join("")}</tbody></table></div>${legend(scale, "hour")}${asTable(
    ["Hour", ...WEEKDAYS],
    Array.from({ length: 24 }, (_, hour) => hour)
      .filter((hour) => rows.some((row) => (row[hour] ?? 0) > 0))
      .map((hour) => [hourSpan(hour), ...rows.map((row) => duration(row[hour] ?? 0))])
  )}`;
}

/** Two bars per name, this range above the one before it, on one scale. */
export function comparison(
  sizes: Sizes,
  heading: string,
  changes: Change[],
  options: { name?: (key: string) => string; limit?: number; now: string; before: string }
): string {
  const { name = (key: string) => key, limit = changes.length, now, before } = options;
  const top = Math.max(1, ...changes.flatMap((change) => [change.now, change.before]));
  const rest = changes.length - limit;
  return `<div class="scroll"><table class="table compare"><thead><tr><th scope="col">${esc(heading)}</th><td></td><th scope="col" class="number">${esc(
    now
  )}</th><th scope="col" class="number">${esc(before)}</th><th scope="col" class="number">Change</th></tr></thead><tbody>${changes
    .slice(0, limit)
    .map(
      (change) =>
        `<tr><th scope="row">${esc(name(change.key))}</th><td class="bar-cell">${bar(sizes, change.now / top)}${bar(
          sizes,
          change.before / top,
          "before"
        )}</td><td class="number">${duration(change.now)}</td><td class="number muted">${duration(change.before)}</td><td class="number">${signedDuration(
          change.now - change.before
        )}</td></tr>`
    )
    .join("")}</tbody></table></div>${rest > 0 ? `<p class="caveat">And ${rest} more with less time.</p>` : ""}`;
}
