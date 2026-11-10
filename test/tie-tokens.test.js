import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createComputed } from "../vendor/solid/solid.js";
import { browserModule } from "./support/browser-module.js";
const { tieTokens } = await browserModule("app/tie-tokens.js");
test("Tie tokens are cached through route reads and refresh only on theme/stylesheet changes", () => {
 let reads = 0, notify, loaded, stopped = false, pitch = "6", updates = 0;
 const document = { documentElement: {}, addEventListener: (_, fn) => loaded = fn, removeEventListener: () => stopped = true };
 class Observer { constructor(fn) { notify = fn; } observe() {} disconnect() { stopped = true; } }
 createRoot((dispose) => {
  const tokens = tieTokens({ document, Observer, computedStyle: () => { reads++; return { getPropertyValue: (name) => name === "--tie-pitch" ? pitch : "" }; } });
  createComputed(() => { tokens(); updates++; });
  for (let i = 0; i < 100; i++) assert.equal(tokens().pitch, 6);
  assert.equal(reads, 1);
  loaded({ target: { tagName: "IMG" } });
  assert.equal(reads, 1);
  notify();
  assert.equal(updates, 1, "equal tokens do not invalidate routes");
  pitch = "8"; loaded({ target: { tagName: "LINK" } });
  assert.equal(tokens().pitch, 8);
  assert.equal(updates, 2);
  dispose();
  assert.ok(stopped);
 });
});
