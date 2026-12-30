import * as vscode from "vscode";
import { registerCommands } from "./commands";
import { Store } from "./storage/store";
import { SettingsCache } from "./tracking/settings";
import { Tracker } from "./tracking/tracker";
import { greet } from "./ui/onboarding";
import { TodayProvider } from "./ui/panels";
import { reportProblem, type App } from "./ui/screen";
import { StatusBar } from "./ui/statusBar";
import { offerWindowMode } from "./ui/windowMode";

const REFRESH_MS = 30 * 1000;

let running: App | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const settings = new SettingsCache();
  const store = new Store(context.globalStorageUri.fsPath, () => settings.current.retentionDays);
  await store.load();
  const tracker = new Tracker(store, settings);
  const app: App = { context, store, settings, tracker };
  running = app;

  const statusBar = new StatusBar(app);
  const refresh = (): void => statusBar.refresh();
  // Reads what other windows wrote too, so that this one shows the whole day.
  const timer = setInterval(() => void store.sync().then(refresh), REFRESH_MS);
  context.subscriptions.push(
    settings,
    statusBar,
    { dispose: () => clearInterval(timer) },
    settings.onDidChange(refresh),
    tracker.onDidTick(refresh),
    store.onDidChange(refresh),
    store.onDidChange(() => void offerWindowMode(app).catch(reportProblem)),
    vscode.window.registerWebviewViewProvider(TodayProvider.id, new TodayProvider(app))
  );
  registerCommands(app);
  await tracker.start();
  refresh();
  // Not waited for: activation would otherwise last until somebody answers.
  void greet(app).catch(reportProblem);
}

/** The store is not in `subscriptions`, because its last write has to be waited for. */
export async function deactivate(): Promise<void> {
  running?.tracker.dispose();
  await running?.store.close();
  running = undefined;
}
