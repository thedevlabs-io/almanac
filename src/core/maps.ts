/**
 * Maps keyed by names that come from disk: repositories, languages, clients.
 *
 * A folder can be called `constructor` or `__proto__`. Reading either off a
 * plain object finds something inherited, and assigning the second changes the
 * object's prototype instead of storing anything. These helpers only ever see
 * what was put in.
 */
export type Tally = Record<string, number>;

export function own<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}

export function put<T>(map: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(map, key, { value, writable: true, enumerable: true, configurable: true });
}

export function add(map: Tally, key: string, amount: number): void {
  put(map, key, (own(map, key) ?? 0) + amount);
}

/** Combines two maps key by key. A key on one side only passes through. */
export function combine<T>(
  a: Record<string, T>,
  b: Record<string, T>,
  both: (a: T, b: T) => T
): Record<string, T> {
  const result = { ...a };
  for (const [key, value] of Object.entries(b)) {
    const existing = own(result, key);
    put(result, key, existing === undefined ? value : both(existing, value));
  }
  return result;
}

export const sum = (a: number, b: number): number => a + b;

export function sumOf(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

/** Entries with something in them, biggest first, ties by name so the order is stable. */
export function ranked(map: Tally): [string, number][] {
  return Object.entries(map)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
