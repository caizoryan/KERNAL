// Phase 2 acceptance against the actual Board/Outline/Frame handlers and two real channels.
// Disposable documents only; main.js is instrumented in the response, never on disk.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
const root = new URL("../", import.meta.url);
const dir = await mkdtemp(join(tmpdir(), "publisher-board-model-"));
await mkdir(join(dir, "selection"));
const document = {
 nodes: {
  a: { component: "circle", x: 40, y: 50, data: { x: 60, y: 70, radius: 25 } },
  b: { component: "circle", x: 300, y: 50, data: { x: 160, y: 120, radius: 20 } },
  hidden: { component: "circle", x: 40, y: 400, data: { x: 10, y: 10 } },
  f: { component: "frame", x: 600, y: 50, data: { width: 260, height: 220 } },
 },
 edges: Object.fromEntries(["a", "b"].flatMap((id) => ["marks", "handle"].map((output) => [`${id}-${output}`, { from: { node: id, output }, to: { node: "f", input: output } }]))),
 ties: { t: { x: 500, y: 300 } }, variables: {}, functions: {},
};
document.edges["a-marks"].ties = ["t"];
await writeFile(join(dir, "selection", "document.json"), JSON.stringify({ logPosition: 0, document }));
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
 const page = await context.newPage(), other = await context.newPage(), errors = [];
 for (const tab of [page, other]) { tab.on("pageerror", (error) => errors.push(error.message)); await tab.goto(`${origin}/d/selection`); await tab.waitForFunction(() => window.__publisherReady); }
 const state = { pan: { x: 0, y: 0 }, zoom: 1, selection: { nodes: [], edges: [], ties: [] }, panels: { palette: false, inspector: false }, mode: "normal", level: 7, focus: 0 };
 const set = (changes = {}) => page.evaluate((view) => window.__testChannel.setView(view), { ...state, ...changes });
 const selection = () => page.evaluate(() => window.__testChannel.view().selection);
 const selected = (nodes, edges = [], ties = []) => ({ nodes, edges, ties });
 const title = (id) => page.locator(`.node[data-id="${id}"] .node-title`);
 await set({ selection: selected(["a", "b"]) });
 const box = await title("a").boundingBox();
 await page.mouse.move(box.x + 20, box.y + 12); await page.mouse.down();
 assert.deepEqual(await selection(), selected(["a", "b"]), "down retains all participants");
 await page.mouse.up();
 assert.deepEqual(await selection(), selected(["a"]), "click release narrows");
 await set({ selection: selected(["a", "b"]) });
 await page.mouse.move(box.x + 20, box.y + 12); await page.mouse.down(); await page.mouse.move(box.x + 35, box.y + 22, { steps: 4 }); await page.mouse.up();
 assert.deepEqual(await selection(), selected(["a", "b"]), "drag does not narrow");
 assert.deepEqual(await page.evaluate(() => [window.__testChannel.document().nodes.a.x, window.__testChannel.document().nodes.b.x]), [55, 315]);
 // Deferred release must not overwrite selection reconciled while the pointer is held.
 for (const pinned of [false, true]) {
  const view = { selection: selected(["a", "b"]), ...(pinned && { pinned: { a: { x: 40, y: 50 } } }) };
  const holdTitle = async () => {
   await set(view);
   const at = await title("a").boundingBox();
   await page.mouse.move(at.x + 20, at.y + 12);
   await page.mouse.down();
  };
  await holdTitle();
  await other.evaluate(async () => {
   const { renameNode } = await import("/core/edits.js");
   const channel = window.__testChannel, edit = renameNode(channel.document(), "a", "renamed-a");
   channel.transact(edit.name, edit.operations, { rename: edit.rename });
  });
  await page.waitForFunction(() => !!window.__testChannel.document().nodes["renamed-a"]);
  assert.deepEqual(await selection(), selected(["renamed-a", "b"]), "remote rename follows selection before release");
  await page.mouse.up();
  assert.deepEqual(await selection(), selected(["renamed-a", "b"]), `${pinned ? "pinned" : "normal"} release preserves remote rename`);
  await other.evaluate(() => window.__testChannel.undo());
  await page.waitForFunction(() => !!window.__testChannel.document().nodes.a);
  assert.deepEqual(await selection(), selected(["a", "b"]), "rename undo still carries the selection");

  await holdTitle();
  await other.evaluate(async () => {
   const { removeSelection } = await import("/core/edits.js");
   const channel = window.__testChannel, edit = removeSelection(channel.document(), { nodes: ["a"], edges: [], ties: [] });
   channel.transact(edit.name, edit.operations);
  });
  await page.waitForFunction(() => !window.__testChannel.document().nodes.a);
  assert.deepEqual(await selection(), selected(["b"]), "remote deletion prunes before release");
  await page.mouse.up();
  assert.deepEqual(await selection(), selected(["b"]), `${pinned ? "pinned" : "normal"} release does not resurrect a deleted id`);
  await other.evaluate(() => window.__testChannel.undo());
  await page.waitForFunction(() => !!window.__testChannel.document().nodes.a);
  assert.deepEqual(await selection(), selected(["b"]), "remote deletion undo after release does not reselect");
 }
 await set({ selection: selected(["a", "b"]) });
 await page.keyboard.down("Shift"); await page.mouse.click(1100, 700); await page.keyboard.up("Shift");
 assert.deepEqual(await selection(), selected(["a", "b"]), "shift-empty retains");
 // Region adds a third node rather than replacing selected nodes.
 await page.keyboard.down("Shift"); await page.mouse.move(20, 380); await page.mouse.down(); await page.mouse.move(260, 680, { steps: 4 }); await page.mouse.up(); await page.keyboard.up("Shift");
 assert.deepEqual((await selection()).nodes, ["a", "b", "hidden"]);
 await set({ selection: selected(["a", "b"]), pinned: { a: { x: 40, y: 50 } } });
 await title("a").click({ position: { x: 20, y: 12 } });
 assert.deepEqual(await selection(), selected(["a"]), "pinned click also narrows on release");
 await set({ mode: "tune", spotlight: "f", selection: selected(["b"], ["a-marks"], ["t"]) });
 const row = page.locator('[data-row="a"]'); await row.waitFor();
 await row.click({ modifiers: ["Meta"] });
 assert.deepEqual(await selection(), selected(["b", "a"], ["a-marks"], ["t"]), "Outline Command toggles and retains Edge/Tie selection");
 // A visible Outline row is actionable even though its non-Frame Board card is hidden in tune.
 await row.click();
 await page.keyboard.press("Backspace");
 assert.equal(await page.evaluate(() => !!window.__testChannel.document().nodes.a), false, "tune delete acts on listed selection");
 await page.evaluate(() => window.__testChannel.undo());
 await page.waitForFunction(() => !!window.__testChannel.document().nodes.a);
 // View-level hidden nodes must not be deleted by the same action.
 await set({ level: 2, selection: selected(["hidden"]) });
 await page.keyboard.press("Backspace");
 assert.equal(await page.evaluate(() => !!window.__testChannel.document().nodes.hidden), true);
 // The remaining named actions consume the same actionable-node definition.
 const action = async (label) => {
  await page.keyboard.press("Meta+k");
  await page.locator(".command-bar input").fill(label);
  await page.locator(".command-label").filter({ hasText: new RegExp(`^${label}$`) }).click();
 };
 const undo = async () => {
  await page.evaluate(() => window.__testChannel.undo());
  await page.waitForTimeout(100);
 };
 await set({ mode: "tune", spotlight: "f", selection: selected(["a", "hidden"]) });
 const copied = await page.evaluate(() => {
  const clipboardData = new DataTransfer();
  document.body.dispatchEvent(new ClipboardEvent("copy", { clipboardData, bubbles: true }));
  return JSON.parse(clipboardData.getData("text/plain"));
 });
 assert.deepEqual(Object.keys(copied["local-publisher/nodes"].nodes), ["a"], "copy includes Outline-listed non-Frame, excludes unlisted node");
 await set({ level: 2, selection: selected(["f", "hidden"]) });
 await action("Duplicate selection");
 assert.equal(await page.evaluate(() => Object.keys(window.__testChannel.document().nodes).length), 5, "duplicate acts on one visible Frame only");
 await undo();
 await set({ level: 2, selection: selected(["f", "hidden"]) });
 await action("Group selection");
 assert.deepEqual(await page.evaluate(() => Object.values(window.__testChannel.document().clusters).map((cluster) => cluster.nodes)), [["f"]]);
 await page.evaluate(() => window.__testChannel.transact("hidden fixture cluster", [{ type: "insert", path: ["clusters", "hidden-group"], value: { label: "Hidden", nodes: ["hidden"] } }]));
 await page.keyboard.press("Meta+Shift+g");
 assert.deepEqual(await page.evaluate(() => Object.keys(window.__testChannel.document().clusters)), ["hidden-group"], "ungroup leaves the hidden-only cluster alone");
 await set({ level: 2, selection: selected(["f", "hidden"]) });
 await action("Pin selection to the screen");
 assert.deepEqual(await page.evaluate(() => Object.keys(window.__testChannel.view().pinned)), ["f"], "pin excludes view-level hidden selection");
 await set({ level: 2, selection: selected(["f", "hidden"]) });
 await title("f").click({ modifiers: ["Meta"], position: { x: 20, y: 12 } });
 assert.deepEqual(await page.evaluate(() => [window.__testChannel.document().nodes.f.passThrough, !!window.__testChannel.document().nodes.hidden.passThrough]), [true, false]);
 await undo();
 await set({ level: 2, pinned: { a: { x: 40, y: 50 } }, selection: selected(["a", "b"]) });
 const bBeforeNudge = await page.evaluate(() => window.__testChannel.document().nodes.b.data.x);
 await page.keyboard.press("ArrowRight");
 await set({ mode: "view", level: 2, pinned: { a: { x: 40, y: 50 } }, selection: selected(["a", "b"]) });
 assert.equal(await page.evaluate(() => window.__testChannel.document().nodes.a.data.x), 61, "reactive mode change commits nudge early");
 assert.equal(await page.evaluate(() => window.__testChannel.document().nodes.b.data.x), bBeforeNudge, "nudge ignores the wired but view-level hidden node");
 await undo();
 // Frame modifier selection uses the same central pick and retains Edges/Ties.
 await set({ selection: selected(["b"], ["a-marks"], ["t"]) });
 const canvas = page.locator('.node[data-id="f"] .frame-stage');
 const frame = await canvas.boundingBox();
 await page.mouse.move(frame.x + 60, frame.y + 70); await page.keyboard.down("Shift"); await page.mouse.down(); await page.mouse.up(); await page.keyboard.up("Shift");
 assert.deepEqual(await selection(), selected(["b", "a"], ["a-marks"], ["t"]), "Frame shift picks retain Edge/Tie selection");
 // Both channels are real: deleting elsewhere prunes stored ids, remote undo never reselects.
 await set({ selection: selected(["a"], ["a-marks"], ["t"]) });
 await other.evaluate(() => window.__testChannel.transact("remote delete", [{ type: "remove", path: ["edges", "a-marks"] }, { type: "remove", path: ["ties", "t"] }, { type: "remove", path: ["nodes", "a"] }]));
 await page.waitForFunction(() => !window.__testChannel.document().nodes.a);
 assert.deepEqual(await selection(), selected([]));
 await other.evaluate(() => window.__testChannel.undo());
 await page.waitForFunction(() => !!window.__testChannel.document().nodes.a);
 assert.deepEqual(await selection(), selected([]));
 // Rename and Spotlight lifecycle must update atomically with the Document in both tabs.
 await set({ spotlight: "f", selection: selected(["f"]), pinned: { f: { x: 600, y: 50 } } });
 await other.evaluate(() => window.__testChannel.setView({ ...window.__testChannel.view(), spotlight: "f", selection: { nodes: ["f"], edges: [], ties: [] } }));
 await page.evaluate(async () => {
  const { renameNode } = await import("/core/edits.js");
  const channel = window.__testChannel, edit = renameNode(channel.document(), "f", "renamed-frame");
  channel.transact(edit.name, edit.operations, { rename: edit.rename });
 });
 await other.waitForFunction(() => !!window.__testChannel.document().nodes["renamed-frame"]);
 for (const tab of [page, other]) assert.deepEqual(await tab.evaluate(() => [window.__testChannel.view().selection.nodes, window.__testChannel.view().spotlight]), [["renamed-frame"], "renamed-frame"]);
 await page.evaluate(() => window.__testChannel.transact("stop being Frame", [{ type: "set", path: ["nodes", "renamed-frame", "component"], value: "number" }]));
 await page.waitForFunction(() => window.__testChannel.view().spotlight === null);
 await page.evaluate(() => window.__testChannel.undo());
 await page.waitForFunction(() => window.__testChannel.document().nodes["renamed-frame"].component === "frame");
 assert.equal(await page.evaluate(() => window.__testChannel.view().spotlight), null, "undo does not bring back a cleared Spotlight");
 assert.deepEqual(errors, []);
 console.log("PASS Board title release/drag, pinned release, held-pointer remote rename/delete (normal/pinned), shift empty/region, Outline Command, Frame Shift, shared delete/group/ungroup/copy/duplicate/pin/nudge/pass-through, two-tab deletion/undo, rename/Spotlight lifecycle; no page errors");
} finally {
 await browser?.close();
 server.kill();
 await new Promise((resolve) => server.once("exit", resolve));
 await rm(dir, { recursive: true, force: true });
}
