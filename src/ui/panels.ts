import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { readCorrection, type CorrectionInput } from "../core/corrections";
import { reportCsv } from "../core/csv";
import { isDayKey } from "../core/day";
import { isId } from "../core/extras";
import { parseRange, resolveRange, stepRange, type RangeChoice } from "../core/range";
import type { ImportMode, ImportPreview } from "../core/transfer";
import { dashboardView, DASHBOARD_TABS, type DashboardState } from "./dashboardView";
import type { View } from "./html";
import { importView } from "./importView";
import { printPage } from "./printPage";
import { reportOf, reportView, REPORT_TABS, type ReportState } from "./reportView";
import { isElsewhere, openPanel, Screen, today, type App, type Message } from "./screen";
import { todayView } from "./todayView";

/** Commands that a button in a webview may run. A message cannot name any other. */
const OPENS: Record<string, string> = {
  open: "almanac.open",
  report: "almanac.report",
  tour: "almanac.tour",
  import: "almanac.import",
  export: "almanac.export",
  pause: "almanac.pause",
  resume: "almanac.resume",
  setGoals: "almanac.setGoals",
};

/** Far more than a repository has folders, and few enough to test against every day. */
const MOST_FILTERS = 500;

/** What every screen with a range can do. Returns the new choice, or undefined when it was something else. */
function rangeFrom(message: Message, choice: RangeChoice): RangeChoice | undefined {
  if (message.type === "step") {
    return stepRange(choice, today(), message.value === "1" ? 1 : -1);
  }
  if (message.type !== "range") {
    return undefined;
  }
  if (message.value === "custom") {
    // Starts from what is on screen, and the dates can then be changed.
    const { from, to } = resolveRange(choice, today());
    return { kind: "custom", from, to };
  }
  return parseRange(
    typeof message.value === "string" ? { kind: message.value } : { ...(message.value as object), kind: "custom" }
  );
}

async function shared(message: Message): Promise<boolean> {
  if (message.type === "open" && typeof message.value === "string") {
    const command = Object.hasOwn(OPENS, message.value) ? OPENS[message.value] : undefined;
    if (command) {
      await vscode.commands.executeCommand(command);
    }
    return true;
  }
  if (message.type === "dayOff" && isDayKey(message.value)) {
    await vscode.commands.executeCommand("almanac.dayOff", message.value);
    return true;
  }
  return false;
}

export class Dashboard {
  private static open: Dashboard | undefined;
  private readonly screen: Screen;
  private readonly state: Pick<DashboardState, "tab" | "choice" | "day" | "correct" | "formId"> = {
    formId: randomUUID(),
    tab: "overview",
    choice: { kind: "week" },
  };

  private constructor(
    private readonly app: App,
    readonly panel: vscode.WebviewPanel
  ) {
    this.screen = new Screen(app, panel, "dashboard", () => this.view(), (message) => this.handle(message));
    panel.onDidDispose(() => (Dashboard.open = undefined));
  }

  static show(app: App, tab?: DashboardState["tab"], choice?: RangeChoice): void {
    const existing = Dashboard.open;
    const dashboard = existing ?? new Dashboard(app, openPanel(app, "almanac.dashboard", "Almanac"));
    Dashboard.open = dashboard;
    if (tab) {
      dashboard.state.tab = tab;
      dashboard.state.correct = undefined;
    }
    dashboard.state.choice = choice ?? dashboard.state.choice;
    existing?.panel.reveal();
    dashboard.screen.show();
  }

  private view(): View {
    // A range is kept as a choice and not as dates, so "this week" moves on at midnight.
    return dashboardView({
      ...this.state,
      days: this.app.store.days,
      corrections: this.app.store.corrections,
      elsewhere: isElsewhere(),
      settings: this.app.settings.current,
      today: today(),
    });
  }

  private async handle(message: Message): Promise<void> {
    const { type, value } = message;
    const choice = rangeFrom(message, this.state.choice);
    if (choice) {
      this.state.choice = choice;
    } else if (type === "tab") {
      this.state.tab = DASHBOARD_TABS.find((tab) => tab.value === value)?.value ?? this.state.tab;
    } else if (type === "day") {
      this.state.day = isDayKey(value) && value !== this.state.day ? value : undefined;
    } else if (type === "correct" && isDayKey(value)) {
      this.state.tab = "corrections";
      this.state.correct = value;
    } else if (type === "correct") {
      return this.correct(value);
    } else if (type === "deleteCorrection") {
      return this.deleteCorrection(value);
    } else if (await shared(message)) {
      return;
    }
    this.screen.show();
  }

  private async deleteCorrection(id: unknown): Promise<void> {
    const { store } = this.app;
    const correction = store.corrections.find((each) => each.id === id);
    if (!correction) {
      return;
    }
    await store.removeCorrection(correction.id);
    this.screen.show();
    const undo = "Undo";
    if ((await vscode.window.showInformationMessage("The correction is deleted.", undo)) === undo) {
      // Under a new id, because the old one stays deleted for any later import.
      await store.addCorrection({ ...correction, id: randomUUID() });
      this.screen.show();
    }
  }

  private async correct(value: unknown): Promise<void> {
    const { store } = this.app;
    const correction = readCorrection((value ?? {}) as CorrectionInput, {
      days: store.days,
      corrections: store.corrections,
      today: today(),
      oldest: store.oldest,
      id: isId((value as { id?: unknown } | undefined)?.id) ? (value as { id: string }).id : randomUUID(),
    });
    if (store.corrections.some(({ id }) => id === (value as { id?: unknown } | undefined)?.id)) {
      // Sent twice before the page could answer. It is saved.
      return;
    }
    if ("problem" in correction) {
      this.screen.problem(correction.problem);
      return;
    }
    await store.addCorrection(correction);
    this.state.correct = undefined;
    this.state.formId = randomUUID();
    const { from, to } = resolveRange(this.state.choice, today());
    if (correction.date < from || correction.date > to) {
      // Saved into a week that is not on screen would look like not saved.
      this.state.choice = { kind: "week", anchor: correction.date };
    }
    this.screen.show(true);
  }
}

export class ReportPanel {
  private static open: ReportPanel | undefined;
  private readonly screen: Screen;
  private readonly state: { tab: ReportState["tab"]; choice: RangeChoice; filter: string[] } = {
    tab: "clients",
    choice: { kind: "month" },
    filter: [],
  };

  private constructor(
    private readonly app: App,
    readonly panel: vscode.WebviewPanel
  ) {
    this.screen = new Screen(app, panel, "report", () => reportView(this.full), (message) => this.handle(message));
    panel.onDidDispose(() => (ReportPanel.open = undefined));
  }

  static show(app: App): ReportPanel {
    const existing = ReportPanel.open;
    const report = existing ?? new ReportPanel(app, openPanel(app, "almanac.report", "Almanac report"));
    ReportPanel.open = report;
    existing?.panel.reveal();
    report.screen.show();
    return report;
  }

  private get full(): ReportState {
    return {
      ...this.state,
      days: this.app.store.days,
      corrections: this.app.store.corrections,
      settings: this.app.settings.current,
      today: today(),
    };
  }

  private async handle(message: Message): Promise<void> {
    const { type, value } = message;
    const choice = rangeFrom(message, this.state.choice);
    if (choice) {
      this.state.choice = choice;
    } else if (type === "tab") {
      this.state.tab = REPORT_TABS.find((tab) => tab.value === value)?.value ?? this.state.tab;
    } else if (type === "filter") {
      const keys = Array.isArray(value) ? value.filter((key): key is string => typeof key === "string") : [];
      this.state.filter = keys.slice(0, MOST_FILTERS);
    } else if (type === "clearFilter") {
      this.state.filter = [];
    } else if (type === "rate" && typeof value === "string") {
      await vscode.commands.executeCommand("almanac.setRate", value);
    } else if (type === "exportCsv") {
      return this.exportCsv();
    } else if (type === "exportPrint") {
      return this.exportPrint();
    } else if (await shared(message)) {
      return;
    }
    this.screen.show();
  }

  /** The name says what is in it, so a narrowed report is not taken for a whole one months later. */
  private fileName(extension: string): string {
    const { range, filter } = reportOf(this.full);
    return `almanac-${range.from}-to-${range.to}${filter.length > 0 ? "-filtered" : ""}.${extension}`;
  }

  async exportCsv(): Promise<void> {
    await this.app.store.sync();
    const text = reportCsv(reportOf(this.full));
    await saveFile("Save the report as CSV", this.fileName("csv"), { "CSV file": ["csv"] }, text);
  }

  async exportPrint(): Promise<void> {
    await this.app.store.sync();
    const report = reportOf(this.full);
    const settings = this.app.settings.current;
    const font = async (name: string): Promise<string> =>
      Buffer.from(
        await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.app.context.extensionUri, "media", "fonts", name))
      ).toString("base64");
    const text = printPage(report, settings, { text: await font("geist.woff2"), mono: await font("geist-mono.woff2") });
    const saved = await saveFile("Save the report to print", this.fileName("html"), { "Web page": ["html"] }, text, "Open to print");
    if (saved && !(await vscode.env.openExternal(saved))) {
      void vscode.window.showWarningMessage(`The report could not be opened. It is saved at ${saved.fsPath}`);
    }
  }
}

/** Asks where to, and writes it. Returns the file when `action` was then chosen. */
export async function saveFile(
  title: string,
  name: string,
  filters: Record<string, string[]>,
  text: string,
  action?: string
): Promise<vscode.Uri | undefined> {
  // Not in the repository, where a file with every client in it is soon committed.
  const defaultUri = vscode.Uri.file(path.join(homedir(), name));
  const target = await vscode.window.showSaveDialog({ title, defaultUri, filters });
  if (!target) {
    return undefined;
  }
  await vscode.workspace.fs.writeFile(target, Buffer.from(text, "utf8"));
  // A browser on another computer cannot open the file, so there it is only said where it is.
  const far = isElsewhere();
  const how = vscode.workspace.getWorkspaceFolder(target) ? " Download it from the Explorer to open it." : " Download it from there to open it.";
  const where = far ? `Saved on the machine that runs this workspace, to ${target.fsPath}.${how}` : `Saved to ${target.fsPath}`;
  const actions = action && !far ? [action] : [];
  const choice = await vscode.window.showInformationMessage(where, ...actions);
  return choice && choice === action ? target : undefined;
}

/** The sidebar. VS Code makes it when it is opened, and again after it was hidden. */
export class TodayProvider implements vscode.WebviewViewProvider {
  static readonly id = "almanac.today";
  private choice: RangeChoice = { kind: "week" };

  constructor(private readonly app: App) {}

  resolveWebviewView(host: vscode.WebviewView): void {
    const { store, settings, tracker } = this.app;
    const screen: Screen = new Screen(
      this.app,
      host,
      "today",
      () =>
        todayView({
          days: store.days,
          corrections: store.corrections,
          settings: settings.current,
          today: today(),
          choice: this.choice,
          status: tracker.status(),
          project: tracker.project(),
        }),
      async (message) => {
        this.choice = rangeFrom(message, this.choice) ?? this.choice;
        if (!(await shared(message))) {
          screen.show();
        }
      }
    );
  }
}

/** Shows what an import would do, and resolves to what was chosen. Closing it is choosing nothing. */
export function askAboutImport(
  app: App,
  name: string,
  preview: ImportPreview
): Promise<ImportMode | undefined> {
  return new Promise((resolve) => {
    const panel = openPanel(app, "almanac.importPreview", "Import into Almanac");
    panel.onDidDispose(() => resolve(undefined));
    new Screen(app, panel, "import", () => importView(name, preview), ({ type, value }) => {
      if (type === "import" && (value === "merge" || value === "replace")) {
        resolve(value);
        panel.dispose();
      } else if (type === "cancel") {
        panel.dispose();
      }
    });
  });
}
