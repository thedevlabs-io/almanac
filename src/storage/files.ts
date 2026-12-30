import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

/** A file's text and the stamp it had. An absent file is an empty text with an empty stamp. */
export interface Snapshot {
  text: string;
  stamp: string;
}

/** Changes whenever a file does, since every write here is a rename to a new inode. */
export async function stampOf(file: string): Promise<string> {
  try {
    const stat = await fs.stat(file);
    return `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
  } catch (error) {
    if (isCode(error, "ENOENT")) {
      return "";
    }
    throw error;
  }
}

/**
 * Written beside the file and renamed onto it. Writing in place could leave half
 * a file behind after a crash, and that is how a year of history gets lost.
 */
export async function writeWhole(file: string, text: string): Promise<void> {
  await (await prepare(file, text)).finish();
}

/** A file written beside its place, which `finish` moves there. All that needs room on the disk is done before that. */
export interface Prepared {
  finish(): Promise<void>;
  drop(): Promise<void>;
}

export async function prepare(file: string, text: string): Promise<Prepared> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  const drop = (): Promise<void> => fs.rm(temporary, { force: true }).catch(() => undefined);
  const orDrop = async (step: Promise<void>): Promise<void> => {
    try {
      await step;
    } catch (error) {
      await drop();
      throw error;
    }
  };
  await orDrop(fs.writeFile(temporary, text, "utf8"));
  return { finish: () => orDrop(fs.rename(temporary, file)), drop };
}

/** For a file name: `2026-08-20T09-30-00-000Z`. */
export function timeStamp(now = new Date()): string {
  return now.toISOString().replace(/[:.]/g, "-");
}

/**
 * Moves a file nobody can read out of the way. Stamped, so that a second one
 * does not replace the first, which is the one with the most history in it.
 */
export async function setAside(file: string, reason: unknown): Promise<void> {
  const kept = `${file}.${timeStamp()}.corrupt`;
  await fs.rename(file, kept);
  console.error(`[Almanac] ${path.basename(file)} could not be read (${String(reason)}). It is kept as ${path.basename(kept)}.`);
}

/** 1.x uses the same lock and the same limit, so these three cannot change while it is in use. */
const LOCK_STALE_MS = 10 * 1000;
const LOCK_ATTEMPTS = 8;
const LOCK_RETRY_MS = 25;

/**
 * Runs `step` while holding the lock file every window agrees on, 1.x ones
 * included. Returns false when another window kept it: what was to be written
 * goes with the next write instead.
 */
export async function withLock(lock: string, step: (held: Held) => Promise<void>, attempts = LOCK_ATTEMPTS): Promise<boolean> {
  await fs.mkdir(path.dirname(lock), { recursive: true });
  const token = randomUUID();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await take(lock, token)) {
      try {
        await step(async () => (await holderOf(lock)) === token);
      } finally {
        await release(lock, token);
      }
      return true;
    }
    await clearIfStale(lock);
    await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
  }
  return false;
}

/** Whether the lock is still ours. A window that hung for ten seconds may find that another took it over. */
export type Held = () => Promise<boolean>;

const holderOf = (lock: string): Promise<string | undefined> => fs.readFile(lock, "utf8").catch(() => undefined);

async function take(lock: string, token: string): Promise<boolean> {
  try {
    await fs.writeFile(lock, token, { flag: "wx" });
    return true;
  } catch (error) {
    if (isCode(error, "EEXIST")) {
      return false;
    }
    throw error;
  }
}

/**
 * Only removes a lock that is still ours. If this window was held up so long
 * that another took the lock for abandoned, the file there now belongs to it.
 */
async function release(lock: string, token: string): Promise<void> {
  if ((await holderOf(lock)) === token) {
    await fs.rm(lock, { force: true });
  }
}

/** Renamed before it is removed, because only one of two windows can win a rename. */
async function clearIfStale(lock: string): Promise<void> {
  try {
    const stat = await fs.stat(lock);
    if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
      const stolen = `${lock}.${randomUUID().slice(0, 8)}.stale`;
      await fs.rename(lock, stolen);
      await fs.rm(stolen, { force: true });
    }
  } catch {
    // It is gone, or another window was first. The next attempt will tell.
  }
}

export function isCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === code;
}
