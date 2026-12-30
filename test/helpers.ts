import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { applyTick, emptyDay, type DayRecord, type Days, type Tick } from "../src/core/record";
import { cleanSettings, type Settings } from "../src/core/settings";

/** One day from ticks. A bare number is that many minutes at nine in the morning. */
export function day(date: string, ...ticks: (number | Tick)[]): DayRecord {
  return ticks.reduce<DayRecord>(
    (record, tick) => applyTick(record, typeof tick === "number" ? { seconds: tick * 60, hour: 9 } : tick),
    emptyDay(date)
  );
}

/** Days from minutes. */
export function daysOf(minutes: Record<string, number>): Days {
  return Object.fromEntries(Object.entries(minutes).map(([date, each]) => [date, day(date, each)]));
}

export function settingsWith(values: Record<string, unknown> = {}): Settings {
  return cleanSettings((key) => values[key]);
}

export function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "almanac-test-"));
}

export async function readJson<T>(...parts: string[]): Promise<T> {
  return JSON.parse(await fs.readFile(path.join(...parts), "utf8")) as T;
}

/** The tests are bundled into `dist/test`, so files are found from the repository root. */
export const fixture = (name: string): string => path.resolve("test/fixtures", name);
