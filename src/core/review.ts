import { correctedSeconds } from "./corrections";
import type { DayKey } from "./day";
import type { Correction } from "./extras";
import { own, sumOf, type Tally } from "./maps";
import { repoTally } from "./project";
import { rangeBefore, type DateRange } from "./range";
import type { Days } from "./record";
import { totalsFor, type Totals } from "./stats";

/** One line of a comparison. */
export interface Change {
  key: string;
  now: number;
  before: number;
}

export interface Review {
  range: DateRange;
  before: { from: DayKey; to: DayKey; label: string };
  now: Totals;
  then: Totals;
  correctedNow: number;
  correctedThen: number;
  repos: Change[];
  languages: Change[];
  dayParts: Change[];
}

/** Six hours each, from midnight. Four numbers can be compared; 24 pairs are noise. */
export const DAY_PARTS = ["Night, 00 to 06", "Morning, 06 to 12", "Afternoon, 12 to 18", "Evening, 18 to 24"] as const;

/** A range against the one before it, each cut to the same number of days. */
export function reviewOf(days: Days, corrections: Correction[], range: DateRange): Review {
  const before = rangeBefore(range);
  const now = totalsFor(days, range.from, range.to);
  const then = totalsFor(days, before.from, before.to);
  return {
    range,
    before,
    now,
    then,
    correctedNow: correctedSeconds(corrections, range.from, range.to),
    correctedThen: correctedSeconds(corrections, before.from, before.to),
    repos: changes(repoTally(now.projects), repoTally(then.projects)),
    languages: changes(now.languages, then.languages),
    dayParts: DAY_PARTS.map((key, part) => ({ key, now: partOf(now.hours, part), before: partOf(then.hours, part) })),
  };
}

function partOf(hours: number[], part: number): number {
  return sumOf(hours.slice(part * 6, part * 6 + 6));
}

/** Everything that had time in either range, most time first, so what stopped is as visible as what began. */
function changes(now: Tally, before: Tally): Change[] {
  return [...new Set([...Object.keys(now), ...Object.keys(before)])]
    .map((key) => ({ key, now: own(now, key) ?? 0, before: own(before, key) ?? 0 }))
    .filter((change) => change.now > 0 || change.before > 0)
    .sort((a, b) => Math.max(b.now, b.before) - Math.max(a.now, a.before) || a.key.localeCompare(b.key));
}
