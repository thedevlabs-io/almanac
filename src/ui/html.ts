import { randomBytes } from "node:crypto";

/** Escapes text for HTML, inside an element or a quoted attribute. */
export function esc(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Sizes that depend on data, as classes in the page's own stylesheet.
 *
 * The content policy has no `unsafe-inline`, and a nonce covers a `<style>`
 * element but never a `style` attribute. So there are no `style` attributes,
 * and the only thing that gets in here is a number between 0 and 100.
 */
export class Sizes {
  private readonly names = new Map<string, string>();

  percent(property: "width" | "height" | "bottom", share: number): string {
    const value = Number.isFinite(share) ? Math.min(Math.max(share, 0), 1) * 100 : 0;
    const rule = `${property}:${value.toFixed(2)}%`;
    const name = this.names.get(rule) ?? `s${this.names.size}`;
    this.names.set(rule, name);
    return name;
  }

  get css(): string {
    return [...this.names].map(([rule, name]) => `.${name}{${rule}}`).join("");
  }
}

/** What a screen shows. The page around it stays, and only this is replaced. */
export interface View {
  body: string;
  css: string;
}

/** Where the shipped files are, as the webview may load them. */
export interface Assets {
  css: string;
  script: string;
  /** The only origin that the policy lets anything come from. */
  origin: string;
}

/**
 * Nothing may be loaded except what ships in the extension. There is no
 * `connect-src`, so a panel cannot make a request even if a later change tried.
 */
export function policy(origin: string, nonce: string): string {
  return [
    "default-src 'none'",
    `style-src ${origin} 'nonce-${nonce}'`,
    `font-src ${origin}`,
    `script-src 'nonce-${nonce}'`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
}

export function page(title: string, screen: string, assets: Assets, view: View): string {
  const nonce = randomBytes(18).toString("base64");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${esc(policy(assets.origin, nonce))}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${esc(assets.css)}">
<style nonce="${nonce}" id="sizes">${view.css}</style>
</head>
<body>
<main id="root" class="${esc(screen)}">${view.body}</main>
<div id="tip" aria-hidden="true" hidden></div>
<div id="live" class="sr-only" role="status"></div>
<script nonce="${nonce}" src="${esc(assets.script)}"></script>
</body>
</html>`;
}
