import { currencyDigits, hoursDecimal, rateDigits } from "./format";
import { spreadCents, type Report } from "./report";

/**
 * One CSV field of text.
 *
 * A spreadsheet runs a field that starts with one of these as a formula, and a
 * client or repository name is not under our control. An apostrophe in front
 * makes it text. Leading blanks are skipped by some spreadsheets, and the wide
 * forms are read like the plain ones by others, so both count as a start. So
 * does what follows a semicolon: where the comma is the decimal sign, that is
 * where a cell ends, quotes or not.
 */
export function csvText(value: string): string {
  const safe = value.replace(/(^|[;\t\r\n])([\s\p{Cc}]*(?=[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]))|^(?=[\t\r\n])/gu, "$1'$2");
  return /[",;\t\r\n']/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The first five columns are those of 1.x, in the same order, so a sheet built on
 * them still works. The amounts of a client add up to that client's amount in the
 * report, because adding them up is what a sheet is for.
 */
export function reportCsv(report: Report): string {
  const lines = ["date,client,repositories,tracked_hours,billable_hours,by_hand_hours,rate,amount,currency"];
  const rates = new Map(report.clients.map(({ client, rate }) => [client, rate]));
  const cents = spreadCents(report);
  const digits = currencyDigits(report.currency);
  for (const [index, row] of report.rows.entries()) {
    const amount = cents[index];
    const rate = rates.get(row.client);
    lines.push(
      [
        row.date,
        csvText(row.client),
        csvText(row.repos.join(" ")),
        hoursDecimal(row.tracked),
        hoursDecimal(row.billable),
        // A number we made ourselves, so its minus sign is safe to leave bare.
        (row.corrected / 3600).toFixed(2),
        rate === undefined ? "" : rate.toFixed(rateDigits(rate, report.currency)),
        amount === undefined ? "" : (amount / 10 ** digits).toFixed(digits),
        rate === undefined ? "" : csvText(report.currency),
      ].join(",")
    );
  }
  return `${lines.join("\n")}\n`;
}
