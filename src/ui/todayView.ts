import { correctedSeconds, countedSeconds } from "../core/corrections";
import { fullDateText, type DayKey } from "../core/day";
import type { Correction } from "../core/extras";
import { duration, plural } from "../core/format";
import { dailyProgress, isDayOff, streakOf, weeklyProgress, type Progress } from "../core/goals";
import { own, ranked } from "../core/maps";
import type { Explanation } from "../core/presence";
import { REPO_ROOT, repoTally, type ProjectRef } from "../core/project";
import { resolveRange, type RangeChoice } from "../core/range";
import { dayIn, type Days } from "../core/record";
import type { Settings } from "../core/settings";
import { totalsFor } from "../core/stats";
import { esc, Sizes, type View } from "./html";
import { bar, button, byHand, note, pill, rangePicker, ring, shareTable } from "./parts";

export interface TodayState {
  days: Days;
  corrections: Correction[];
  settings: Settings;
  today: DayKey;
  choice: RangeChoice;
  status: Explanation;
  project: ProjectRef | undefined;
}

const STATE_WORDS = { counting: "Counting", stopped: "Stopped", paused: "Paused" } as const;

/** The sidebar. Written for a column 200 pixels wide. */
export function todayView(state: TodayState): View {
  const { days, corrections, settings, today, choice, status, project } = state;
  const sizes = new Sizes();
  const day = dayIn(days, today);
  const hand = correctedSeconds(corrections, today, today);
  const streak = streakOf(days, settings.goals, settings.streakMinMinutes, today);
  const range = resolveRange(choice, today);
  const totals = totalsFor(days, range.from, range.to);
  const rangeHand = correctedSeconds(corrections, range.from, range.to);
  const repos = ranked(repoTally(totals.projects)).map(([name, seconds]) => ({ name, seconds }));
  const here = project && own(day.projects, project.repo)?.seconds;

  const body = `<section class="block">
    <h2>Today, ${fullDateText(today)}</h2>
    <p class="figure big"><strong>${duration(day.activeSeconds)}</strong> ${hand ? `<span>tracked, and ${esc(byHand(hand))}</span>` : ""}</p>
    <div class="clock ${status.state}">
      <p>${pill(STATE_WORDS[status.state], status.state === "counting" ? "accent" : "outline")}</p>
      <p>${esc(status.reason)}</p>
    </div>
    <div class="actions">${
      status.state === "paused"
        ? button("Resume", "open", { value: "resume", tone: "primary" })
        : button("Pause", "open", { value: "pause" })
    }${button("Dashboard", "open", { value: "open" })}${button("Report", "open", { value: "report" })}</div>
  </section>
  <section class="block">
    <h2>This window</h2>
    ${
      project
        ? `<p class="repo"><strong>${esc(project.repo)}</strong>${
            project.folder === REPO_ROOT ? "" : ` <span class="muted">${esc(project.folder)}</span>`
          }</p><p class="muted">${duration(here ?? 0)} in this repository today</p>`
        : `<p class="muted">${
            settings.trackProjects ? "No folder is open, so time here has no repository." : "Repository tracking is off."
          }</p>`
    }
  </section>
  <section class="block">
    <h2>Goals</h2>
    ${goals(state, sizes)}
    <p class="muted">${
      streak.current > 0
        ? `Streak of ${plural(streak.current, "day")}${
            streak.needsToday > 0 ? `. ${duration(streak.needsToday)} more today keeps it` : ""
          }.`
        : `A streak starts with a day of ${plural(settings.streakMinMinutes, "minute")}.`
    }</p>
  </section>
  <section class="block">
    <h2>Over time</h2>
    ${rangePicker(choice, range, today)}
    <p class="figure"><strong>${duration(totals.activeSeconds)}</strong> <span>${esc(
      ["tracked", rangeHand ? `and ${byHand(rangeHand)}` : "", `on ${plural(totals.activeDays, "day")}`].filter(Boolean).join(" ")
    )}</span></p>
    ${repos.length ? shareTable(sizes, "Repository", repos, { limit: 5 }) : note("No repository time in this range.")}
  </section>`;
  return { body, css: sizes.css };
}

function goals({ days, corrections, settings, today }: TodayState, sizes: Sizes): string {
  const { goals: goal } = settings;
  if (goal.dailySeconds <= 0 && goal.weeklySeconds <= 0) {
    return `<p class="muted">Set a target for a day or a week, and choose your days off.</p><div class="actions">${button(
      "Set goals",
      "open",
      { value: "setGoals", tone: "primary" }
    )}</div>`;
  }
  const off = isDayOff(goal, today);
  const daily = dailyProgress(days, corrections, goal, today);
  const weekly = weeklyProgress(days, corrections, goal, today);
  const left = (progress: Progress): string => (progress.met ? "Done" : `${duration(progress.left)} left`);
  return `${
    daily
      ? `<div class="goal">${ring(daily.share, "Goal for today")}<div><p><strong>${duration(daily.seconds)}</strong> of ${duration(
          daily.target
        )} today</p><p class="muted">${left(daily)}</p></div></div>`
      : ""
  }${
    off
      ? `<p>Day off. ${
          goal.dailySeconds > 0 ? "There is no goal today, and" : "Today"
        } ${goal.dailySeconds > 0 ? "the streak is safe" : "cannot break the streak"}${
          countedSeconds(days, corrections, today) > 0 ? ". What you do still counts" : ""
        }.</p>`
      : ""
  }${
    weekly
      ? `<div class="week"><p><strong>${duration(weekly.seconds)}</strong> of ${duration(weekly.target)} this week, Monday to Sunday</p>${bar(
          sizes,
          weekly.share
        )}<p class="muted">${left(weekly)}</p></div>`
      : ""
  }<div class="actions">${button("Change goals", "open", { value: "setGoals", tone: "plain" })}${
    // A weekday off is a setting for every week, so today alone cannot undo it.
    off && !goal.datesOff.has(today)
      ? ""
      : button(off ? "Not a day off" : "Take today off", "dayOff", { value: today, tone: "plain" })
  }</div>`;
}
