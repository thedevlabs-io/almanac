// Rebuilds test/fixtures from the code that really shipped, read out of git.
//
//   activity-0.3.0.json   schema 1, written with 0.3.0's own record rules
//   activity-1.5.1.json   schema 2, written by 1.5.1's own Store
//   expected-*.json       what 1.5.1 says each of those files adds up to
//   store-1.5.1.cjs       1.5.1's Store, so a test can open a 1.x window for real
//
// Run it only to change the fixtures: node scripts/make-fixtures.mjs

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";

const OLD = { "0.3.0": "v0.3.0", "1.5.1": "05f26f877632546bda8c50aa21a33d5941995912" };
const out = path.resolve("test/fixtures");
const work = path.resolve("dist/fixtures");
const require = createRequire(import.meta.url);

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

async function load(version, name, source) {
  const folder = path.join(work, version);
  fs.mkdirSync(folder, { recursive: true });
  const tar = path.join(work, `${version}.tar`);
  execFileSync("git", ["archive", "-o", tar, OLD[version], "src"]);
  execFileSync("tar", ["-xf", tar, "-C", folder]);
  const entry = path.join(folder, `${name}.ts`);
  fs.writeFileSync(entry, source);
  const outfile = path.join(folder, `${name}.cjs`);
  await build({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", outfile, legalComments: "none" });
  return { outfile, module: require(outfile) };
}

/** The same fortnight for both versions, so their totals can be compared by eye. */
const DAYS = ["2026-08-03", "2026-08-04", "2026-08-05", "2026-08-07", "2026-08-10", "2026-08-11"];
const work_ = [
  { hour: 9, language: "typescript", repo: "acme-platform", folder: "apps/web", kind: "editor", seconds: 5400 },
  { hour: 11, language: "go", repo: "acme-platform", folder: "services/billing", kind: "terminal", seconds: 2715 },
  { hour: 14, language: "markdown", repo: "notes", folder: ".", kind: "editor", seconds: 900 },
  { hour: 23, language: undefined, repo: "acme-platform", folder: ".", kind: "terminal", seconds: 1230 },
];

const old = await load(
  "0.3.0",
  "record",
  `export { applyTick, bump, addChange, setCommits } from "./src/core/record";
   export { emptyDay, emptyDatabase } from "./src/core/types";`
);
{
  const { applyTick, bump, addChange, setCommits, emptyDay, emptyDatabase } = old.module;
  const database = emptyDatabase();
  DAYS.forEach((date, index) => {
    let day = emptyDay(date);
    for (const item of work_.slice(0, 1 + (index % 4))) {
      day = applyTick(day, { seconds: item.seconds + index, hour: item.hour, language: item.language, project: item.repo });
    }
    for (const counter of ["edits", "saves", "files", "sessions"]) day = bump(day, counter, index + 2);
    day = addChange(day, { inserted: 1, removed: 0, multiline: false });
    day = addChange(day, { inserted: 400, removed: 12, multiline: true });
    database.days[date] = index % 2 === 0 ? setCommits(day, index + 1) : day;
  });
  fs.writeFileSync(path.join(out, "activity-0.3.0.json"), `${JSON.stringify(database)}\n`);
}

const recent = await load(
  "1.5.1",
  "store",
  `export { Store } from "./src/storage/store";
   export { migrate } from "./src/core/migrate";
   export { totalsFor } from "./src/core/aggregate";
   export { streaks } from "./src/core/streaks";`
);
fs.copyFileSync(recent.outfile, path.join(out, "store-1.5.1.cjs"));
{
  const { Store } = recent.module;
  const folder = path.join(work, "storage");
  fs.mkdirSync(folder, { recursive: true });
  // Ten years, so the fixture's fixed dates are never pruned while it is made.
  const store = new Store(folder, () => 3650);
  await store.load();
  DAYS.forEach((date, index) => {
    for (const item of work_.slice(0, 1 + (index % 4))) {
      store.addTick(date, {
        seconds: item.seconds + index,
        hour: item.hour,
        ...(item.language ? { language: item.language } : {}),
        project: { repo: item.repo, folder: item.folder },
        kind: item.kind,
      });
    }
    for (const counter of ["edits", "saves", "files", "sessions"]) store.count(date, counter, index + 2);
    store.addChange(date, { inserted: 1, removed: 0, multiline: false });
    store.addChange(date, { inserted: 400, removed: 12, multiline: true });
    if (index % 2 === 0) store.setCommits(date, index + 1);
  });
  // Repository time with no day time behind it, as concurrentProjects records it.
  store.addProjectTime("2026-08-11", { repo: "side-client", folder: "." }, 1800);
  await store.flush();
  store.dispose();
  fs.copyFileSync(path.join(folder, "activity.json"), path.join(out, "activity-1.5.1.json"));
}

for (const version of Object.keys(OLD)) {
  const { migrate, totalsFor, streaks } = recent.module;
  const { days } = migrate(JSON.parse(fs.readFileSync(path.join(out, `activity-${version}.json`), "utf8")));
  const expected = {
    totals: totalsFor(days, "2026-08-01", "2026-08-31"),
    perDay: Object.fromEntries(Object.keys(days).map((date) => [date, totalsFor(days, date, date)])),
    streaks: streaks(days, "2026-08-11", 5),
  };
  fs.writeFileSync(path.join(out, `expected-${version}.json`), `${JSON.stringify(expected, null, 1)}\n`);
}
console.log(`wrote fixtures to ${path.relative(process.cwd(), out)}`);
