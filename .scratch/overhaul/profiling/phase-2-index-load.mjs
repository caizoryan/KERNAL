// One instrumented load on a disposable copy. This overwrites only the adjacent measurement JSON.
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "lp-phase2-index-"));
await cp(join(repo, "documents", "wg-third-doorway"), join(dir, "wg-third-doorway"), { recursive: true });
const server = spawn(process.execPath, ["server/main.js"], { cwd: repo, env: { ...process.env, PORT: "0", DOCUMENTS_DIR: dir }, stdio: ["ignore", "pipe", "pipe"] });
let browser, output = "";
server.stdout.on("data", (chunk) => output += chunk);
server.stderr.on("data", (chunk) => output += chunk);
try {
 let origin;
 for (let i = 0; i < 100; i++) {
  const match = output.match(/http:\/\/localhost:(\d+)/);
  if (match) { origin = `http://127.0.0.1:${match[1]}`; break; }
  await new Promise((resolve) => setTimeout(resolve, 100));
 }
 assert.ok(origin, `disposable server did not start: ${output}`);
 browser = await chromium.launch({ channel: "chrome", headless: true });
 const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
 let source = await readFile(join(repo, "app/board.js"), "utf8");
 const replace = (from, to) => { assert.ok(source.includes(from), `instrumentation seam changed: ${from}`); source = source.replace(from, to); };
 source = `const measureIndex = (name, fn) => {
  const start = performance.now();
  const value = fn();
  const costs = (window.__indexCosts ??= {});
  const cost = (costs[name] ??= { calls: 0, ms: 0 });
  cost.calls++; cost.ms += performance.now() - start;
  return value;
 };\n` + source;
 replace('connected: (input) => !!indexedEdges().feeding(id, input).honoured,', 'connected: (input) => measureIndex("connected", () => !!indexedEdges().feeding(id, input).honoured),');
 replace('references: (input) =>\n\t\t\t\tindexedEdges()', 'references: (input) => measureIndex("references", () => indexedEdges()');
 replace('reason: reasonOf(id, edgeId) })),', 'reason: reasonOf(id, edgeId) }))),');
 await page.route("**/app/board.js", (route) => route.fulfill({ contentType: "text/javascript", body: source }));
 const errors = [];
 page.on("pageerror", (error) => errors.push(String(error)));
 const start = Date.now();
 await page.goto(`${origin}/d/wg-third-doorway`);
 await page.waitForFunction(() => window.__publisherReady);
 const readyMs = Date.now() - start;
 await page.waitForTimeout(1500);
 const costs = await page.evaluate(() => window.__indexCosts);
 assert.deepEqual(errors, []);
 assert.ok(costs.connected.calls > 0 && costs.references.calls > 0);
 const result = { document: "wg-third-doorway", readyMs, costs, errors, method: "instrumented connected/references callbacks, one load, sums include performance.now overhead; not CPU profile; disposable document copy" };
 console.log(JSON.stringify(result, null, 2));
 await writeFile(new URL("./phase-2-index-load.json", import.meta.url), JSON.stringify(result, null, 2));
} finally {
 await browser?.close();
 if (server.exitCode === null) {
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill();
  await exited;
 }
 await rm(dir, { recursive: true, force: true });
}
