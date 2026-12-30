// Loads the built extension against a stand-in for the VS Code API and works in
// it for a while. It finds mistakes in the wiring that unit tests cannot: an
// event nobody listens to, a command that does nothing, a message no one reads.
//
// The clock is moved by hand, so hours pass in a second and nothing depends on
// how fast the computer is.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import Module, { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const MINUTE = 60 * 1000;
const manifest = JSON.parse(await fs.readFile("package.json", "utf8"));
const step = (text) => console.log(`ok  ${text}`);

/* Time: only setInterval and Date are ours. A write is still a real write. */

const RealDate = Date;
const pending = new Set();
const start = new RealDate();
start.setHours(9, 0, 0, 0);
let now = start.getTime();
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return now;
  }
};
globalThis.setInterval = (run, every) => {
  const timer = { run, every, next: now + every };
  pending.add(timer);
  return timer;
};
globalThis.clearInterval = (timer) => pending.delete(timer);

/** Lets time pass, ticking everything that is due, in order. */
async function pass(ms, during = () => {}) {
  for (const end = now + ms; now < end; ) {
    now = Math.min(end, ...[...pending].map((timer) => timer.next));
    during();
    for (const timer of [...pending]) {
      if (timer.next <= now) {
        timer.next += timer.every;
        timer.run();
      }
    }
    // What VS Code answers at once gets its turn before the next timer.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/* The stand-in */

const listeners = new Map();
const event = (name) => (handler) => {
  const all = listeners.get(name) ?? new Set();
  listeners.set(name, all.add(handler));
  return { dispose: () => all.delete(handler) };
};
const fire = (name, payload) => [...(listeners.get(name) ?? [])].forEach((handler) => handler(payload));
class EventEmitter {
  handlers = new Set();
  event = (handler) => {
    this.handlers.add(handler);
    return { dispose: () => this.handlers.delete(handler) };
  };
  fire(value) {
    [...this.handlers].forEach((handler) => handler(value));
  }
  dispose() {
    this.handlers.clear();
  }
}

const settings = new Map(Object.entries(manifest.contributes.configuration.properties).map(([key, { default: value }]) => [key, value]));
const chosen = new Map();
function set(key, value) {
  chosen.set(`almanac.${key}`, value);
  fire("config", { affectsConfiguration: (section) => section === "almanac" });
}

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "almanac-smoke-"));
const storage = path.join(temporary, "storage");
const repo = path.join(temporary, "acme");
const opened = path.join(repo, "apps", "web");
await fs.mkdir(path.join(repo, ".git"), { recursive: true });
await fs.mkdir(opened, { recursive: true });

const uri = (fsPath) => ({ fsPath, scheme: "file", toString: () => `file://${fsPath}` });
const commands = new Map();
const panels = [];
const said = [];
const answers = [];
const saved = [];
const contexts = [];
let sidebar;
let bar;
let focused = true;
let active = true;
let commits = [];
/** Whether there is still a window at the other end. A browser tab can be closed without a word. */
let connected = true;

/** A webview that keeps what it was given, and can be pressed. */
function webviewHost(id) {
  const [messages, dispose, change] = [new EventEmitter(), new EventEmitter(), new EventEmitter()];
  const host = {
    id,
    visible: true,
    posts: [],
    webview: {
      cspSource: "https://webview.example",
      asWebviewUri: (target) => ({ toString: () => `https://webview.example${target.fsPath}` }),
      onDidReceiveMessage: messages.event,
      postMessage: async (message) => host.posts.push(message),
    },
    onDidDispose: dispose.event,
    reveal() {},
    dispose: () => dispose.fire(),
    send: (type, value = "") => messages.fire({ type, value }),
    get body() {
      return host.posts.filter(({ type }) => type === "view").at(-1)?.body ?? "";
    },
  };
  return Object.assign(host, id === "view" ? { onDidChangeVisibility: change.event } : { onDidChangeViewState: change.event });
}

const answer = async (kind, ...said_) => {
  said.push([kind, ...said_]);
  const index = answers.findIndex(([wanted]) => wanted === kind);
  return index === -1 ? undefined : answers.splice(index, 1)[0][1];
};

const vscode = {
  ViewColumn: { Active: 1 },
  StatusBarAlignment: { Right: 2 },
  ConfigurationTarget: { Global: 1 },
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
  EventEmitter,
  MarkdownString: class {
    constructor(value) {
      this.value = value;
    }
  },
  Uri: { file: uri, joinPath: (base, ...parts) => uri(path.join(base.fsPath, ...parts)) },
  workspace: {
    workspaceFolders: [{ name: "web", uri: uri(opened), index: 0 }],
    getWorkspaceFolder: () => undefined,
    getConfiguration: (section) => ({
      get: (key) => chosen.get(`${section}.${key}`) ?? settings.get(`${section}.${key}`),
      inspect: (key) => ({ globalValue: chosen.get(`${section}.${key}`) }),
      update: async (key, value) => {
        assert.ok(settings.has(`${section}.${key}`), `${key} is not a setting`);
        set(key, value);
      },
    }),
    onDidChangeConfiguration: event("config"),
    onDidChangeTextDocument: event("textChange"),
    onDidSaveTextDocument: event("save"),
    onDidChangeWorkspaceFolders: event("folders"),
    onDidChangeNotebookDocument: event("notebook"),
    fs: {
      readFile: (target) => fs.readFile(target.fsPath),
      stat: (target) => fs.stat(target.fsPath),
      writeFile: async (target, data) => saved.push([target.fsPath, Buffer.from(data).toString("utf8")]),
    },
  },
  window: {
    get state() {
      return { focused, active };
    },
    activeTextEditor: undefined,
    activeNotebookEditor: undefined,
    activeTerminal: { name: "zsh" },
    tabGroups: { onDidChangeTabs: event("tabs"), onDidChangeTabGroups: event("tabGroups") },
    onDidChangeWindowState: event("windowState"),
    onDidChangeTextEditorSelection: event("selection"),
    onDidChangeTextEditorVisibleRanges: event("ranges"),
    onDidChangeActiveTextEditor: event("activeEditor"),
    onDidChangeActiveNotebookEditor: event("activeNotebook"),
    onDidChangeActiveTerminal: event("activeTerminal"),
    onDidOpenTerminal: event("openTerminal"),
    onDidStartTerminalShellExecution: event("shellStart"),
    onDidEndTerminalShellExecution: event("shellEnd"),
    createStatusBarItem: () => (bar = { show: () => (bar.visible = true), hide: () => (bar.visible = false), dispose() {} }),
    createWebviewPanel: (id) => {
      const panel = webviewHost(id);
      panels.push(panel);
      return panel;
    },
    registerWebviewViewProvider: (id, provider) => {
      assert.equal(id, manifest.contributes.views.almanac[0].id);
      sidebar = provider;
      return { dispose() {} };
    },
    showInformationMessage: (...args) => answer("info", ...args),
    showWarningMessage: (...args) => answer("warning", ...args),
    showErrorMessage: (...args) => answer("error", ...args),
    showQuickPick: async (items, options) => {
      const pick = await answer("pick", options);
      return typeof pick === "function" ? pick(items) : pick;
    },
    showInputBox: (options) => answer("input", options),
    showSaveDialog: (options) => answer("save", options),
    showOpenDialog: (options) => answer("open", options),
  },
  commands: {
    registerCommand: (id, run) => {
      commands.set(id, run);
      return { dispose: () => commands.delete(id) };
    },
    executeCommand: async (id, ...args) => {
      if (commands.has(id)) {
        return commands.get(id)(...args);
      }
      if (!connected) {
        return new Promise(() => {});
      }
      return id === "setContext" ? undefined : contexts.push([id, ...args]);
    },
  },
  debug: {
    onDidChangeActiveStackItem: event("stack"),
    onDidStartDebugSession: event("debugStart"),
    onDidTerminateDebugSession: event("debugEnd"),
  },
  tasks: { onDidStartTask: event("taskStart"), onDidEndTask: event("taskEnd") },
  UIKind: { Desktop: 1, Web: 2 },
  ExtensionKind: { UI: 1, Workspace: 2 },
  env: { uiKind: 1, remoteName: undefined, openExternal: async (target) => Boolean(contexts.push(["external", target.fsPath])) },
  extensions: {
    getExtension: () => ({
      isActive: true,
      exports: {
        getAPI: () => ({
          repositories: [{ getConfig: async () => "me@example.com", log: async () => commits }],
        }),
      },
    }),
  },
};

const load = Module._load;
Module._load = (request, ...rest) => (request === "vscode" ? vscode : load(request, ...rest));
const { activate, deactivate } = createRequire(import.meta.url)("../dist/extension.js");

const memory = new Map();
const context = {
  subscriptions: [],
  globalStorageUri: uri(storage),
  extensionUri: uri(process.cwd()),
  globalState: { get: (key) => memory.get(key), update: async (key, value) => memory.set(key, value) },
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const run = async (id, ...args) => {
  await commands.get(`almanac.${id}`)(...args);
  await settle();
};
const day = () => JSON.parse(store()).days[localDay()] ?? { activeSeconds: 0 };
const localDay = () => `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
let text = '{"days":{}}';
const store = () => text;
/** Waits for the write that follows two seconds after a tick, by exporting, which flushes. */
async function written() {
  answers.push(["save", uri(path.join(temporary, "export.json"))]);
  await run("export");
  text = await fs.readFile(path.join(storage, "activity.json"), "utf8").catch(() => text);
  return day();
}
const window = (state) => {
  ({ focused = focused, active = active } = state);
  fire("windowState", { focused, active });
};

try {
  /* A window that was restored: VS Code says it is active, and nobody is there. */
  commits = [
    { hash: "a1", authorDate: start, authorEmail: "ME@example.com" },
    { hash: "a1", authorDate: start, authorEmail: "me@example.com" },
    { hash: "b2", authorDate: start, authorEmail: "somebody@example.com" },
  ];
  await activate(context);
  await settle();
  for (const { command } of manifest.contributes.commands) {
    assert.ok(commands.has(command), `${command} is not registered`);
  }
  assert.equal(commands.size, manifest.contributes.commands.length);
  step(`all ${commands.size} commands are registered`);
  assert.equal(said.filter(([kind]) => kind === "info").length, 1, "one message on a first start");
  assert.equal((await written()).commits, 1, "a commit counts once, and only your own");
  step("commits are your own, each once");

  await pass(100 * 1000);
  window({ active: false });
  await pass(60 * MINUTE);
  assert.equal((await written()).activeSeconds, 0);
  step("a restored window that nobody touches credits nothing");

  /* A terminal, and no other sign than VS Code's own flag. */
  window({ active: true });
  await pass(20 * MINUTE);
  let now_ = await written();
  assert.equal(now_.activeSeconds, 20 * 60);
  assert.deepEqual(Object.keys(now_.signals), ["terminal"]);
  assert.deepEqual(now_.projects.acme.folders, { "apps/web": 20 * 60 });
  assert.equal(now_.sessions, 1);
  step("work in a terminal alone is all counted, under its repository and folder");

  /* Output goes on after the person has gone. */
  window({ active: false });
  let chunks;
  const more = [];
  fire("shellStart", { execution: { read: async function* () { while (chunks !== null) { yield await new Promise((resolve) => more.push(resolve)); } } } });
  const print = () => more.splice(0).forEach((resolve) => resolve("output"));
  const before = now_.activeSeconds;
  for (let minute = 0; minute < 60; minute += 1) {
    await pass(MINUTE);
    print();
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  const carried = (await written()).activeSeconds - before;
  assert.ok(Math.abs(carried - 30 * 60) <= 60, `output carried the clock for ${carried} seconds`);
  step("output extends the clock to twice the idle window, and no further");

  await run("why");
  assert.match(said.at(-1)[1], /not counting.*Only the terminal is active/);
  step("the reason for a stopped clock is the real one");

  /* Focus */
  window({ active: true });
  await pass(MINUTE);
  const there = (await written()).activeSeconds;
  window({ focused: false, active: false });
  await pass(5 * MINUTE);
  assert.equal((await written()).activeSeconds, there);
  step("a window without focus credits nothing");

  /* A browser tab that is closed, or a computer that sleeps with a remote window
     open. The extension runs on for hours, and the last it heard was "in use". */
  window({ focused: true, active: true });
  await pass(MINUTE);
  const last = (await written()).activeSeconds;
  assert.equal(last - there, 60);
  connected = false;
  await pass(3 * 60 * MINUTE);
  assert.ok((await written()).activeSeconds - last <= 15, "a window that is gone was counted");
  /* What was typed into a tab without a connection arrives when it is back, and nobody may be there by then. */
  window({ active: false });
  fire("selection", { kind: 1 });
  window({ focused: false });
  window({ focused: true });
  connected = true;
  await pass(20 * MINUTE);
  assert.ok((await written()).activeSeconds - last <= 15, "old keys were counted as new ones");
  window({ active: true });
  await pass(MINUTE);
  const back = (await written()).activeSeconds;
  assert.ok(back - last >= 30, "and it counts again once it is back");
  window({ focused: false, active: true });
  await pass(60 * MINUTE);
  assert.equal((await written()).activeSeconds, back);
  step("a window that is closed or cut off without a word credits nothing, nor does a browser tab in the background");
  window({ focused: true });
  await pass(MINUTE);
  window({ focused: false, active: false });
  await pass(MINUTE);
  now_ = await written();
  const repoBefore = now_.projects.acme.seconds;

  set("concurrentProjects", true);
  fire("taskEnd", {});
  connected = false;
  await pass(60 * MINUTE);
  assert.ok((await written()).projects.acme.seconds - repoBefore <= 15, "the repository of a window that is gone was counted");
  connected = true;
  window({ focused: true, active: true });
  await pass(MINUTE);
  window({ focused: false, active: false });
  await pass(MINUTE);
  const repoThere = (await written()).projects.acme.seconds;
  const dayThere = day().activeSeconds;
  fire("taskEnd", {});
  await pass(5 * MINUTE);
  now_ = await written();
  assert.equal(now_.activeSeconds, dayThere, "the day is not longer for it");
  assert.equal(now_.projects.acme.seconds - repoThere, 5 * 60);
  step("with almanac.concurrentProjects, its repository goes on and the day does not");
  set("concurrentProjects", false);

  /* The computer sleeps. */
  window({ focused: true, active: true });
  await pass(MINUTE);
  const awake = (await written()).activeSeconds;
  now += 3 * 60 * MINUTE;
  for (const timer of pending) timer.next = now + 1;
  await pass(1);
  assert.equal((await written()).activeSeconds, awake, "three hours asleep are not even one tick");
  step("a computer that slept earns nothing for it");

  /* Settings that leave the terminal out, and pausing. */
  set("countTerminal", false);
  await pass(20 * MINUTE);
  const drained = (await written()).activeSeconds;
  await pass(30 * MINUTE);
  assert.equal((await written()).activeSeconds, drained);
  step("almanac.countTerminal turned off counts no terminal, under any name");
  set("countTerminal", true);
  await run("pause");
  await pass(10 * MINUTE);
  assert.equal((await written()).activeSeconds, drained);
  assert.match(bar.text, /debug-pause/);
  await run("resume");
  await pass(MINUTE);
  assert.ok((await written()).activeSeconds > drained);
  step("pause stops everything and resume starts it again");

  /* An editor: what a person does, and what software does. */
  const document = { uri: uri(path.join(opened, "secret-name.ts")), languageId: "typescript" };
  vscode.window.activeTextEditor = { document };
  fire("activeEditor", vscode.window.activeTextEditor);
  const language = (await written()).languages?.typescript ?? 0;
  await pass(5 * MINUTE);
  fire("textChange", { document, contentChanges: [{}] });
  fire("save", document);
  now_ = await written();
  assert.equal(now_.languages.typescript - language, 5 * 60);
  assert.deepEqual([now_.edits, now_.saves, now_.files], [1, 1, 1]);
  step("a file counts by its language, with edits, saves and files as bare numbers");

  /* Screens */
  await run("open");
  const dashboard = panels.at(-1);
  assert.match(dashboard.webview.html, /Content-Security-Policy/);
  dashboard.send("ready");
  assert.match(dashboard.body, /acme/);
  dashboard.send("tab", "corrections");
  await settle();
  const form = { date: localDay(), direction: "add", hours: "1", minutes: "0", repo: "acme", note: "Call" };
  dashboard.send("correct", { ...form, direction: "remove", hours: "24" });
  await settle();
  assert.match(dashboard.posts.at(-1).text, /is there to remove/);
  dashboard.send("correct", form);
  await settle();
  assert.match(dashboard.body, /\+1h</);
  for (const [type, value] of [["tab", "__proto__"], ["open", "constructor"], ["open", "workbench.action.quit"], ["day", "x"], ["range", { from: 1 }], ["rate", 7], ["nonsense"]]) {
    dashboard.send(type, value);
  }
  await settle();
  assert.ok(!contexts.some(([id]) => id === "workbench.action.quit"), "a message ran a command that is not on the list");
  step("the dashboard answers its buttons, takes a correction, and ignores nonsense");

  const view = webviewHost("view");
  sidebar.resolveWebviewView(view);
  view.send("ready");
  assert.match(view.body, /Counting/);
  assert.match(view.body, /acme/);
  answers.push(["input", "4"], ["input", ""], ["pick", (items) => items.slice(5)]);
  view.send("open", "setGoals");
  await settle();
  assert.deepEqual([chosen.get("almanac.goals.dailyHours"), chosen.get("almanac.goals.weeklyHours")], [4, 0]);
  assert.deepEqual(chosen.get("almanac.goals.daysOff"), ["saturday", "sunday"]);
  view.send("dayOff", localDay());
  await settle();
  assert.deepEqual(chosen.get("almanac.goals.datesOff"), [localDay()]);
  assert.match(view.body, /Day off/);
  step("the sidebar shows the clock and sets goals and days off");

  /* Reports */
  answers.push(["input", "=Acme"], ["input", "90"]);
  await run("setClient");
  await run("setRate", "=Acme");
  answers.push(["save", uri(path.join(temporary, "report.csv"))]);
  await run("exportCsv");
  assert.match(saved.at(-1)[1], new RegExp(`${localDay()},"'=Acme",acme,.*,1\\.00,90\\.00,.*,USD`));
  answers.push(["save", uri(path.join(temporary, "report.html"))], ["info", "Open to print"]);
  await run("printReport");
  assert.match(saved.at(-1)[1], /font\/woff2;base64,.{1000}/);
  assert.equal(contexts.at(-1)[0], "external");
  for (const elsewhere of [{ uiKind: 2 }, { remoteName: "ssh-remote" }]) {
    Object.assign(vscode.env, { uiKind: 1, remoteName: undefined }, elsewhere);
    const opened_ = contexts.length;
    answers.push(["save", uri(path.join(temporary, "report.html"))]);
    await run("printReport");
    assert.equal(contexts.length, opened_, "a browser was sent to a file it cannot reach");
assert.equal(path.dirname(said.at(-2)[1].defaultUri.fsPath), os.homedir());
    assert.match(said.at(-1)[1], /Saved on the machine that runs this workspace, to .*report\.html\. Download it from there/);
    assert.equal(said.at(-1).length, 2, "and no button that would do nothing");
  }
  Object.assign(vscode.env, { uiKind: 1, remoteName: undefined });
  step("in a browser or a remote window it says where the report is, and opens nothing");
  step("a report is saved as CSV without a formula in it, and as a page to print");

  /* Export and import */
  await written();
  const exported = saved.at(-1)[1];
  assert.doesNotMatch(exported, /secret-name/);
  assert.ok(!exported.includes(temporary), "an absolute path was exported");
  const total = day().activeSeconds;
  const file = path.join(temporary, "import.json");
  await fs.writeFile(file, exported);
  for (const mode of ["merge", "replace"]) {
    now += 1000;
    answers.push(["open", [uri(file)]]);
    const importing = commands.get("almanac.import")();
    await settle();
    const preview = panels.at(-1);
    assert.equal(preview.id, "almanac.importPreview");
    preview.send("import", mode);
    await importing;
    await settle();
    assert.match(said.at(-1)[1], /before-import-/);
  }
  assert.equal((await fs.readdir(storage)).filter((name) => name.startsWith("before-import-")).length, 2);
  answers.push(["save", uri(file)]);
  await run("export");
  const after = JSON.parse(saved.at(-1)[1]);
  const all = [after.days, ...Object.values(after.almanac.sources)].map((days) => days[localDay()]?.activeSeconds ?? 0);
  assert.equal(all.reduce((sum, each) => sum + each, 0), total);
  assert.equal(after.almanac.corrections.length, 1);
  step("an export merged and then put back in place gives the same day, not a double one");

  answers.push(["warning", undefined]);
  await run("reset");
  assert.ok((await fs.readdir(storage)).length > 2);
  answers.push(["warning", "Delete everything"]);
  await run("reset");
  assert.deepEqual((await fs.readdir(storage)).sort(), ["activity.json", "almanac-2.json"]);
  step("deleting asks first, and then leaves two empty files");

  /* The end of a window */
  await pass(MINUTE);
  chunks = null;
  print();
  const errors = said.filter(([kind]) => kind === "error");
  assert.deepEqual(errors, []);
  await deactivate();
  context.subscriptions.forEach((each) => each.dispose());
  text = await fs.readFile(path.join(storage, "activity.json"), "utf8");
  assert.equal(day().activeSeconds, 60, "the last minute was not written");
  panels.forEach((panel) => panel.dispose());
  view.dispose();
  assert.equal(pending.size, 0, "a timer outlived its window");
  assert.deepEqual([...listeners].filter(([, all]) => all.size > 0).map(([name]) => name), [], "a listener outlived its window");
  step("closing a window writes its last minute and leaves nothing running");
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
console.log("\nThe smoke test passed.");
process.exit(0);
