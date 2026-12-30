import * as vscode from "vscode";
import { keyOf } from "../core/day";
import { creditFor, explain, projectCreditFor, startsSession, TICK_MS, type Explanation } from "../core/presence";
import type { ProjectRef } from "../core/project";
import type { Store } from "../storage/store";
import { commitsByDay } from "./git";
import { Projects } from "./projects";
import type { SettingsCache } from "./settings";
import { Signals } from "./signals";

/** Reading a Git log is not free. */
const COMMIT_POLL_MS = 5 * 60 * 1000;

/**
 * Documents that are yours. The output panel and a diff's old side are text
 * editors too, and would fill the languages with `log`.
 */
const OWN_SCHEMES = new Set(["file", "untitled", "vscode-notebook-cell"]);

/** Runs the clock, and writes down what it credits. */
export class Tracker {
  readonly projects = new Projects();
  private readonly signals: Signals;
  private lastTick = Date.now();
  /** When time was last credited. Zero until it has been. */
  private lastCredited = 0;
  /** Files seen today, in memory only, so that a count can be kept and nothing else. */
  private readonly filesToday = new Set<string>();
  private filesDate = "";
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly ticked = new vscode.EventEmitter<void>();
  /** Fires on every tick, credited or not, since the reason for the clock's state changes too. */
  readonly onDidTick = this.ticked.event;

  constructor(
    private readonly store: Store,
    private readonly settings: SettingsCache
  ) {
    this.signals = new Signals(settings);
  }

  async start(): Promise<void> {
    await this.projects.lookUp();
    this.subscriptions.push(
      // Every change counts, whoever made it. How much was written can be measured, and by whom cannot.
      vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (contentChanges.length > 0 && this.isOwnFile(document)) {
          this.store.count(keyOf(new Date()), "edits");
          this.noteFile(document);
        }
      }),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (this.isOwnFile(document)) {
          this.store.count(keyOf(new Date()), "saves");
        }
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (editor && this.isOwnFile(editor.document)) {
          this.noteFile(editor.document);
        }
      })
    );
    this.lastTick = Date.now();
    this.timers.push(
      setInterval(() => this.tick(), TICK_MS),
      setInterval(() => void this.countCommits(), COMMIT_POLL_MS)
    );
    void this.countCommits();
  }

  private isOwnFile(document: vscode.TextDocument): boolean {
    return this.settings.current.enabled && document.uri.scheme === "file";
  }

  private noteFile(document: vscode.TextDocument): void {
    const date = keyOf(new Date());
    if (date !== this.filesDate) {
      this.filesToday.clear();
      this.filesDate = date;
    }
    const key = document.uri.toString();
    if (!this.filesToday.has(key)) {
      this.filesToday.add(key);
      this.store.count(date, "files");
    }
  }

  private tick(): void {
    const moment = new Date();
    const now = moment.getTime();
    const lastTick = this.lastTick;
    this.lastTick = now;
    if (this.settings.current.enabled) {
      this.signals.sample();
      this.credit(moment, lastTick);
    }
    this.ticked.fire();
  }

  private credit(moment: Date, lastTick: number): void {
    const { idleMs, concurrentProjects } = this.settings.current;
    const now = moment.getTime();
    const date = keyOf(moment);
    const state = this.signals.presence;
    const project = this.project();
    const seconds = creditFor(state, now, lastTick, idleMs);
    if (seconds === 0) {
      // The repository of a window you left may go on, and the day may not: no
      // session, no hour and no language, or the day would get longer.
      if (concurrentProjects && project) {
        const alone = projectCreditFor(state, now, lastTick, idleMs);
        if (alone > 0) {
          this.store.addProjectTime(date, project, alone);
        }
      }
      return;
    }
    if (startsSession(this.lastCredited, now)) {
      this.store.count(date, "sessions");
    }
    this.lastCredited = now;
    const language = currentLanguage();
    // The whole interval goes to the day and hour it ended in. At midnight that
    // puts 15 seconds at most on the wrong day.
    this.store.addTick(date, {
      seconds,
      hour: moment.getHours(),
      ...(language ? { language } : {}),
      ...(project ? { project } : {}),
      ...(state.lastKind ? { kind: state.lastKind } : {}),
    });
  }

  /** Where the work in front of you goes. Undefined with no folder open, or with project tracking off. */
  project(): ProjectRef | undefined {
    return this.settings.current.trackProjects ? this.projects.current() : undefined;
  }

  private async countCommits(): Promise<void> {
    if (this.settings.current.enabled && this.settings.current.trackGitCommits) {
      for (const [date, commits] of Object.entries(await commitsByDay())) {
        this.store.setCommits(date, commits);
      }
    }
  }

  status(): Explanation {
    const { idleMs, enabled, trackProjects, concurrentProjects } = this.settings.current;
    return explain(this.signals.presence, Date.now(), {
      idleMs,
      enabled,
      concurrentProjects: trackProjects && concurrentProjects,
    });
  }

  dispose(): void {
    this.timers.forEach(clearInterval);
    for (const item of [...this.subscriptions, this.signals, this.projects, this.ticked]) {
      item.dispose();
    }
  }
}

function currentLanguage(): string | undefined {
  const document = vscode.window.activeTextEditor?.document;
  return document && OWN_SCHEMES.has(document.uri.scheme) ? document.languageId : undefined;
}
