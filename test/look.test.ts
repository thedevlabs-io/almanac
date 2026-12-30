import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MARK } from "../src/ui/icons";

/** Keeps the panels in The Dev Labs design. The colours are written out here on purpose. */
const css = readFileSync("media/panel.css", "utf8").replace(/\/\*[^]*?\*\//g, "");
const icon = readFileSync("media/icon.svg", "utf8");

const DARK = {
  background: "#0e0e10", panel: "#131316", card: "#1c1c1f", foreground: "#f4f3f1", muted: "#b9b6af", border: "#2b2b31",
  accent: "#f47c20", "accent-hover": "#ff9140", "accent-ink": "#ff9140", "accent-soft": "#f47c2024", "on-accent": "#0e0e10", "table-head": "#232327",
};
const LIGHT = {
  background: "#f4f3f1", panel: "#ebe9e4", card: "#fffdfa", foreground: "#0e0e10", muted: "#4b4a50", border: "#dcdad5",
  accent: "#f47c20", "accent-hover": "#d9660c", "accent-ink": "#ab4f08", "accent-soft": "#fdebdc", "on-accent": "#0e0e10", "table-head": "#f4f2ee",
};

function variables(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, selector);
  const block = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, name = "", value = ""]) => [name, value]));
}

const dark = variables("body");
const light = { ...dark, ...variables("body.vscode-light") };

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = channels(hex).map((value) => {
    const share = value / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
/** `#rrggbbaa` as it looks on a surface. */
function over(colour: string, surface: string): string {
  const alpha = colour.length === 9 ? parseInt(colour.slice(7), 16) / 255 : 1;
  const under = channels(surface);
  return `#${channels(colour).map((value, index) => Math.round(value * alpha + (under[index] ?? 0) * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

for (const [name, theme, design] of [["dark", dark, DARK], ["light", light, LIGHT]] as const) {
  test(`${name} has the colours of the design`, () => {
    for (const [token, value] of Object.entries(design)) {
      assert.equal(theme[token], value, token);
    }
  });

  test(`${name}: all text reaches AA on everything it stands on`, () => {
    const surfaces = [design.background, design.panel, design.card, design["table-head"]];
    const pairs: [string, string][] = [
      ...surfaces.flatMap((surface): [string, string][] => [
        [design.foreground, surface],
        [design.muted, surface],
        // The sidebar has no orange text of its own, only on a pill.
        ...(surface === design.panel ? [] : [[design["accent-ink"], surface] as [string, string]]),
        [design["accent-ink"], over(design["accent-soft"], surface)],
      ]),
      [design["on-accent"], design.accent],
      [design["on-accent"], design["accent-hover"]],
      [design.background, design.foreground],
    ];
    for (const [text, surface] of pairs) {
      assert.ok(contrast(text, surface) >= 4.5, `${text} on ${surface} is ${contrast(text, surface).toFixed(2)}`);
    }
  });

  test(`${name}: the shades of the calendar go one way, and each can be seen on a card`, () => {
    const shades = [1, 2, 3, 4].map((level) => theme[`heat-${level}`] ?? "");
    const steps = shades.map((shade) => contrast(shade, design.card));
    assert.deepEqual([...steps].sort((a, b) => a - b), steps);
    assert.ok((steps[0] ?? 0) >= 2, String(steps[0]));
  });
}

test("the sidebar writes no orange text straight on its panel", () => {
  assert.doesNotMatch(css, /\.today[^{]*\{[^}]*[^-]color: var\(--accent/);
});

test("no colour is anything but orange or neutral", () => {
  for (const [hex] of `${css}${icon}`.matchAll(/#[0-9a-f]{6}(?:[0-9a-f]{2})?\b/gi)) {
    const [r = 0, g = 0, b = 0] = channels(hex);
    const neutral = Math.max(r, g, b) - Math.min(r, g, b) <= 16;
    assert.ok(neutral || (r > g && g > b), hex);
  }
  assert.doesNotMatch(css, /\b(rgb|hsl)a?\(|:\s*(white|black|red|blue|green)\b/);
});

test("the editor's own colours are used in high contrast, and only there", () => {
  const contrastBlock = css.indexOf("\nbody.vscode-high-contrast,");
  const end = css.indexOf("}", contrastBlock);
  assert.doesNotMatch(css.slice(0, contrastBlock) + css.slice(end), /--vscode-/);
  const high = variables("body.vscode-high-contrast,\nbody.vscode-high-contrast-light");
  for (const [name, value] of Object.entries(high)) {
    assert.doesNotMatch(value, /#[0-9a-f]{3}/i, name);
  }
  for (const name of Object.keys(dark).filter((each) => !["ease"].includes(each))) {
    assert.ok(name in high, `--${name} is not set for high contrast`);
  }
});

test("the theme comes from VS Code and never from the operating system", () => {
  assert.doesNotMatch(css, /prefers-color-scheme/);
});

test("fonts ship with the extension, and motion can be turned off", () => {
  for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) {
    assert.match(url ?? "", /^fonts\/[a-z-]+\.woff2$/);
    assert.ok(readFileSync(`media/${url}`).length > 10_000);
  }
  assert.match(readFileSync("media/fonts/LICENSE", "utf8"), /SIL OPEN FONT LICENSE/i);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /:focus-visible, \.input:focus-within \{ outline: 2px/);
});

test("the icon is a dark tile with one flat orange", () => {
  assert.match(icon, /<rect width="32" height="32" rx="8" fill="#0e0e10"\/>/);
  assert.doesNotMatch(icon, /gradient|<text/i);
  assert.deepEqual([...new Set(icon.match(/#[0-9a-f]{6}/gi))].sort(), ["#0e0e10", "#f47c20", "#f4f3f1"]);
  const dial = [...icon.matchAll(/ d="([^"]+)"/g)].map(([, path]) => path);
  assert.deepEqual([...MARK.matchAll(/ d="([^"]+)"/g)].map(([, path]) => path), dial, "the screens show the same mark");
  const png = readFileSync("media/icon.png");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [256, 256]);
});

test("text stays light: 600 is for titles and large figures, 500 for controls", () => {
  const paper = /<style>([^]*?)<\/style>/.exec(readFileSync("src/ui/printPage.ts", "utf8"))?.[1] ?? "";
  for (const [sheet, bold, medium] of [
    [
      css,
      ["h1", "h2", ".figure strong", ".verdict strong", ".stats .value", ".empty h3"],
      [
        ".button, .segmented button, .segmented label span, .tabs button",
        '.segmented button[aria-pressed="true"], .segmented input:checked + span',
        '.tabs button[aria-selected="true"]',
        ".covers", ".pill", ".field > label, .field legend", ".filter summary",
      ],
    ],
    [paper, ["h1", "h2", ".total strong"], []],
  ] as [string, string[], string[]][]) {
    const found: Record<string, string[]> = {};
    for (const [, selector = "", body = ""] of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const weight = /font-weight:\s*([^;}]+)/.exec(body)?.[1] ?? /(?:^|[;\s])font:\s*(\d+) /.exec(body)?.[1];
      if (weight && selector.trim() !== "@font-face") {
        (found[weight.trim()] ??= []).push(selector.trim());
      }
    }
    assert.deepEqual(Object.keys(found).filter((weight) => !["400", "500", "600", "inherit"].includes(weight)), []);
    assert.deepEqual(found["600"], bold);
    assert.deepEqual(found["500"] ?? [], medium);
    assert.match(sheet, /-webkit-font-smoothing:\s*antialiased/);
    assert.match(sheet, /text-rendering:\s*optimizeLegibility/);
    // A browser makes these bold unless it is told not to.
    assert.match(sheet, /thead th\s*\{\s*font:\s*400/);
    assert.match(sheet, /tbody th\s*\{\s*font-weight:\s*400/);
  }
  assert.match(css, /\nstrong \{ font-weight: inherit; \}/);
});

test("text is as large as the design says", () => {
  const sizes = [...css.matchAll(/font(?:-size)?:[^;}]*?([\d.]+)rem/g)].map(([, size]) => Number(size) * 16);
  assert.ok(sizes.length > 15);
  assert.deepEqual([...new Set(sizes)].sort((a, b) => a - b), [12, 13, 14, 16, 20, 22, 24]);
});
