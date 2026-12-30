import { daysIn, type DayKey } from "./day";
import type { Correction } from "./extras";
import { currencyDigits, RATE_DIGITS } from "./format";
import { add, own, ranked, sumOf, type Tally } from "./maps";
import { mergeProjects, REPO_ROOT, treesOf, type FolderNode, type ProjectRecord } from "./project";
import { dayIn, type Days } from "./record";
import type { DateRange } from "./range";

export const ROUNDINGS = ["none", "15m", "30m", "1h"] as const;
export type Rounding = (typeof ROUNDINGS)[number];

const STEP: Record<Rounding, number> = { none: 0, "15m": 900, "30m": 1800, "1h": 3600 };

/** Rounds up. Rounding down would bill less than was worked. */
export function roundUp(seconds: number, rounding: Rounding): number {
  const step = STEP[rounding];
  return step === 0 || seconds <= 0 ? Math.max(0, seconds) : Math.ceil(seconds / step) * step;
}

export interface Billing {
  /** Repository to client. */
  clients: Record<string, string>;
  /** Client to hourly rate, in whole currency units. */
  rates: Record<string, number>;
  currency: string;
  rounding: Rounding;
}

/** A repository without a client bills under its own name, so its time cannot vanish unnoticed. */
export function clientOf(repo: string, clients: Record<string, string>): string {
  return own(clients, repo)?.trim() || repo;
}

/**
 * What a report can be narrowed to: a repository, or a folder in one, as
 * `repo` or `repo/folder`. A repository is a folder's own name and cannot hold
 * a slash, so the first slash always ends it.
 *
 * A folder takes everything under it along. Choosing `src` and getting only the
 * minutes that exact folder was open would be a filter that lies.
 */
export function selects(keys: readonly string[], repo: string, folder: string): boolean {
  return (
    keys.length === 0 ||
    keys.some((key) => {
      const slash = key.indexOf("/");
      if ((slash === -1 ? key : key.slice(0, slash)) !== repo) {
        return false;
      }
      const wanted = key.slice(slash + 1);
      return slash === -1 || folder === wanted || folder.startsWith(`${wanted}/`);
    })
  );
}

export interface FilterOption {
  key: string;
  label: string;
  /** 0 for a repository, 1 and up for its folders. */
  depth: number;
  seconds: number;
}

/**
 * Everything in the range that can be chosen. Always built from all of it, since
 * a choice that removed the other choices could not be undone.
 */
export function filterOptions(days: Days, corrections: Correction[], range: DateRange): FilterOption[] {
  let projects: Record<string, ProjectRecord> = {};
  for (const date of daysIn(range.from, range.to)) {
    projects = mergeProjects(projects, dayIn(days, date).projects);
  }
  const options = treesOf(projects).flatMap((tree) => [
    { key: tree.name, label: tree.name, depth: 0, seconds: tree.total },
    ...tree.children.flatMap((child) => folderOptions(tree.name, child, 1)),
    ...(tree.seconds > 0 && tree.children.length > 0
      ? [{ key: `${tree.name}/${REPO_ROOT}`, label: "repository root", depth: 1, seconds: tree.seconds }]
      : []),
  ]);
  const byHandOnly = corrections.filter(
    ({ repo, date }) => repo && date >= range.from && date <= range.to && !options.some(({ key }) => key === repo)
  );
  return [
    ...options,
    ...[...new Set(byHandOnly.map(({ repo }) => repo))].map((repo) => ({ key: repo, label: repo, depth: 0, seconds: 0 })),
  ];
}

function folderOptions(repo: string, node: FolderNode, depth: number): FilterOption[] {
  return [
    { key: `${repo}/${node.path}`, label: node.name, depth, seconds: node.total },
    ...node.children.flatMap((child) => folderOptions(repo, child, depth + 1)),
  ];
}

export interface ReportRow {
  date: DayKey;
  client: string;
  /** Busiest first. */
  repos: string[];
  tracked: number;
  /** Added or taken away by hand. Can be negative. */
  corrected: number;
  /** The two together, rounded up, never below zero. */
  billable: number;
  /** The rate times `billable`, in cents or whatever the currency's smallest unit is. Undefined when the client has no rate. */
  cents?: number;
}

export interface ClientRow extends Omit<ReportRow, "date"> {
  days: number;
  rate?: number;
}

export interface Report {
  range: DateRange;
  rounding: Rounding;
  currency: string;
  filter: readonly string[];
  rows: ReportRow[];
  clients: ClientRow[];
  tracked: number;
  corrected: number;
  billable: number;
  /** The clients' amounts added up. Undefined when no client has a rate. */
  cents?: number;
  /** Whether a client's days, each rounded to the cent, add up to something else than the client's amount. */
  centsApart: boolean;
  /** Clients with time and no rate, whose time is not in `cents`. */
  unrated: string[];
  /** Corrections for a day as a whole, which belong to no client and are not in here. */
  unassigned: number;
  /** Corrections for a chosen repository that a choice of its folders leaves out: they name no folder. */
  leftOut: number;
}

export function buildReport(
  days: Days,
  corrections: Correction[],
  range: DateRange,
  billing: Billing,
  filter: readonly string[] = []
): Report {
  const digits = currencyDigits(billing.currency);
  const rows: ReportRow[] = [];
  const byDate = new Map<DayKey, Correction[]>();
  for (const correction of corrections) {
    byDate.set(correction.date, [...(byDate.get(correction.date) ?? []), correction]);
  }
  let unassigned = 0;
  let leftOut = 0;

  for (const date of daysIn(range.from, range.to)) {
    const perClient = new Map<string, { tracked: number; corrected: number; repos: Tally }>();
    const entryFor = (repo: string): { tracked: number; corrected: number; repos: Tally } => {
      const client = clientOf(repo, billing.clients);
      const entry = perClient.get(client) ?? { tracked: 0, corrected: 0, repos: {} };
      perClient.set(client, entry);
      return entry;
    };
    for (const [repo, record] of Object.entries(dayIn(days, date).projects)) {
      // Folder by folder, because that is the level a filter works at.
      const seconds = sumOf(
        Object.entries(record.folders)
          .filter(([folder]) => selects(filter, repo, folder))
          .map(([, value]) => value)
      );
      if (seconds > 0) {
        const entry = entryFor(repo);
        entry.tracked += seconds;
        add(entry.repos, repo, seconds);
      }
    }
    for (const { repo, seconds } of byDate.get(date) ?? []) {
      if (!repo) {
        unassigned += seconds;
      } else if (selects(filter, repo, REPO_ROOT)) {
        const entry = entryFor(repo);
        entry.corrected += seconds;
        add(entry.repos, repo, Math.max(seconds, 1));
      } else if (filter.some((key) => key.startsWith(`${repo}/`))) {
        leftOut += seconds;
      }
    }
    for (const [client, entry] of [...perClient].sort(([a], [b]) => a.localeCompare(b))) {
      const billable = roundUp(entry.tracked + entry.corrected, billing.rounding);
      const rate = rateOf(client, billing.rates);
      rows.push({
        date,
        client,
        repos: ranked(entry.repos).map(([repo]) => repo),
        tracked: entry.tracked,
        corrected: entry.corrected,
        billable,
        ...(rate === undefined ? {} : { cents: toCents(billable, rate, digits) }),
      });
    }
  }

  const clients = clientRows(rows, billing.rates, digits);
  const rated = clients.filter((client) => client.cents !== undefined);
  return {
    range,
    rounding: billing.rounding,
    currency: billing.currency,
    filter,
    rows,
    clients,
    tracked: sumOf(rows.map((row) => row.tracked)),
    corrected: sumOf(rows.map((row) => row.corrected)),
    billable: sumOf(rows.map((row) => row.billable)),
    ...(rated.length > 0 ? { cents: sumOf(rated.map((client) => client.cents ?? 0)) } : {}),
    centsApart: rated.some(
      ({ client, cents }) => cents !== sumOf(rows.filter((row) => row.client === client).map((row) => row.cents ?? 0))
    ),
    unrated: clients.filter((client) => client.cents === undefined).map(({ client }) => client),
    unassigned,
    leftOut,
  };
}

/**
 * Whole cents, or whatever the currency's smallest unit is. Half of one rounds up.
 * In whole numbers, because 0.145 is a little less than that in binary.
 */
function toCents(billable: number, rate: number, digits: number): number {
  const over = 3600n * 10n ** BigInt(RATE_DIGITS);
  const exact = BigInt(Math.round(billable)) * BigInt(Math.round(rate * 10 ** RATE_DIGITS)) * 10n ** BigInt(digits);
  return Number((2n * exact + over) / (2n * over));
}

/**
 * The amount of each row, with the cents placed so that every client's rows add
 * up to that client's amount. For a file whose reader will add them up.
 *
 * A row gets what its client's amount grows by when its time is added. That is
 * never more than a cent away from its own amount, never below zero, and nothing
 * for a row without billable time.
 */
export function spreadCents({ rows, clients, currency }: Report): (number | undefined)[] {
  const digits = currencyDigits(currency);
  const rates = new Map(clients.map(({ client, rate }) => [client, rate]));
  const billed = new Map<string, number>();
  return rows.map(({ client, billable }) => {
    const rate = rates.get(client);
    const before = billed.get(client) ?? 0;
    billed.set(client, before + billable);
    return rate === undefined ? undefined : toCents(before + billable, rate, digits) - toCents(before, rate, digits);
  });
}

/** Far above any rate, and far below where whole numbers stop being exact. */
const MAX_RATE = 1e9;

/** A rate of zero is a rate: work done for free is still on the invoice. */
function rateOf(client: string, rates: Record<string, number>): number | undefined {
  const rate = own(rates, client);
  return typeof rate === "number" && rate >= 0 && rate <= MAX_RATE ? rate : undefined;
}

function clientRows(rows: ReportRow[], rates: Record<string, number>, digits: number): ClientRow[] {
  const clients = new Map<string, ClientRow>();
  for (const row of rows) {
    const total = clients.get(row.client) ?? {
      client: row.client, repos: [], tracked: 0, corrected: 0, billable: 0, days: 0,
    };
    total.repos = [...new Set([...total.repos, ...row.repos])];
    total.tracked += row.tracked;
    total.corrected += row.corrected;
    total.billable += row.billable;
    total.days += 1;
    clients.set(row.client, total);
  }
  return [...clients.values()]
    .map((total) => {
      const rate = rateOf(total.client, rates);
      // From the whole time, rounded once, so that it is the hours times the rate to whoever checks it.
      return rate === undefined ? total : { ...total, rate, cents: toCents(total.billable, rate, digits) };
    })
    .sort((a, b) => b.billable - a.billable || a.client.localeCompare(b.client));
}
