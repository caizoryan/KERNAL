// Outline lifetime and scroll-intent acceptance (tickets 14, 15) against the real app in Chrome.
// Disposable documents only; main.js is instrumented in the response, never on disk.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
const root = new URL("../", import.meta.url);
const dir = await mkdtemp(join(tmpdir(), "publisher-outline-"));
await mkdir(join(dir, "outline"));
const edge = (from, output, to, input) => [`${from}-${output}-${to}-${input}`, { from: { node: from, output }, to: { node: to, input } }];
const document = {
 nodes: {
  f1: { component: "frame", x: 600, y: 50, data: { width: 260, height: 220 } },
  f2: { component: "frame", x: 600, y: 400, data: { width: 260, height: 220 } },
  f3: { component: "frame", x: 900, y: 400, data: { width: 260, height: 220 } },
  a: { component: "circle", x: 40, y: 50, data: {} },
  b: { component: "circle", x: 300, y: 50, data: {} },
  c: { component: "circle", x: 40, y: 400, data: {} },
  n1: { component: "number", x: 40, y: 250, data: { value: 5 } },
  n2: { component: "number", x: 300, y: 250, data: { value: 7 } },
 },
 edges: Object.fromEntries([edge("a", "marks", "f1", "marks"), edge("b", "marks", "f1", "marks"), edge("c", "marks", "f2", "marks"), edge("n1", "value", "c", "radius"), edge("n2", "value", "n1", "value")]),
 ties: {}, variables: {}, functions: {},
};
await writeFile(join(dir, "outline", "document.json"), JSON.stringify({ logPosition: 0, document }));
const server = spawn(process.execPath, [new URL("server/main.js", root).pathname], { cwd: root, env: { ...process.env, PORT: "0", DOCUMENTS_DIR: dir }, stdio: ["ignore", "pipe", "pipe"] });
let output = "", browser;
server.stdout.on("data", (chunk) => output += chunk);
server.stderr.on("data", (chunk) => output += chunk);
try {
 let origin;
 for (let i = 0; i < 100; i++) {
  const match = output.match(/http:\/\/localhost:(\d+)/);
  if (match) { origin = `http://127.0.0.1:${match[1]}`; break; }
  await new Promise((resolve) => setTimeout(resolve, 100));
 }
 assert.ok(origin, output);
 browser = await chromium.launch({ headless: true, channel: "chrome" });
 const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
 const main = (await readFile(new URL("app/main.js", root), "utf8")).replace("const channel = connect(name, viewer);", "const channel = connect(name, viewer); window.__testChannel = channel;");
 await context.route("**/app/main.js", (route) => route.fulfill({ contentType: "text/javascript", body: main }));
 const page = await context.newPage(), errors = [];
 page.on("pageerror", (error) => errors.push(error.message));
 await page.goto(`${origin}/d/outline`);
 await page.waitForFunction(() => window.__publisherReady);
 const state = { pan: { x: 0, y: 0 }, zoom: 1, selection: { nodes: [], edges: [], ties: [] }, panels: { palette: false, inspector: true }, mode: "tune", level: 7, focus: 0 };
 const view = (changes = {}) => page.evaluate((v) => window.__testChannel.setView(v), { ...state, ...changes });
 const patch = (changes) => page.evaluate((c) => { const v = window.__testChannel.view(); window.__testChannel.setView({ ...v, ...c }); }, changes);
 const settings = (changes) => page.evaluate((c) => { const v = window.__testChannel.view(); window.__testChannel.setView({ ...v, outline: { groupBy: "component", sortBy: "fields", folded: [], ...v.outline, ...c } }); }, changes);
 const selectedNodes = () => page.evaluate(() => window.__testChannel.view().selection.nodes);
 // What the model says is rendered: unfolded groups' ids, in order; and what the DOM shows.
 const expected = () => page.evaluate(async () => {
  const { outline, OUTLINE } = await import("/core/outline.js");
  const { loadComponents } = await import("/app/components.js");
  window.__components ??= (await loadComponents()).components;
  const channel = window.__testChannel, v = channel.view(), s = { ...OUTLINE, ...v.outline };
  return outline(channel.document(), window.__components, v.spotlight, s).map((g) => [g.label, s.folded.includes(`${s.groupBy}:${g.key}`) ? [] : g.nodes.map((n) => n.id)]);
 });
 const rendered = () => page.evaluate(() => [...document.querySelectorAll(".outline-group")].map((g) => [g.querySelector(".outline-group-name span").textContent, [...g.querySelectorAll("[data-row]")].map((r) => r.dataset.row)]));
 const settle = () => page.waitForTimeout(80);
 const agree = async (label) => { await settle(); assert.deepEqual(await rendered(), await expected(), label); };
 const highlighted = () => page.evaluate(() => [...document.querySelectorAll(".outline-row.selected")].map((r) => r.dataset.row));
 const clickAll = async (label) => {
  for (const id of (await rendered()).flatMap(([, ids]) => ids)) {
   await page.locator(`.outline-row[data-row="${id}"]`).click();
   await settle();
   assert.deepEqual(await selectedNodes(), [id], `${label}: click ${id} selects`);
   assert.deepEqual(await highlighted(), [id], `${label}: click ${id} highlights`);
  }
 };

 await view({ spotlight: "f1" });
 await agree("initial f1");
 // Frame changes with different group membership (both groupings).
 for (const groupBy of ["component", "steps"]) {
  await settings({ groupBy });
  for (const frame of ["f2", "f1", "f3", "f2", "f1", "f2", "f3", "f1"]) {
   await patch({ spotlight: frame });
   await agree(`${groupBy}: spotlight ${frame}`);
  }
 }
 // component -> steps -> component regrouping, sorting and folding, repeated.
 await patch({ spotlight: "f2" });
 for (let i = 0; i < 3; i++) {
  for (const change of [{ groupBy: "steps" }, { groupBy: "component" }, { sortBy: "name" }, { sortBy: "steps" }, { sortBy: "fields" }, { folded: ["component:circle"] }, { folded: [] }, { groupBy: "steps", folded: ["steps:1"] }, { groupBy: "component", folded: [] }]) {
   await settings(change);
   await agree(`cycle ${i}: ${JSON.stringify(change)}`);
  }
  await patch({ spotlight: i % 2 ? "f1" : "f2" });
  await agree(`cycle ${i}: frame`);
 }
 await settings({ groupBy: "component", sortBy: "fields", folded: [] });
 await patch({ spotlight: "f2" });
 await agree("before clicks");
 await clickAll("f2");
 await patch({ spotlight: "f1" });
 await agree("f1 after clicks");
 await clickAll("f1");
 // Shift / Command semantics on a fresh row set.
 await patch({ spotlight: "f2", selection: { nodes: [], edges: [], ties: [] } });
 await agree("f2 again");
 await page.locator('.outline-row[data-row="c"]').click();
 await page.locator('.outline-row[data-row="f2"]').click({ modifiers: ["Shift"] });
 assert.deepEqual(await selectedNodes(), ["c", "f2"], "shift adds");
 await page.locator('.outline-row[data-row="c"]').click({ modifiers: ["Meta"] });
 assert.deepEqual(await selectedNodes(), ["f2"], "command toggles off");
 // Empty -> non-empty.
 await patch({ spotlight: null, selection: { nodes: [], edges: [], ties: [] } });
 await settle();
 assert.equal(await page.locator("[data-row]").count(), 0, "no spotlight, no rows");
 assert.deepEqual(await rendered(), [], "no groups when empty");
 await patch({ spotlight: "f1" });
 await agree("empty -> f1");
 await patch({ spotlight: null });
 await patch({ spotlight: "f2" });
 await agree("empty -> f2");
 // Row additions/removals, rename/delete/undo through the Document.
 await page.evaluate(() => window.__testChannel.transact("add", [{ type: "insert", path: ["nodes", "d"], value: { component: "circle", x: 0, y: 0, data: {} } }, { type: "insert", path: ["edges", "d-f2"], value: { from: { node: "d", output: "marks" }, to: { node: "f2", input: "marks" } } }]));
 await agree("row added");
 await page.evaluate(async () => {
  const { renameNode } = await import("/core/edits.js");
  const channel = window.__testChannel, edit = renameNode(channel.document(), "d", "dd");
  channel.transact(edit.name, edit.operations, { rename: edit.rename });
 });
 await agree("row renamed");
 await page.evaluate(() => window.__testChannel.undo());
 await agree("rename undone");
 await page.evaluate(() => window.__testChannel.undo());
 await agree("add undone");
 await page.evaluate(() => window.__testChannel.transact("del", [{ type: "remove", path: ["edges", "c-marks-f2-marks"] }, { type: "remove", path: ["nodes", "c"] }]));
 await agree("row deleted");
 await page.evaluate(() => window.__testChannel.undo());
 await agree("delete undone");
 await clickAll("end");
 // Identity: selection-only changes keep rows (and their Displays) mounted.
 await patch({ spotlight: "f2", selection: { nodes: [], edges: [], ties: [] } });
 await agree("identity setup");
 await page.evaluate(() => { for (const el of document.querySelectorAll(".outline-body li")) el.__kept = true; });
 await page.locator('.outline-row[data-row="n1"]').click();
 await page.locator('.outline-row[data-row="f2"]').click();
 await page.locator('.outline-row[data-row="n2"]').click({ modifiers: ["Shift"] });
 assert.equal(await page.evaluate(() => [...document.querySelectorAll(".outline-body li")].every((el) => el.__kept)), true, "selection-only changes do not remount rows");
 assert.ok(await page.locator(".outline-display").count() > 0, "embedded Displays present");
 // Scroll intent (ticket 15): count real scrollIntoView calls.
 await page.evaluate(() => { window.__scrolls = []; const original = Element.prototype.scrollIntoView; Element.prototype.scrollIntoView = function (...a) { window.__scrolls.push(this.dataset?.row ?? null); return original.apply(this, a); }; });
 const scrolls = () => page.evaluate(() => window.__scrolls.length);
 const clear = () => page.evaluate(() => (window.__scrolls.length = 0));
 await patch({ spotlight: "f2", selection: { nodes: ["n1"], edges: [], ties: [] } });
 await settle(); await clear();
 await patch({ selection: { nodes: ["c"], edges: [], ties: [] } });
 await settle();
 assert.deepEqual(await page.evaluate(() => window.__scrolls), ["c"], "changed selection reveals its row once");
 await clear();
 for (const change of [{ groupBy: "steps" }, { groupBy: "component" }, { sortBy: "name" }, { sortBy: "fields" }, { folded: ["component:circle"] }, { folded: [] }]) { await settings(change); await settle(); }
 await patch({ pan: { x: 30, y: 20 }, zoom: 1.5 }); await patch({ pan: { x: 0, y: 0 }, zoom: 1 });
 await page.setViewportSize({ width: 1000, height: 700 }); await page.setViewportSize({ width: 1200, height: 800 });
 await page.evaluate(() => window.__testChannel.transact("unrelated", [{ type: "set", path: ["nodes", "n2", "data", "value"], value: 9 }]));
 await settle();
 assert.equal(await scrolls(), 0, "regroup/sort/fold/pan/zoom/resize/edit do not scroll");
 // A selection with no row does nothing, now or after a later regroup.
 await patch({ selection: { nodes: ["hidden-none"], edges: [], ties: [] } }); await settle();
 await patch({ selection: { nodes: ["a"], edges: [], ties: [] } }); await settle();
 assert.equal(await scrolls(), 0, "node outside the Outline does not scroll");
 await patch({ spotlight: "f1" }); await settle();
 assert.equal(await scrolls(), 0, "a later regroup that lists the selection does not reveal it");
 await patch({ selection: { nodes: [], edges: [], ties: [] } }); await settle();
 // Rapid changes and deleting the selected node: no exceptions, only the final reveal.
 await clear();
 await patch({ spotlight: "f2" });
 await page.evaluate(() => { const ch = window.__testChannel; for (const id of ["c", "n1", "n2", "f2"]) ch.setView({ ...ch.view(), selection: { nodes: [id], edges: [], ties: [] } }); });
 await settle();
 assert.deepEqual(await page.evaluate(() => window.__scrolls), ["f2"], "rapid changes reveal only the last");
 await page.evaluate(() => window.__testChannel.transact("del", [{ type: "remove", path: ["edges", "c-marks-f2-marks"] }, { type: "remove", path: ["nodes", "c"] }]));
 await patch({ selection: { nodes: ["c"], edges: [], ties: [] } }); await settle();
 await page.evaluate(() => window.__testChannel.undo()); await settle();
 await patch({ mode: "normal" }); await settle();
 await patch({ mode: "tune", spotlight: "f2" }); await settle();
 assert.deepEqual(errors, []);
 console.log("PASS Outline rows match core model across Frame/regroup/sort/fold/empty/edit/undo cycles; clicks keep Board selection and Outline highlight in step; no page errors");
} finally {
 await browser?.close();
 server.kill();
 await new Promise((resolve) => server.once("exit", resolve));
 await rm(dir, { recursive: true, force: true });
}
