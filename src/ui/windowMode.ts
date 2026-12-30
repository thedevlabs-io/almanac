import * as vscode from "vscode";
import { isSetByHand, saveSetting } from "../tracking/settings";
import type { App } from "./screen";

const ASKED = "almanac.windowModeAsked";
const SETTING = "concurrentProjects";
const SPLIT = "Split by focus";
const EACH = "Count each window";

async function choose(concurrent: boolean): Promise<void> {
  await saveSetting(SETTING, concurrent);
  void vscode.window.showInformationMessage(
    concurrent
      ? "Almanac now times each repository in its own window. Together they can be more than your day."
      : "Almanac now divides time between windows by focus. Repositories add up to your day."
  );
}

export async function chooseWindowMode({ settings }: App): Promise<void> {
  const { concurrentProjects } = settings.current;
  const choice = await vscode.window.showQuickPick(
    [
      {
        label: SPLIT,
        concurrent: false,
        description: concurrentProjects ? "" : "current",
        detail: "An hour in two windows is one hour, divided by which window had focus.",
      },
      {
        label: EACH,
        concurrent: true,
        description: concurrentProjects ? "current" : "",
        detail: "A repository goes on counting while something happens in its window. Two clients can have the same hour.",
      },
    ],
    {
      title: "How should time in several VS Code windows count?",
      placeHolder: "Only the window with focus adds to your day. This is about its repositories.",
    }
  );
  if (choice && choice.concurrent !== concurrentProjects) {
    await choose(choice.concurrent);
  }
}

/**
 * Asked once, when a second window first shows up, since that is when the choice
 * starts to matter. Not when it was made by hand already. With project tracking
 * off it means nothing yet, so the question waits.
 */
export async function offerWindowMode({ context, store, settings }: App): Promise<void> {
  if (!store.otherWindowSeen || !settings.current.trackProjects || context.globalState.get<boolean>(ASKED)) {
    return;
  }
  await context.globalState.update(ASKED, true);
  if (isSetByHand(SETTING)) {
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    "You have a second VS Code window open. Should Almanac divide an hour between their repositories, or count it for each? Almanac: Choose how several windows count can change this later.",
    SPLIT,
    EACH
  );
  if (choice) {
    await choose(choice === EACH);
  }
}
