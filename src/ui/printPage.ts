import { fullDateText } from "../core/day";
import { currencyDigits, hoursDecimal, money, rateText, signedDuration } from "../core/format";
import type { Report } from "../core/report";
import type { Settings } from "../core/settings";
import { esc } from "./html";
import { caveatTexts, CENTS_APART, ROUNDING_WORDS } from "./reportView";

const HOURS_APART = "Hours are shown to two places. Amounts are worked out from the exact time.";

/**
 * A report as one file for paper, or for "Save as PDF" in a browser. Everything
 * is inside it, and its own policy keeps it from loading anything, so it stays
 * private when it is opened, and looks the same when it is sent on.
 */
export function printPage(report: Report, settings: Settings, fonts: { text: string; mono: string }): string {
  const { currency } = report;
  const amounts = report.cents !== undefined;
  // Hours are printed to two places. Where that is not what was billed, a reader with a calculator should know.
  const hoursApart = report.clients.some(
    ({ billable, rate, cents: amount }) => rate !== undefined && Math.abs(Number(hoursDecimal(billable)) * rate * 10 ** currencyDigits(currency) - (amount ?? 0)) > 0.51
  );
  const cents = (value: number | undefined): string => (value === undefined ? "" : esc(money(value, currency)));
  const heads = ["Tracked", "By hand", "Billable"].map((text) => `<th class="n">${text}, h</th>`).join("");
  const hours = (row: { tracked: number; corrected: number; billable: number }): string =>
    `<td class="n">${hoursDecimal(row.tracked)}</td><td class="n">${(row.corrected / 3600).toFixed(2)}</td><td class="n">${hoursDecimal(row.billable)}</td>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>${esc(`Time report, ${report.range.short}`)}</title>
<style>
@font-face{font-family:Geist;font-weight:100 900;src:url(data:font/woff2;base64,${fonts.text}) format("woff2")}
@font-face{font-family:"Geist Mono";font-weight:100 900;src:url(data:font/woff2;base64,${fonts.mono}) format("woff2")}
@page{margin:16mm}
*{box-sizing:border-box}
body{margin:0 auto;max-width:60rem;padding:2rem;background:#fffdfa;color:#0e0e10;font:13px/1.5 Geist,system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
h1{margin:0;font-size:20px;font-weight:600;line-height:1.3;letter-spacing:-.025em}
h2{margin:2rem 0 .5rem;font-size:14px;font-weight:600;letter-spacing:-.015em}
p{margin:.35rem 0;color:#4b4a50}
.total{margin:1.25rem 0;padding:1rem 1.25rem;border:1px solid #dcdad5;border-radius:12px;display:flex;flex-wrap:wrap;gap:.5rem 2.5rem;break-inside:avoid}
.total span{display:block;font:400 12px "Geist Mono",monospace;color:#ab4f08}
.total strong{font-size:22px;font-weight:600;letter-spacing:-.02em}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
tr{break-inside:avoid}
th,td{padding:.4rem .625rem;border-bottom:1px solid #dcdad5;text-align:left;vertical-align:top;overflow-wrap:anywhere}
thead th{font:400 12px "Geist Mono",monospace;color:#4b4a50;background:#f4f2ee;print-color-adjust:exact;-webkit-print-color-adjust:exact}
tbody th{font-weight:400}
.n{text-align:right;white-space:nowrap}
@media print{body{padding:0;max-width:none;background:#fff}}
</style></head><body>
<h1>Time report</h1>
<p>${esc(report.range.label)}</p>
<div class="total">${amounts ? `<div><span>Amount</span><strong>${cents(report.cents)}</strong></div>` : ""}<div><span>Billable hours</span><strong>${hoursDecimal(
    report.billable
  )}</strong></div><div><span>Tracked hours</span><strong>${hoursDecimal(report.tracked)}</strong></div><div><span>Added or removed by hand</span><strong>${signedDuration(
    report.corrected
  )}</strong></div></div>
<p>Billable time is tracked time and time added or removed by hand, ${ROUNDING_WORDS[report.rounding]}.</p>
${caveatTexts(report, settings).map((text) => `<p>${esc(text)}</p>`).join("")}
<h2>By client</h2>
<table><thead><tr><th>Client</th><th class="n">Days</th>${heads}${amounts ? '<th class="n">Hourly rate</th><th class="n">Amount</th>' : ""}</tr></thead><tbody>${report.clients
    .map(
      (client) =>
        `<tr><th>${esc(client.client)}</th><td class="n">${client.days}</td>${hours(client)}${
          amounts ? `<td class="n">${client.rate === undefined ? "none" : esc(rateText(client.rate, currency))}</td><td class="n">${cents(client.cents)}</td>` : ""
        }</tr>`
    )
    .join("")}</tbody></table>
<h2>Day by day</h2>
<table><thead><tr><th>Day</th><th>Client</th>${heads}${amounts ? '<th class="n">Amount</th>' : ""}</tr></thead><tbody>${report.rows
    .map(
      (row) =>
        `<tr><th>${fullDateText(row.date)}</th><td>${esc(row.client)}</td>${hours(row)}${amounts ? `<td class="n">${cents(row.cents)}</td>` : ""}</tr>`
    )
    .join("")}</tbody></table>
${report.centsApart ? `<p>${esc(CENTS_APART)}</p>` : ""}${hoursApart ? `<p>${esc(HOURS_APART)}</p>` : ""}
</body></html>
`;
}
