import * as path from "node:path";
import * as vscode from "vscode";
import { dateText, isDayKey } from "./core/day";
import { cleanText, MAX_NAME } from "./core/extras";
import { duration, plural } from "./core/format";
import { clientOf } from "./core/report";
import { WEEKDAY_IDS, withEntry } from "./core/settings";
import { ImportProblem, MAX_IMPORT_BYTES, readExport } from "./core/transfer";
import { own } from "./core/maps";
import { saveSetting } from "./tracking/settings";
import { showIntroduction } from "./ui/onboarding";
import { askAboutImport, Dashboard, ReportPanel, saveFile, TodayProvider } from "./ui/panels";
import { reportProblem, today, type App } from "./ui/screen";
import { chooseWindowMode } from "./ui/windowMode";

const JSON_FILE = { "JSON file": ["json"] };

export function registerCommands(app: App): void {
  const commands: Record<string, (argument?: unknown) => unknown> = {
    "almanac.open": () => Dashboard.show(app),
    "almanac.today": () => vscode.commands.executeCommand(`${TodayProvider.id}.focus`),
    "almanac.review": () => Dashboard.show(app, "review", { kind: "week" }),
    "almanac.correct": () => Dashboard.show(app, "corrections"),
    "almanac.report": () => ReportPanel.show(app),
    "almanac.exportCsv": () => ReportPanel.show(app).exportCsv(),
    "almanac.printReport": () => ReportPanel.show(app).exportPrint(),
    "almanac.tour": () => showIntroduction(),
    "almanac.why": () => explainClock(app),
    "almanac.pause": () => setTracking(false),
    "almanac.resume": () => setTracking(true),
    "almanac.setGoals": () => setGoals(app),
    "almanac.dayOff": (date) => toggleDayOff(app, date),
    "almanac.setClient": () => setClient(app),
    "almanac.setRate": (client) => setRate(app, client),
    "almanac.windowMode": () => chooseWindowMode(app),
    "almanac.export": () => exportData(app),
    "almanac.import": () => importData(app),
    "almanac.reset": () => deleteEverything(app),
  };
  for (const [id, run] of Object.entries(commands)) {
    app.context.subscriptions.push(
      vscode.commands.registerCommand(id, async (argument?: unknown) => {
        try {
          await run(argument);
        } catch (error) {
          reportProblem(error);
        }
      })
    );
  }
}

async function explainClock({ tracker }: App): Promise<void> {
  const { state, reason } = tracker.status();
  const settings = "Open settings";
  const words = { counting: "Almanac is counting.", stopped: "Almanac is not counting.", paused: "Almanac is paused." };
  if ((await vscode.window.showInformationMessage(`${words[state]} ${reason}`, settings)) === settings) {
    await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:thedevlabs-io.almanac");
  }
}

async function setTracking(on: boolean): Promise<void> {
  await saveSetting("enabled", on);
  void vscode.window.showInformationMessage(on ? "Almanac is tracking again." : "Almanac is paused. What it has recorded is kept.");
}

/** Asks for one number. Empty means none, and undefined means the box was closed. */
async function askNumber(
  title: string,
  prompt: string,
  value: number | undefined,
  most: number
): Promise<number | "none" | undefined> {
  const text = await vscode.window.showInputBox({
    title,
    prompt,
    value: value === undefined ? "" : String(Number(value.toFixed(2))),
    validateInput: (input) => {
      const number = toNumber(input);
      return input.trim() === "" || (number !== undefined && number <= most)
        ? undefined
        : `Enter a number from 0 to ${most.toLocaleString("en")}, or nothing.`;
    },
  });
  return text === undefined ? undefined : text.trim() === "" ? "none" : toNumber(text);
}

/** `7.5` or `7,5`. */
function toNumber(text: string): number | undefined {
  const value = text.trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : undefined;
}

async function setGoals({ settings }: App): Promise<void> {
  const { goals } = settings.current;
  const daily = await askNumber(
    "Daily goal (1 of 3)",
    "Hours to work on a working day. Leave empty for no daily goal.",
    goals.dailySeconds / 3600 || undefined,
    24
  );
  if (daily === undefined) {
    return;
  }
  const weekly = await askNumber(
    "Weekly goal (2 of 3)",
    "Hours to work from Monday to Sunday. Leave empty for no weekly goal.",
    goals.weeklySeconds / 3600 || undefined,
    168
  );
  if (weekly === undefined) {
    return;
  }
  const items = WEEKDAY_IDS.map((id, index) => ({
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    picked: goals.weekdaysOff.has(index),
  }));
  const off = await vscode.window.showQuickPick(items, {
    title: "Days off (3 of 3)",
    placeHolder: "Days with no goal. They do not break a streak.",
    canPickMany: true,
  });
  if (off === undefined) {
    return;
  }
  await saveSetting("goals.dailyHours", daily === "none" ? 0 : daily);
  await saveSetting("goals.weeklyHours", weekly === "none" ? 0 : weekly);
  await saveSetting("goals.daysOff", off.map(({ id }) => id));
}

async function toggleDayOff({ settings }: App, argument: unknown): Promise<void> {
  const date = isDayKey(argument) ? argument : today();
  const { goals } = settings.current;
  const dates = new Set(goals.datesOff);
  const adding = !dates.delete(date);
  if (adding) {
    dates.add(date);
  }
  await saveSetting("goals.datesOff", [...dates].sort());
  void vscode.window.showInformationMessage(
    adding ? `${dateText(date)} is a day off. It does not break your streak.` : `${dateText(date)} is no longer marked as a day off.`
  );
}

async function setClient({ settings, tracker }: App): Promise<void> {
  const repo = tracker.projects.current()?.repo;
  if (!repo) {
    void vscode.window.showWarningMessage("Open a folder first, so Almanac knows which repository you mean.");
    return;
  }
  const { clients } = settings.current.billing;
  const text = await vscode.window.showInputBox({
    title: `Client for ${repo}`,
    prompt: "Repositories with the same client are billed together. Leave empty for none.",
    value: own(clients, repo) ?? "",
  });
  if (text === undefined) {
    return;
  }
  const client = cleanText(text, MAX_NAME);
  await saveSetting("clients", withEntry(clients, repo, client || undefined));
  void vscode.window.showInformationMessage(client ? `${repo} now reports as ${client}.` : `${repo} no longer has a client.`);
}

async function setRate(app: App, argument: unknown): Promise<void> {
  const { billing } = app.settings.current;
  const client = typeof argument === "string" && argument ? argument : await pickClient(app);
  if (!client) {
    return;
  }
  const rate = await askNumber(
    `Hourly rate for ${client}`,
    `In ${billing.currency}, which almanac.report.currency can change. Leave empty for no rate.`,
    own(billing.rates, client),
    1_000_000
  );
  if (rate !== undefined) {
    await saveSetting("report.rates", withEntry(billing.rates, client, rate === "none" ? undefined : rate));
  }
}

async function pickClient({ settings, store }: App): Promise<string | undefined> {
  const { clients, rates } = settings.current.billing;
  const names = new Set([
    ...Object.values(store.days).flatMap((day) => Object.keys(day.projects).map((repo) => clientOf(repo, clients))),
    ...Object.keys(rates),
  ]);
  if (names.size === 0) {
    void vscode.window.showInformationMessage("There is no client yet. Work in a repository first.");
    return undefined;
  }
  return vscode.window.showQuickPick([...names].sort((a, b) => a.localeCompare(b)), { title: "Set the rate for which client?" });
}

async function exportData({ store }: App): Promise<void> {
  await saveFile("Export Almanac data", `almanac-export-${today()}.json`, JSON_FILE, await store.export());
}

async function importData(app: App): Promise<void> {
  const [target] = (await vscode.window.showOpenDialog({ title: "Import an Almanac export", filters: JSON_FILE, canSelectMany: false })) ?? [];
  if (!target) {
    return;
  }
  const { size } = await vscode.workspace.fs.stat(target);
  if (size > MAX_IMPORT_BYTES) {
    throw new ImportProblem("This file is too big to be an Almanac export.");
  }
  const text = Buffer.from(await vscode.workspace.fs.readFile(target)).toString("utf8");
  const file = readExport(text, today());
  const preview = await app.store.previewImport(file);
  const mode = await askAboutImport(app, path.basename(target.fsPath), preview);
  if (!mode) {
    return;
  }
  const backup = await app.store.import(file, mode);
  Dashboard.show(app);
  void vscode.window.showInformationMessage(
    `${mode === "merge" ? "Merged" : "Replaced"}. Almanac now holds ${duration(
      Object.values(app.store.days).reduce((sum, day) => sum + day.activeSeconds, 0)
    )} over ${plural(Object.values(app.store.days).filter((day) => day.activeSeconds > 0).length, "day")}. What was here before is in ${backup}`
  );
}

async function deleteEverything({ store }: App): Promise<void> {
  const confirm = "Delete everything";
  const choice = await vscode.window.showWarningMessage(
    "Delete everything Almanac has recorded?",
    {
      modal: true,
      detail:
        "This deletes tracked days, imports, corrections, and the copies Almanac made before upgrades and imports. It cannot be undone. Files you exported stay where you saved them.",
    },
    confirm
  );
  if (choice === confirm) {
    await store.clear();
    void vscode.window.showInformationMessage("Almanac's data is deleted.");
  }
}
