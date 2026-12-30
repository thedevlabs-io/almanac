// Draws the icon and the walkthrough pictures with a headless Chrome, from
// media/icon.svg and the previews. Nothing here ships. Set CHROME to use
// another browser, and PICTURES to write somewhere else.
//
//   npm run pictures                                 the icon and the walkthrough
//   npm run pictures -- dashboard-week.dark:1200     any preview, at a width

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const THEMES = ["dark", "light", "hc-dark", "hc-light"];
/** Which part of which preview each step shows. */
const STEPS = [
  { name: "today", preview: "today-counting", width: 320, blocks: [0, 1] },
  { name: "goals", preview: "today-counting", width: 320, blocks: [2, 2] },
  { name: "review", preview: "dashboard-review", width: 780, height: 700 },
  { name: "clients", preview: "report-clients", width: 780, height: 700 },
];

const root = process.cwd();
const server = http.createServer(async (request, response) => {
  const file = path.join(root, path.normalize(decodeURIComponent(new URL(request.url, "http://x").pathname)));
  try {
    const body = await fs.readFile(file);
    response.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const profile = await fs.mkdtemp(path.join(os.tmpdir(), "almanac-pictures-"));
const chrome = spawn(
  CHROME,
  ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"] }
);
const address = await new Promise((resolve, reject) => {
  let said = "";
  chrome.on("error", reject);
  chrome.stderr.on("data", (chunk) => {
    said += chunk;
    const found = /ws:\/\/\S+/.exec(said);
    if (found) resolve(found[0]);
  });
});
const socket = new WebSocket(address);
await new Promise((resolve) => (socket.onopen = resolve));
const waiting = new Map();
const problems = [];
let calls = 0;
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) {
    waiting.get(message.id)(message);
  } else if (message.method === "Log.entryAdded") {
    problems.push(message.params.entry.text);
  } else if (message.method === "Runtime.exceptionThrown") {
    problems.push(message.params.exceptionDetails.exception?.description);
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    calls += 1;
    waiting.set(calls, ({ result, error }) => (error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result)));
    socket.send(JSON.stringify({ id: calls, method, params, sessionId }));
  });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const tab = (method, params) => send(method, params, sessionId);
for (const domain of ["Page", "Log", "Runtime"]) await tab(`${domain}.enable`);

const size = (width, height, scale) =>
  tab("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
const run = async (expression) =>
  (await tab("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression })).result.value;

async function open(url) {
  await tab("Page.navigate", { url: `${origin}/${url}` });
  while ((await run("location.href + document.readyState")) !== `${origin}/${url}complete`) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await run("document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))");
}

async function shoot(file, format, clip) {
  const { data } = await tab("Page.captureScreenshot", { format, ...(format === "webp" ? { quality: 82 } : {}), clip: { ...clip, scale: 1 } });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.from(data, "base64"));
}

const names = process.argv.slice(2);
if (names.length === 0) {
  await size(256, 256, 1);
  await open("media/icon.svg");
  await tab("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await shoot("media/icon.png", "png", { x: 0, y: 0, width: 256, height: 256 });
  await tab("Emulation.setDefaultBackgroundColorOverride", {});
  for (const { name, preview, width, height, blocks } of STEPS) {
    for (const theme of THEMES) {
      await size(width, 900, 1.5);
      await open(`dist/preview/${preview}.${theme}.html`);
      const clip = blocks
        ? await run(`(() => {
            const all = [...document.querySelectorAll(".block")];
            const top = all[${blocks[0]}].getBoundingClientRect().top;
            return { x: 0, y: top, width: ${width}, height: all[${blocks[1]}].getBoundingClientRect().bottom - top - 1 };
          })()`)
        : { x: 0, y: 0, width, height };
      await shoot(`media/walkthrough/${name}.${theme}.webp`, "webp", clip);
    }
  }
} else {
  const out = process.env.PICTURES ?? "dist/pictures";
  for (const [preview, wide = "1200"] of names.map((name) => name.split(":"))) {
    const width = Number(wide);
    problems.length = 0;
    await size(width, 900, 1);
    await open(`dist/preview/${preview}.html`);
    const found = await run(`({
      height: Math.ceil(document.documentElement.scrollHeight),
      overflow: document.documentElement.scrollWidth - innerWidth,
      inlineStyles: document.querySelectorAll("#root [style]").length,
    })`);
    await size(width, Math.min(found.height, 6000), 1);
    await shoot(`${out}/${preview}.${width}.png`, "png", { x: 0, y: 0, width, height: Math.min(found.height, 6000) });
    console.log(preview, width, JSON.stringify(found), problems.length ? `PROBLEMS ${problems.join(" | ")}` : "");
  }
}

socket.close();
server.close();
chrome.kill();
await new Promise((resolve) => chrome.on("exit", resolve));
await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
