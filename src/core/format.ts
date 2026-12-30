/** A duration as a person says it. Under a minute it stays in seconds, so a new day does not look stuck at zero. */
export function duration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0m";
  }
  const whole = Math.round(seconds);
  if (whole < 60) {
    return `${whole}s`;
  }
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours === 0 ? `${rest}m` : rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** `+1h 20m`, `-15m`, or `0m`. */
export function signedDuration(seconds: number): string {
  const text = duration(Math.abs(seconds));
  return text === "0m" ? text : `${seconds < 0 ? "-" : "+"}${text}`;
}

/** Decimal hours, the unit an invoice wants. */
export function hoursDecimal(seconds: number): string {
  return (Math.max(0, seconds) / 3600).toFixed(2);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
}

export function percent(share: number): string {
  const value = Number.isFinite(share) ? share * 100 : 0;
  return value > 0 && value < 1 ? "<1%" : `${Math.round(value)}%`;
}

export function hourText(hour: number): string {
  return `${String(hour % 24).padStart(2, "0")}:00`;
}

export function hourSpan(hour: number): string {
  return `${hourText(hour)} to ${hourText(hour + 1)}`;
}

/** How many decimals an amount has: two for most currencies, none for yen, three for dinars. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Cents, or whatever the smallest unit is, as money. A currency code that no one knows is printed as it was typed. */
export function money(cents: number, currency: string): string {
  const digits = currencyDigits(currency);
  return moneyText(cents / 10 ** digits, currency, digits);
}

/** An hourly rate can be finer than the smallest coin, and then it is shown whole, since the amounts follow from it. */
export function rateText(rate: number, currency: string): string {
  return moneyText(rate, currency, rateDigits(rate, currency));
}

export const RATE_DIGITS = 6;

export function rateDigits(rate: number, currency: string): number {
  const decimals = rate.toFixed(RATE_DIGITS).replace(/0+$/, "").split(".")[1]?.length ?? 0;
  return Math.max(currencyDigits(currency), decimals);
}

function moneyText(value: number, currency: string, digits: number): string {
  const decimals = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol", ...decimals }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${currency}`.trim();
  }
}

/** Language ids whose title case would be wrong. */
const LANGUAGES: Record<string, string> = {
  bat: "Batch", cpp: "C++", csharp: "C#", css: "CSS", fsharp: "F#", graphql: "GraphQL", html: "HTML", ini: "INI",
  javascript: "JavaScript", javascriptreact: "JSX", json: "JSON", jsonc: "JSON with comments", jsonl: "JSON Lines",
  latex: "LaTeX", "objective-c": "Objective-C", "objective-cpp": "Objective-C++", php: "PHP", plaintext: "Plain text",
  powershell: "PowerShell", restructuredtext: "reStructuredText", scss: "SCSS", shellscript: "Shell", sql: "SQL",
  toml: "TOML", typescript: "TypeScript", typescriptreact: "TSX", xml: "XML", yaml: "YAML",
};

export function languageName(id: string): string {
  return Object.hasOwn(LANGUAGES, id) ? (LANGUAGES[id] ?? id) : id.charAt(0).toUpperCase() + id.slice(1);
}

const SIGNALS: Record<string, string> = {
  editor: "Editor", terminal: "Terminal", debug: "Debugging", task: "Tasks", notebook: "Notebooks", tabs: "Tabs", window: "Window",
};

export function signalName(kind: string): string {
  return Object.hasOwn(SIGNALS, kind) ? (SIGNALS[kind] ?? kind) : kind;
}
