import * as vscode from "vscode";
import { isElsewhere, type App } from "./screen";

const SEEN = "almanac.introShown";
const SEEN_2 = "almanac.whatsNew2";

export async function showIntroduction(): Promise<void> {
  try {
    await vscode.commands.executeCommand("workbench.action.openWalkthrough", "thedevlabs-io.almanac#almanac.welcome", false);
  } catch {
    // Some remote setups have no walkthroughs.
    await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:thedevlabs-io.almanac");
  }
}

/** One message, once: a welcome for a new install, or what changed for one that comes from 1.x. */
export async function greet({ context }: App): Promise<void> {
  const known = context.globalState.get<boolean>(SEEN);
  if (known && context.globalState.get<boolean>(SEEN_2)) {
    return;
  }
  await context.globalState.update(SEEN, true);
  await context.globalState.update(SEEN_2, true);
  const far = isElsewhere();
  const [text, ...actions] = known
    ? [`Almanac 2 has a sidebar, goals, a weekly review and hourly rates.${far ? "" : " Your history is all here, and still only on this computer."}`, "Open the sidebar", "Open the dashboard"]
    : [`Almanac now counts how you work. Nothing leaves ${far ? "the machine that runs this workspace" : "this computer"}.`, "Show me how it works", "Open the sidebar"];
  const choice = await vscode.window.showInformationMessage(text ?? "", ...actions);
  if (choice === "Show me how it works") {
    await showIntroduction();
  } else if (choice) {
    await vscode.commands.executeCommand(choice === "Open the sidebar" ? "almanac.today" : "almanac.open");
  }
}
