import { add, combine, put, sum, sumOf, type Tally } from "./maps";

/** Where a piece of work belongs. */
export interface ProjectRef {
  /** The repository's own folder name, or the opened folder's outside a repository. */
  repo: string;
  /** Path from the repository root to the folder that was opened. `.` at the root. */
  folder: string;
}

export const REPO_ROOT = ".";

/** Seconds against one repository. `seconds` is always the sum of `folders`. */
export interface ProjectRecord {
  seconds: number;
  folders: Tally;
}

/** Forward slashes and no trailing one, so a single set of rules covers Windows too. */
export function normalise(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
}

export function basename(path: string): string {
  const whole = normalise(path);
  // A drive root or `/` has no name worth showing.
  return whole.slice(whole.lastIndexOf("/") + 1) || "root";
}

/** The folder and everything above it, nearest first. */
export function ancestors(path: string): string[] {
  const chain: string[] = [];
  for (let current = normalise(path); ; current = current.slice(0, current.lastIndexOf("/"))) {
    chain.push(current);
    if (current.lastIndexOf("/") <= 0) {
      return chain;
    }
  }
}

/** `folder` relative to `root`, or undefined when it is not inside it. */
export function relativeTo(root: string, folder: string): string | undefined {
  const from = normalise(root);
  const to = normalise(folder);
  if (from === to) {
    return REPO_ROOT;
  }
  const prefix = from.endsWith("/") ? from : `${from}/`;
  return to.startsWith(prefix) ? to.slice(prefix.length) : undefined;
}

/**
 * Resolves where an opened folder belongs, given what a probe for `.git` found.
 * With no repository, or an answer the folder is not inside, the folder stands
 * alone under its own name. That is all that can honestly be said about it.
 */
export function projectFrom(folderPath: string, repoRoot: string | undefined): ProjectRef {
  const folder = repoRoot === undefined ? undefined : relativeTo(repoRoot, folderPath);
  return folder === undefined || repoRoot === undefined
    ? { repo: basename(folderPath), folder: REPO_ROOT }
    : { repo: basename(repoRoot), folder };
}

/**
 * A folder path as it may be stored: relative, inside the repository.
 * An import is somebody else's file, so an absolute path in it stops here.
 */
export function safeFolder(folder: string): string {
  const path = normalise(folder);
  const inside = !path.startsWith("/") && !/^[a-z]:/i.test(path) && !path.split("/").includes("..");
  return inside ? path : REPO_ROOT;
}

export function projectRecord(folders: Tally): ProjectRecord {
  return { seconds: sumOf(Object.values(folders)), folders };
}

export function mergeProjects(
  a: Record<string, ProjectRecord>,
  b: Record<string, ProjectRecord>,
  pick: (a: number, b: number) => number = sum
): Record<string, ProjectRecord> {
  return combine(a, b, (x, y) => projectRecord(combine(x.folders, y.folders, pick)));
}

export function addProjectTime(
  projects: Record<string, ProjectRecord>,
  ref: ProjectRef,
  seconds: number
): Record<string, ProjectRecord> {
  const one: Record<string, ProjectRecord> = {};
  const folders: Tally = {};
  put(folders, ref.folder, seconds);
  put(one, ref.repo, { seconds, folders });
  return mergeProjects(projects, one);
}

/** A folder in the tree under a repository. */
export interface FolderNode {
  name: string;
  /** Path within the repository, such as `apps/web`. */
  path: string;
  /** Seconds with this exact folder open. Zero for one that only holds others. */
  seconds: number;
  /** This folder and everything beneath it. */
  total: number;
  children: FolderNode[];
}

/**
 * The folders of a repository as a tree. A folder that was never opened itself
 * still gets a node, so work in `apps/web` reads as `web` inside `apps`.
 */
export function treeOf(repo: string, record: ProjectRecord): FolderNode {
  const root: FolderNode = { name: repo, path: REPO_ROOT, seconds: 0, total: 0, children: [] };
  const seen = new Map([[REPO_ROOT, root]]);
  for (const [folder, seconds] of Object.entries(record.folders)) {
    let node = root;
    let path = "";
    for (const name of folder === REPO_ROOT ? [] : folder.split("/").filter(Boolean)) {
      path = path ? `${path}/${name}` : name;
      let next = seen.get(path);
      if (!next) {
        next = { name, path, seconds: 0, total: 0, children: [] };
        seen.set(path, next);
        node.children.push(next);
      }
      node = next;
    }
    node.seconds += seconds;
  }
  settle(root);
  return root;
}

function settle(node: FolderNode): number {
  node.total = node.seconds + sumOf(node.children.map(settle));
  node.children.sort(busiestFirst);
  return node.total;
}

function busiestFirst(a: FolderNode, b: FolderNode): number {
  return b.total - a.total || a.name.localeCompare(b.name);
}

export function treesOf(projects: Record<string, ProjectRecord>): FolderNode[] {
  return Object.entries(projects)
    .map(([repo, record]) => treeOf(repo, record))
    .filter((tree) => tree.total > 0)
    .sort(busiestFirst);
}

export function repoTally(projects: Record<string, ProjectRecord>): Tally {
  const tally: Tally = {};
  for (const [repo, record] of Object.entries(projects)) {
    add(tally, repo, record.seconds);
  }
  return tally;
}
