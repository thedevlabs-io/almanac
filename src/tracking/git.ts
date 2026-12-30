import * as vscode from "vscode";
import { keyOf, type DayKey } from "../core/day";

/** The part of the built-in Git extension's API that is used here. */
interface Repository {
  log(options?: { maxEntries?: number }): Promise<{ hash: string; authorDate?: Date; authorEmail?: string }[]>;
  getConfig(key: string): Promise<string>;
  getGlobalConfig?(key: string): Promise<string>;
}

interface GitExtension {
  getAPI(version: 1): { repositories: Repository[] };
}

async function repositories(): Promise<Repository[]> {
  try {
    const extension = vscode.extensions.getExtension<GitExtension>("vscode.git");
    const git = extension && (extension.isActive ? extension.exports : await extension.activate());
    return git?.getAPI(1).repositories ?? [];
  } catch {
    return [];
  }
}

/** Your address in this repository. Compared in memory and never stored. */
async function authorEmail(repository: Repository): Promise<string | undefined> {
  const local = await repository.getConfig("user.email").catch(() => "");
  const email = local || (await repository.getGlobalConfig?.("user.email").catch(() => "")) || "";
  return email.toLowerCase() || undefined;
}

/**
 * Commits per day that you authored, over every open repository. A repository
 * that does not say who you are is left out, or a pull would credit you with a
 * whole team's work. Each hash counts once, for two worktrees of one repository.
 */
export async function commitsByDay(maxEntries = 1000): Promise<Record<DayKey, number>> {
  const counts: Record<DayKey, number> = {};
  const seen = new Set<string>();
  for (const repository of await repositories()) {
    try {
      const email = await authorEmail(repository);
      for (const commit of email ? await repository.log({ maxEntries }) : []) {
        if (commit.authorDate && commit.authorEmail?.toLowerCase() === email && !seen.has(commit.hash)) {
          seen.add(commit.hash);
          const date = keyOf(new Date(commit.authorDate));
          counts[date] = (counts[date] ?? 0) + 1;
        }
      }
    } catch {
      // One that cannot be read must not cost the others theirs.
    }
  }
  return counts;
}
