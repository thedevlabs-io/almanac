import { strict as assert } from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { test } from "node:test";

interface Manifest {
  name: string;
  publisher: string;
  version: string;
  icon: string;
  dependencies?: unknown;
  contributes: {
    commands: { command: string }[];
    configuration: { properties: Record<string, unknown> };
    walkthroughs: { id: string; steps: { description: string; media: { markdown?: string; image?: Record<string, string> } }[] }[];
    viewsContainers: { activitybar: { icon: string }[] };
  };
}
const manifest = JSON.parse(readFileSync("package.json", "utf8")) as Manifest;
const { contributes } = manifest;
const commands = contributes.commands.map(({ command }) => command);

function sources(directory: string): [string, string][] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.(ts|js)$/.test(name))
    .map((name) => [name, readFileSync(path.join(directory, name), "utf8")]);
}
const code = [...sources("src"), ...sources("media")];

test("what people installed and set up with 1.x still has the same names", () => {
  assert.equal(`${manifest.publisher}.${manifest.name}`, "thedevlabs-io.almanac");
  for (const command of ["open", "report", "tour", "why", "pause", "resume", "setClient", "windowMode", "export", "exportCsv", "reset"]) {
    assert.ok(commands.includes(`almanac.${command}`), command);
  }
  for (const setting of [
    "enabled", "idleMinutes", "countTerminal", "countDebug", "trackProjects", "concurrentProjects", "trackGitCommits",
    "statusBar.enabled", "streak.minMinutes", "retentionDays", "clients", "report.rounding",
  ]) {
    assert.ok(`almanac.${setting}` in contributes.configuration.properties, setting);
  }
  assert.equal(contributes.walkthroughs[0]?.id, "almanac.welcome");
});

test("every contributed command is registered, and every registered one is contributed", () => {
  const text = readFileSync("src/commands.ts", "utf8");
  const registered = [...text.matchAll(/^ {4}"(almanac\.[A-Za-z]+)":/gm)].map(([, id]) => id);
  assert.deepEqual([...registered].sort(), [...commands].sort());
});

test("every setting is read somewhere", () => {
  const text = readFileSync("src/core/settings.ts", "utf8");
  for (const setting of Object.keys(contributes.configuration.properties)) {
    assert.ok(text.includes(`"${setting.replace("almanac.", "")}"`), setting);
  }
});

test("every file the manifest names is there, and every link runs a command there is", () => {
  const files = [
    manifest.icon,
    ...contributes.viewsContainers.activitybar.map(({ icon }) => icon),
    ...contributes.walkthroughs.flatMap(({ steps }) => steps.flatMap(({ media }) => [media.markdown ?? [], Object.values(media.image ?? {})].flat())),
  ];
  for (const file of files) {
    assert.ok(existsSync(file), file);
  }
  for (const { description } of contributes.walkthroughs.flatMap(({ steps }) => steps)) {
    for (const [, command] of description.matchAll(/\(command:([^)]+)\)/g)) {
      assert.ok(commands.includes(command ?? ""), command);
    }
  }
});

test("no code can reach the network, and nothing is needed at run time", () => {
  assert.equal(manifest.dependencies, undefined);
  for (const [name, text] of code) {
    assert.doesNotMatch(text, /from "(node:)?(https?|http2|net|tls|dgram|dns|child_process|undici)"/, name);
    assert.doesNotMatch(text, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\brequire\s*\(|\beval\s*\(/, name);
  }
});

test("only what ships in core stays free of VS Code, so that it can be tested", () => {
  for (const [name, text] of sources("src/core")) {
    assert.doesNotMatch(text, /from "(vscode|node:|\.\.\/)/, name);
  }
});
