import test from "node:test";
import assert from "node:assert/strict";
import { validateArrangement, reconcile } from "../core/radial-arrangement.js";
import { DEFAULT_ARRANGEMENT } from "../core/radial-menu.js";

test("the default arrangement is valid and kept as it is", () => {
	const checked = validateArrangement(DEFAULT_ARRANGEMENT);
	assert.equal(checked.ok, true);
	assert.deepEqual(checked.arrangement, DEFAULT_ARRANGEMENT);
});

test("a malformed arrangement is refused", () => {
	for (const bad of [null, [], "x", {}, { wedges: "x" }, { wedges: [1] }, { wedges: [{ special: "other" }] }, { wedges: [{ wedges: [] }] }, { wedges: [""] }])
		assert.equal(validateArrangement(bad).ok, false, JSON.stringify(bad));
});

test("depth and size are bounded", () => {
	let deep = { label: "x", wedges: [] };
	for (let i = 0; i < 10; i++) deep = { label: "x", wedges: [deep] };
	assert.equal(validateArrangement(deep).ok, false);
	assert.equal(validateArrangement({ wedges: Array.from({ length: 501 }, () => "a") }).ok, false);
});

test("unknown keys are dropped and the root label defaults", () => {
	const checked = validateArrangement({ extra: 1, wedges: ["a", { special: "more", x: 1 }] });
	assert.deepEqual(checked.arrangement, { label: "Radial menu", wedges: ["a", { special: "more" }] });
});

test("the newer record wins, and a reset beats an older edit", () => {
	const edit = { arrangement: { wedges: [] }, updated: "2026-01-01T00:00:00.000Z" };
	const reset = { arrangement: null, updated: "2026-01-02T00:00:00.000Z" };
	assert.equal(reconcile(edit, reset), "pull");
	assert.equal(reconcile(reset, edit), "push");
	assert.equal(reconcile(edit, edit), null);
	assert.equal(reconcile(null, edit), "pull");
	assert.equal(reconcile(edit, { arrangement: null, updated: null }), "push");
	assert.equal(reconcile(null, { arrangement: null, updated: null }), null);
});
