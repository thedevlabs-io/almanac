import * as vscode from "vscode";
import {
  ACTIVE_SETTLE_MS,
  initialState,
  isReading,
  withFocus,
  withSignal,
  type PresenceState,
  type SignalKind,
} from "../core/presence";
import type { SettingsCache } from "./settings";

/**
 * Watches for signs that the window is in use, and says who made each one.
 *
 * Two things prove a person. `window.state.active` is VS Code's own "this window
 * was used recently", and it sees a key or a mouse button anywhere in the
 * window, the terminal and the settings editor included. An editor selection
 * marked `Keyboard` or `Mouse` is the other. All else could be software: an
 * agent editing the open file, a watch task, output, a debugger in a crash loop.
 *
 * A webview is a document of its own whose input does not reach that flag, so
 * reading in the Simple Browser, or in Almanac's own panels, does not count.
 */
export class Signals {
  private state: PresenceState = initialState(vscode.window.state.focused);
  /**
   * Whether `state.active` can be believed. It starts true in a window nobody
   * touched, so it says nothing until a person was seen another way, or until
   * an untouched window's flag would have dropped.
   */
  private armed = false;
  private readonly startedAt = Date.now();
  private wasActive = vscode.window.state.active;
  /** Whether the window answered since the last tick, and whether it had not at the last tick. */
  private answered = true;
  private gone = false;
  private lastEdit = 0;
  private topLine: { uri: string; line: number } | undefined;
  private disposed = false;
  private readonly subscriptions: vscode.Disposable[] = [];

  constructor(private readonly settings: SettingsCache) {
    this.watchWindow();
    this.watchEditors();
    this.watchTerminals();
    this.watchDebugger();
    this.watchTasks();
  }

  get presence(): PresenceState {
    return this.state;
  }

  /**
   * Looks at the window flag. Called on every tick, because the flag only
   * reports its changes, and somebody typing steadily in a terminal makes none.
   *
   * Extensions of a browser tab or a remote window run on another computer, and go
   * on for hours after the tab was closed or the laptop slept. The state they
   * have is then the last one they were told, often "in use". So the window is
   * asked something on every tick, and one that did not answer has no focus.
   */
  sample(): void {
    const { focused, active } = vscode.window.state;
    this.gone = !this.answered;
    this.noteWindow({ focused: focused && !this.gone, active });
    if (this.gone) {
      // Nothing from before now is a sign of anybody, for its repository neither.
      this.state = { ...this.state, unfocusedAt: Date.now() };
    }
    this.answered = false;
    void vscode.commands.executeCommand("setContext", "almanac.asked", true).then(
      () => (this.answered = true),
      () => (this.answered = true)
    );
  }

  private noteWindow({ focused, active }: vscode.WindowState): void {
    const now = Date.now();
    this.state = withFocus(this.state, focused, now);
    // From false to true is an input that just happened.
    this.armed ||= active && !this.wasActive;
    this.wasActive = active;
    if (focused && active && (this.armed || now - this.startedAt > ACTIVE_SETTLE_MS)) {
      const surface = this.surface();
      if (surface) {
        this.human(surface);
      }
    }
  }

  /**
   * What the person is using. Undefined for a terminal that settings leave out:
   * naming it something else would count the same time under another label.
   */
  private surface(): SignalKind | undefined {
    if (vscode.window.activeTextEditor) {
      return vscode.window.activeNotebookEditor ? "notebook" : "editor";
    }
    // As close as the API comes to saying that the terminal has the keyboard.
    if (vscode.window.activeTerminal) {
      return this.settings.current.countTerminal ? "terminal" : undefined;
    }
    return vscode.window.activeNotebookEditor ? "notebook" : "window";
  }

  private human(kind: SignalKind): void {
    this.note(kind, true);
  }

  private machine(kind: SignalKind): void {
    this.note(kind, false);
  }

  private note(kind: SignalKind, human: boolean): void {
    const { enabled, countTerminal, countDebug } = this.settings.current;
    const left = (kind === "terminal" && !countTerminal) || (kind === "debug" && !countDebug);
    // What a window sends when it is back can be hours old, and bears no date.
    if (!this.disposed && !this.gone && enabled && !left) {
      this.state = withSignal(this.state, kind, human ? "human" : "machine", Date.now());
    }
  }

  private watchWindow(): void {
    this.subscriptions.push(
      vscode.window.onDidChangeWindowState((state) => this.noteWindow(state)),
      vscode.window.tabGroups.onDidChangeTabs(() => this.machine("tabs")),
      vscode.window.tabGroups.onDidChangeTabGroups(() => this.machine("tabs"))
    );
  }

  private watchEditors(): void {
    this.subscriptions.push(
      vscode.window.onDidChangeTextEditorSelection(({ kind }) => {
        // `Command` is left out: any extension can move the cursor.
        if (
          kind === vscode.TextEditorSelectionChangeKind.Keyboard ||
          kind === vscode.TextEditorSelectionChangeKind.Mouse
        ) {
          this.armed = true;
          this.human("editor");
        }
      }),
      vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (contentChanges.length === 0) {
          return;
        }
        // Noted wherever the change was, since it is what explains a viewport moving.
        this.lastEdit = Date.now();
        if (document === vscode.window.activeTextEditor?.document) {
          this.machine("editor");
        }
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges(({ textEditor, visibleRanges }) => {
        const line = visibleRanges[0]?.start.line;
        if (textEditor !== vscode.window.activeTextEditor || line === undefined) {
          return;
        }
        const uri = textEditor.document.uri.toString();
        const before = this.topLine;
        this.topLine = { uri, line };
        if (before?.uri === uri && isReading(Date.now(), this.lastEdit, before.line !== line)) {
          this.machine("editor");
        }
      }),
      vscode.window.onDidChangeActiveTextEditor(() => {
        this.topLine = undefined;
        this.machine("editor");
      }),
      vscode.window.onDidChangeActiveNotebookEditor(() => this.machine("notebook")),
      // A long cell that prints its progress fires this too.
      vscode.workspace.onDidChangeNotebookDocument(() => this.machine("notebook"))
    );
  }

  private watchTerminals(): void {
    this.subscriptions.push(
      vscode.window.onDidChangeActiveTerminal(() => this.machine("terminal")),
      vscode.window.onDidOpenTerminal(() => this.machine("terminal")),
      vscode.window.onDidStartTerminalShellExecution(({ execution }) => {
        this.machine("terminal");
        void this.followOutput(execution);
      }),
      vscode.window.onDidEndTerminalShellExecution(() => this.machine("terminal"))
    );
  }

  /**
   * Notes that a running command printed something, for a long run that somebody
   * watches without touching anything. The text is dropped unread. Stops at the
   * first output after a dispose, or after terminals were turned off.
   */
  private async followOutput(execution: vscode.TerminalShellExecution): Promise<void> {
    if (!this.settings.current.countTerminal) {
      return;
    }
    try {
      for await (const _output of execution.read()) {
        if (this.disposed || !this.settings.current.countTerminal) {
          return;
        }
        this.machine("terminal");
      }
    } catch {
      // The stream broke off, so the command is over.
    }
  }

  /** A step moves no cursor, so debugging would look idle. A crash loop looks the same, hence the setting. */
  private watchDebugger(): void {
    this.subscriptions.push(
      vscode.debug.onDidChangeActiveStackItem((item) => {
        if (item) {
          this.machine("debug");
        }
      }),
      vscode.debug.onDidStartDebugSession(() => this.machine("debug")),
      vscode.debug.onDidTerminateDebugSession(() => this.machine("debug"))
    );
  }

  private watchTasks(): void {
    this.subscriptions.push(
      vscode.tasks.onDidStartTask(() => this.machine("task")),
      vscode.tasks.onDidEndTask(() => this.machine("task"))
    );
  }

  dispose(): void {
    this.disposed = true;
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
  }
}
