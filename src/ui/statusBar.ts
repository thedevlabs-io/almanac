import * as vscode from "vscode";
import { correctedSeconds } from "../core/corrections";
import { duration, plural } from "../core/format";
import { dailyProgress, streakOf } from "../core/goals";
import { byHand } from "./parts";
import { today, type App } from "./screen";

const STATE_ICONS = { counting: "$(check)", stopped: "$(circle-slash)", paused: "$(debug-pause)" } as const;

export class StatusBar {
  private readonly item = vscode.window.createStatusBarItem("almanac.status", vscode.StatusBarAlignment.Right, 100);

  constructor(private readonly app: App) {
    this.item.name = "Almanac";
    this.item.command = "almanac.open";
  }

  refresh(): void {
    const { settings, store, tracker } = this.app;
    const { current } = settings;
    if (!current.statusBar) {
      this.item.hide();
      return;
    }
    const date = today();
    const tracked = duration(store.day(date).activeSeconds);
    const hand = byHand(correctedSeconds(store.corrections, date, date));
    const streak = streakOf(store.days, current.goals, current.streakMinMinutes, date);
    const goal = dailyProgress(store.days, store.corrections, current.goals, date);
    const status = tracker.status();
    const lines = [
      "**Almanac**",
      `Today: ${tracked}${hand ? `, and ${hand}` : ""}`,
      ...(goal ? [goal.met ? "Daily goal: done" : `Daily goal: ${duration(goal.left)} left of ${duration(goal.target)}`] : []),
      streak.current > 0 ? `Streak: ${plural(streak.current, "day")}` : "No streak yet",
      `${STATE_ICONS[status.state]} ${status.reason}`,
      "Click for the dashboard.",
    ];
    this.item.text = `${status.state === "paused" ? "$(debug-pause)" : "$(watch)"} ${tracked}${
      streak.current > 0 ? ` $(flame) ${streak.current}` : ""
    }`;
    this.item.tooltip = new vscode.MarkdownString(lines.join("\n\n"), true);
    this.item.accessibilityInformation = {
      label: `Almanac: ${tracked} today, streak of ${plural(streak.current, "day")}`,
    };
    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
  }
}
