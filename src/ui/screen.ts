import * as vscode from "vscode";
import { keyOf, type DayKey } from "../core/day";
import type { Store } from "../storage/store";
import type { SettingsCache } from "../tracking/settings";
import type { Tracker } from "../tracking/tracker";
import { page, type Assets, type View } from "./html";

/** What every screen and command works with. */
export interface App {
  context: vscode.ExtensionContext;
  store: Store;
  settings: SettingsCache;
  tracker: Tracker;
}

/**
 * Whether the data is on another machine than the person: with VS Code in a
 * browser, or a remote window. A setting can keep an extension of a remote
 * window at home.
 */
export function isElsewhere(): boolean {
  const kind = vscode.extensions.getExtension("thedevlabs-io.almanac")?.extensionKind;
  return vscode.env.uiKind === vscode.UIKind.Web || (Boolean(vscode.env.remoteName) && kind !== vscode.ExtensionKind.UI);
}

/** From a webview, so neither half of it is to be trusted. */
export interface Message {
  type: string;
  value: unknown;
}

const REFRESH_MS = 30 * 1000;

export function today(): DayKey {
  return keyOf(new Date());
}

function assetsFor(webview: vscode.Webview, extensionUri: vscode.Uri): Assets {
  const at = (name: string): string => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", name)).toString();
  return { css: at("panel.css"), script: at("panel.js"), origin: webview.cspSource };
}

/**
 * One webview with a view in it.
 *
 * The page is loaded once. After that only the view is sent, and only when it
 * is different, so a screen that is open keeps up with the clock without losing
 * the reader's focus, scroll or half-filled form.
 */
export class Screen {
  private shown = "";
  private timer: ReturnType<typeof setInterval> | undefined;
  private closed = false;
  private readonly subscriptions: vscode.Disposable[];

  constructor(
    private readonly app: App,
    private readonly host: vscode.WebviewPanel | vscode.WebviewView,
    private readonly name: string,
    private readonly view: () => View,
    handle: (message: Message) => unknown
  ) {
    const { webview } = host;
    const { extensionUri } = app.context;
    webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(extensionUri, "media")] };
    this.subscriptions = [
      webview.onDidReceiveMessage((raw: unknown) => {
        const message = readMessage(raw);
        if (message?.type === "ready") {
          // Anything sent before the page listened is gone, so it is sent again.
          this.shown = "";
          this.show();
        } else if (message) {
          Promise.resolve(handle(message)).catch(reportProblem);
        }
      }),
      app.store.onDidChange(() => this.show()),
      app.settings.onDidChange(() => this.show()),
      app.tracker.onDidTick(() => this.show()),
      "onDidChangeViewState" in host
        ? host.onDidChangeViewState(() => this.follow())
        : host.onDidChangeVisibility(() => this.follow()),
    ];
    host.onDidDispose(() => this.dispose());
    webview.html = page("Almanac", name, assetsFor(webview, extensionUri), view());
    this.follow();
  }

  /** A hidden screen does nothing. One that comes back is brought up to date first. */
  private follow(): void {
    clearInterval(this.timer);
    if (this.host.visible) {
      this.timer = setInterval(() => this.refresh(), REFRESH_MS);
      this.refresh();
    }
  }

  private refresh(): void {
    void this.app.store.sync().then(() => this.show());
  }

  show(reset = false): void {
    if (this.closed || !this.host.visible) {
      return;
    }
    const view = this.view();
    const shown = view.css + view.body;
    if (shown !== this.shown || reset) {
      this.shown = shown;
      void this.host.webview.postMessage({ type: "view", ...view, reset });
    }
  }

  /** Says what is wrong with a form, next to its button. */
  problem(text: string): void {
    void this.host.webview.postMessage({ type: "problem", text });
  }

  private dispose(): void {
    this.closed = true;
    clearInterval(this.timer);
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
  }
}

function readMessage(raw: unknown): Message | undefined {
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const { type, value } = raw as Record<string, unknown>;
  return typeof type === "string" ? { type, value } : undefined;
}

export function reportProblem(error: unknown): void {
  const text = error instanceof Error ? error.message : String(error);
  console.error("[Almanac]", error);
  void vscode.window.showErrorMessage(`Almanac: ${text}`);
}

export function openPanel(app: App, id: string, title: string): vscode.WebviewPanel {
  const panel = vscode.window.createWebviewPanel(id, title, vscode.ViewColumn.Active, {
    retainContextWhenHidden: true,
  });
  panel.iconPath = vscode.Uri.joinPath(app.context.extensionUri, "media", "icon.svg");
  return panel;
}
