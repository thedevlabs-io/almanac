import * as vscode from "vscode";
import { cleanSettings, type Settings } from "../core/settings";

const SECTION = "almanac";

/** The current settings as a field, because the paths that run on every keystroke read them. */
export class SettingsCache {
  current: Settings = read();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly subscription = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration(SECTION)) {
      this.current = read();
      this.changed.fire();
    }
  });

  dispose(): void {
    this.subscription.dispose();
    this.changed.dispose();
  }
}

function read(): Settings {
  const config = vscode.workspace.getConfiguration(SECTION);
  return cleanSettings((key) => config.get(key));
}

/** Saves a setting for the user, not for the workspace, so nothing ends up in a repository. */
export async function saveSetting(key: string, value: unknown): Promise<void> {
  await vscode.workspace.getConfiguration(SECTION).update(key, value, vscode.ConfigurationTarget.Global);
}

/** Whether somebody chose a value, rather than it being the default. */
export function isSetByHand(key: string): boolean {
  const found = vscode.workspace.getConfiguration(SECTION).inspect(key);
  return found?.globalValue !== undefined || found?.workspaceValue !== undefined;
}
