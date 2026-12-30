/** A local calendar day, `YYYY-MM-DD`. Keys sort in date order as plain text. */
export type DayKey = string;

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** The local calendar day a moment falls in. */
export function keyOf(date: Date): DayKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight. Built from the parts, because `new Date("2026-08-20")` means UTC. */
export function dateOf(key: DayKey): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** Whether text is a real calendar day. `2026-02-31` has the shape and is not one. */
export function isDayKey(value: unknown): value is DayKey {
  return typeof value === "string" && /^[12]\d{3}-\d{2}-\d{2}$/.test(value) && keyOf(dateOf(value)) === value;
}

export function shift(key: DayKey, days: number): DayKey {
  const date = dateOf(key);
  date.setDate(date.getDate() + days);
  return keyOf(date);
}

/** Whole days from one key to another. Rounded, so a clock change is not 0.958 of a day. */
export function daysBetween(from: DayKey, to: DayKey): number {
  return Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / MS_PER_DAY);
}

/** Every day from `from` to `to`, both included. */
export function daysIn(from: DayKey, to: DayKey): DayKey[] {
  const count = daysBetween(from, to);
  return Array.from({ length: Math.max(0, count + 1) }, (_, index) => shift(from, index));
}

/** Monday is 0. */
export function weekdayOf(key: DayKey): number {
  return (dateOf(key).getDay() + 6) % 7;
}

export function startOfWeek(key: DayKey): DayKey {
  return shift(key, -weekdayOf(key));
}

export function startOfMonth(key: DayKey): DayKey {
  return `${key.slice(0, 7)}-01`;
}

export function endOfMonth(key: DayKey): DayKey {
  const date = dateOf(startOfMonth(key));
  return keyOf(new Date(date.getFullYear(), date.getMonth() + 1, 0));
}

/** The same day some months away, or that month's last day when it is shorter. */
export function shiftMonths(key: DayKey, months: number): DayKey {
  const date = dateOf(startOfMonth(key));
  const target = keyOf(new Date(date.getFullYear(), date.getMonth() + months, 1));
  const last = endOfMonth(target);
  const wanted = `${target.slice(0, 7)}-${key.slice(8)}`;
  return wanted > last ? last : wanted;
}

/** `30 Dec 2026` */
export function dateText(key: DayKey): string {
  return `${dayAndMonth(key)} ${key.slice(0, 4)}`;
}

/** `30 Dec` */
export function dayAndMonth(key: DayKey): string {
  return `${Number(key.slice(8))} ${MONTHS[Number(key.slice(5, 7)) - 1] ?? ""}`;
}

/** `Wed 30 Dec 2026` */
export function fullDateText(key: DayKey): string {
  return `${WEEKDAYS[weekdayOf(key)]} ${dateText(key)}`;
}

/** `December 2026` */
export function monthText(key: DayKey): string {
  return `${MONTH_NAMES[Number(key.slice(5, 7)) - 1] ?? ""} ${key.slice(0, 4)}`;
}

/** `30 Dec 2026`, `28 to 30 Dec 2026`, `28 Dec 2026 to 3 Jan 2027`: no part said twice. */
export function spanText(from: DayKey, to: DayKey): string {
  if (from === to) {
    return dateText(from);
  }
  if (from.slice(0, 7) === to.slice(0, 7)) {
    return `${Number(from.slice(8))} to ${dateText(to)}`;
  }
  return from.slice(0, 4) === to.slice(0, 4)
    ? `${dayAndMonth(from)} to ${dateText(to)}`
    : `${dateText(from)} to ${dateText(to)}`;
}
