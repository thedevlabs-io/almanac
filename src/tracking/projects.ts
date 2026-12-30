import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { ancestors, projectFrom, type ProjectRef } from "../core/project";

/** `.git` is a folder in a clone and a file in a worktree or submodule, so only its presence is checked. */
async function findRepoRoot(folder: string): Promise<string | undefined> {
  for (const directory of ancestors(folder)) {
    if (await fs.stat(path.join(directory, ".git")).then(() => true, () => false)) {
      return directory;
    }
  }
  return undefined;
}

/**
 * Which repository each open folder belongs to.
 *
 * Kept in memory, because a tick cannot wait for the disk. The folders of a
 * window are looked up when it opens and when they change. A `git init` in an
 * open folder is seen after a reload.
 */
export class Projects {
  private readonly known = new Map<string, ProjectRef>();
  private readonly subscription = vscode.workspace.onDidChangeWorkspaceFolders(() => {
    this.known.clear();
    void this.lookUp();
  });

  async lookUp(): Promise<void> {
    await Promise.all(
      (vscode.workspace.workspaceFolders ?? []).map(async ({ uri }) => {
        this.known.set(uri.toString(), projectFrom(uri.fsPath, await findRepoRoot(uri.fsPath)));
      })
    );
  }

  /**
   * The project of the file in front, or of the window's first folder. Going by
   * the file is what makes a window with several repositories credit the right one.
   */
  current(): ProjectRef | undefined {
    const file = vscode.window.activeTextEditor?.document.uri;
    const folder =
      (file && vscode.workspace.getWorkspaceFolder(file)) ?? vscode.workspace.workspaceFolders?.[0];
    return folder && this.known.get(folder.uri.toString());
  }

  dispose(): void {
    this.subscription.dispose();
  }
}
