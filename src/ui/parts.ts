import type { DayKey } from "../core/day";
import { duration, percent, signedDuration } from "../core/format";
import type { DateRange, RangeChoice, RangeKind } from "../core/range";
import type { HeatScale } from "../core/stats";
import { esc, type Sizes } from "./html";
import { icon, MARK, type IconName } from "./icons";

/** A button that sends `{ type, value }` to the extension. */
export function button(
  text: string,
  type: string,
  options: { value?: string; tone?: "primary" | "quiet" | "plain"; label?: string; icon?: IconName; disabled?: boolean } = {}
): string {
  const { value = "", tone = "quiet", label, icon: name, disabled } = options;
  return `<button type="button" class="button ${tone}" data-send="${esc(type)}" data-value="${esc(value)}"${
    label ? ` aria-label="${esc(label)}"` : ""
  }${disabled ? " disabled" : ""}>${name ? icon(name) : ""}${text ? `<span>${esc(text)}</span>` : ""}</button>`;
}

export function segmented(label: string, type: string, options: readonly { value: string; text: string }[], on: string): string {
  return `<div class="segmented" role="group" aria-label="${esc(label)}">${options
    .map(
      ({ value, text }) =>
        `<button type="button" data-send="${esc(type)}" data-value="${esc(value)}" aria-pressed="${value === on}">${esc(text)}</button>`
    )
    .join("")}</div>`;
}

export function tabs(label: string, options: readonly { value: string; text: string }[], on: string): string {
  return `<div class="tabs" role="tablist" aria-label="${esc(label)}">${options
    .map(
      ({ value, text }) =>
        `<button type="button" role="tab" id="tab-${esc(value)}" aria-controls="panel" aria-selected="${value === on}" tabindex="${
          value === on ? 0 : -1
        }" data-send="tab" data-value="${esc(value)}">${esc(text)}</button>`
    )
    .join("")}</div>`;
}

export function tabPanel(on: string, body: string): string {
  return `<div id="panel" role="tabpanel" aria-labelledby="tab-${esc(on)}">${body}</div>`;
}

const RANGE_NAMES: Record<RangeKind, string> = { week: "Week", month: "Month", year: "Year", custom: "Custom" };

/** Picks the range, steps through it, and says in words which days it covers. */
export function rangePicker(choice: RangeChoice, range: DateRange, today: DayKey): string {
  const kinds = (Object.keys(RANGE_NAMES) as RangeKind[]).map((value) => ({ value, text: RANGE_NAMES[value] }));
  const dates =
    choice.kind === "custom"
      ? `<form class="dates" data-form="range">
          <label>From <input class="input" type="date" name="from" value="${range.from}" max="${today}" required></label>
          <label>to <input class="input" type="date" name="to" value="${range.to}" max="${today}" required></label>
          <button class="button quiet" type="submit">Show</button>
        </form>`
      : "";
  return `<div class="range">
    ${segmented("Range", "range", kinds, choice.kind)}
    <div class="steps">
      ${button("", "step", { value: "-1", tone: "plain", icon: "back", label: "Earlier" })}
      ${button("", "step", { value: "1", tone: "plain", icon: "forward", label: "Later", disabled: range.end >= today })}
    </div>
    <p class="covers">${esc(range.label)}</p>
    ${dates}
  </div>`;
}

export function header(title: string, about: string, aside = ""): string {
  return `<header class="head">${MARK}<div class="titles"><h1>${esc(title)}</h1><p>${esc(about)}</p></div>${
    aside ? `<div class="aside">${aside}</div>` : ""
  }</header>`;
}

/** A titled box. `covers` says which days its figures are about, and is not optional by accident. */
export function card(title: string, covers: string, body: string, className = ""): string {
  return `<section class="card ${className}"><div class="card-head"><h2>${esc(title)}</h2>${
    covers ? `<p>${esc(covers)}</p>` : ""
  }</div>${body}</section>`;
}

export interface Stat {
  label: string;
  value: string;
  note: string;
}

export function stats(items: Stat[]): string {
  return `<dl class="stats">${items
    .map(({ label, value, note }) => `<div><dt>${esc(label)}</dt><dd class="value">${esc(value)}</dd><dd class="note">${esc(note)}</dd></div>`)
    .join("")}</dl>`;
}

export function facts(items: [string, string][]): string {
  return `<dl class="facts">${items.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>`;
}

export function bar(sizes: Sizes, share: number, className = ""): string {
  return `<span class="bar ${className}" aria-hidden="true"><span class="${sizes.percent("width", share)}"></span></span>`;
}

export function pill(text: string, tone: "accent" | "outline" = "outline"): string {
  return `<span class="pill ${tone}">${esc(text)}</span>`;
}

export function empty(title: string, body: string, name: IconName = "clock", actions = ""): string {
  return `<div class="empty"><span class="badge">${icon(name)}</span><h3>${esc(title)}</h3><p>${esc(body)}</p>${
    actions ? `<div class="actions">${actions}</div>` : ""
  }</div>`;
}

export function note(text: string): string {
  return `<p class="caveat">${esc(text)}</p>`;
}

/** Names and their time, with each one's share of the whole. The bar only repeats the share. */
export function shareTable(
  sizes: Sizes,
  heading: string,
  rows: { name: string; seconds: number }[],
  options: { limit?: number; rest?: string } = {}
): string {
  const { limit = rows.length, rest = "Everything else" } = options;
  const total = rows.reduce((sum, row) => sum + row.seconds, 0);
  const shown = rows.slice(0, limit);
  const others = rows.slice(limit).reduce((sum, row) => sum + row.seconds, 0);
  const line = (name: string, seconds: number, muted = false): string => {
    const share = total === 0 ? 0 : seconds / total;
    return `<tr${muted ? ' class="muted"' : ""}><th scope="row">${esc(name)}</th><td class="number">${duration(seconds)}</td><td class="number">${percent(share)}</td><td class="bar-cell">${bar(sizes, share)}</td></tr>`;
  };
  return `<table class="table"><thead><tr><th scope="col">${esc(heading)}</th><th scope="col" class="number">Time</th><th scope="col" class="number">Share</th><td></td></tr></thead><tbody>${shown
    .map(({ name, seconds }) => line(name, seconds))
    .join("")}${others > 0 ? line(rest, others, true) : ""}</tbody></table>`;
}

/** What each shade is worth. Shades are cut against the busiest value, so only this can say it. */
export function legend(scale: HeatScale, what: string): string {
  const stops =
    scale.busiest === 0 ? ["none"] : ["none", ...scale.bounds.map((bound) => `to ${duration(bound)}`)];
  return `<div class="legend"><span>Time per ${esc(what)}</span>${stops
    .map((text, level) => `<span class="stop"><span class="swatch" data-level="${level}"></span>${esc(text)}</span>`)
    .join("")}</div>`;
}

export function ring(share: number, label: string): string {
  const length = 2 * Math.PI * 20;
  const value = Math.round(share * 100);
  return `<span class="ring" role="progressbar" aria-label="${esc(label)}" aria-valuenow="${value}" aria-valuemin="0" aria-valuemax="100"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20"/><circle class="done" cx="24" cy="24" r="20" stroke-dasharray="${length.toFixed(
    2
  )}" stroke-dashoffset="${(length * (1 - share)).toFixed(2)}"/></svg><span>${value}%</span></span>`;
}

/** `+30m by hand`, or nothing. Said beside a figure that does not include it. */
export function byHand(seconds: number): string {
  return seconds === 0 ? "" : `${signedDuration(seconds)} by hand`;
}
