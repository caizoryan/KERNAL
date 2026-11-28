import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { DEFAULT_ARRANGEMENT, ringAt, resolveCommand } from "../core/radial-menu.js";

const add = (id) => ({ id, kind: "Add", label: id });
const commands = [add("core/frame"), add("core/circle"), { id: "mode-view", kind: "Action", label: "View mode" }, { id: "connect", kind: "Action", label: "Connect", enabled: () => false }];

test("the default first Ring has 8 wedges in compass order", () => {
	const ring = ringAt(DEFAULT_ARRANGEMENT, [], commands);
	assert.deepEqual(ring.wedges.map((wedge) => [wedge.kind, wedge.label]), [
		["selection", "Selection"], ["ring", "Marks"], ["command", "frame"], ["ring", "Effects"],
		["more", "More"], ["ring", "Values"], ["ring", "Structure"], ["ring", "Modes"],
	]);
});

test("a bare id resolves to a core/ component, and a bare key resolves from either form", () => {
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [], commands).wedges[2].id, "core/frame");
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [], [add("frame")]).wedges[2].id, "frame");
	assert.equal(ringAt({ label: "r", wedges: ["core/frame"] }, [], [add("frame")]).wedges[0].dimmed, false);
});

test("an unknown id is kept and dimmed; a disabled Command is dimmed", () => {
	const ring = ringAt({ label: "r", wedges: ["gone", "connect", "mode-view"] }, [], commands);
	assert.deepEqual(ring.wedges.map((wedge) => wedge.dimmed), [true, true, false]);
	assert.equal(ring.wedges.length, 3);
});

test("a path opens a nested Ring; a path into a Command is null", () => {
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [7], commands).label, "Modes");
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [2], commands), null);
});

test("a path two levels deep returns the nested Ring", () => {
	const ring = ringAt(DEFAULT_ARRANGEMENT, [3, 0], commands);
	assert.equal(ring.label, "Blur");
	assert.ok(ring.wedges.every((wedge) => wedge.kind === "command"));
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [3, 0, 0], commands), null);
});

// Every Core component is a directory or a top-level .js in components/; plus the Mode Actions.
const here = new URL("../components/", import.meta.url);
const core = readdirSync(here, { withFileTypes: true }).map((entry) => (entry.isDirectory() ? entry.name : entry.name.replace(/\.js$/, "")));
const real = [...core.map(add), ...["mode-normal", "mode-view", "mode-tune"].map((id) => ({ id, kind: "Action", label: id }))];

function walk(ring, visit) {
	visit(ring);
	for (const wedge of ring.wedges) if (wedge.wedges) walk(wedge, visit);
}

test("every default Ring has at most 8 wedges", () => {
	walk(DEFAULT_ARRANGEMENT, (ring) => assert.ok(ring.wedges.length <= 8, `${ring.label} has ${ring.wedges.length}`));
});

test("every default Command id resolves to a real component or Action", () => {
	walk(DEFAULT_ARRANGEMENT, (ring) => {
		for (const wedge of ring.wedges) if (typeof wedge === "string") assert.ok(resolveCommand(real, wedge), `${wedge} in ${ring.label}`);
	});
});

// ---- the Selection Ring (ticket 04)
const action = (id, enabled) => ({ id, kind: "Action", label: id, ...(enabled && { enabled }) });
const childCount = (list) => (path) => ringAt(DEFAULT_ARRANGEMENT, path, list)?.wedges.length ?? null;

test("with nothing on offer the Selection wedge is dimmed, keeps its place, and its Ring is empty", () => {
	const list = [...commands, action("swap", () => false)];
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [], list).wedges[0].dimmed, true);
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [], list).wedges[0].kind, "selection");
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [0], list), null);
	assert.equal(childCount(list)([0]), null); // the gesture can't open it
});

test("the Selection Ring lists enabled Actions in list order, never those without `enabled`", () => {
	const list = [action("undo"), action("swap", () => true), add("core/circle"), action("mode-view"), action("connect", () => true), action("merge", () => false)];
	const ring = ringAt(DEFAULT_ARRANGEMENT, [0], list);
	assert.deepEqual(ring.wedges.map((wedge) => wedge.id), ["swap", "connect"]);
	assert.ok(ring.wedges.every((wedge) => wedge.kind === "command" && !wedge.dimmed));
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [], list).wedges[0].dimmed, false);
	assert.equal(childCount(list)([0]), 2);
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [0, 1], list), null); // a Command, not a Ring
});

// ---- overflow to More… (ticket 06)
const ids = (n) => Array.from({ length: n }, (_, i) => `c${i}`);
const many = ids(12).map((id) => ({ id, kind: "Action", label: id }));

test("a Ring with 9 wedges shows 7 and More… carrying the remaining 2 ids", () => {
	const ring = ringAt({ label: "r", wedges: ids(9) }, [], many);
	assert.equal(ring.wedges.length, 8);
	assert.deepEqual(ring.wedges.slice(0, 7).map((wedge) => wedge.id), ids(7));
	assert.deepEqual(ring.wedges[7], { kind: "more", label: "More…", rest: ["c7", "c8"], dimmed: false });
});

test("a Ring with exactly 8 wedges shows all 8 and no More…", () => {
	const ring = ringAt({ label: "r", wedges: ids(8) }, [], many);
	assert.deepEqual(ring.wedges.map((wedge) => wedge.id), ids(8));
});

test("a nested Ring in the overflow is flattened into the rest, in order", () => {
	const arrangement = { label: "r", wedges: [...ids(7), "c7", { label: "n", wedges: ["c8", { label: "m", wedges: ["c9"] }] }, "c10"] };
	const ring = ringAt(arrangement, [], many);
	assert.deepEqual(ring.wedges[7].rest, ["c7", "c8", "c9", "c10"]);
	assert.equal(ring.wedges.length, 8);
});

test("the Selection Ring with 10 Actions on offer shows 7 and More… with the other 3", () => {
	const list = Array.from({ length: 10 }, (_, i) => action(`a${i}`, () => true));
	const ring = ringAt(DEFAULT_ARRANGEMENT, [0], list);
	assert.equal(ring.wedges.length, 8);
	assert.deepEqual(ring.wedges[7].rest, ["a7", "a8", "a9"]);
	assert.equal(childCount(list)([0]), 8);
});

test("the Selection Ring with exactly 8 Actions shows all 8", () => {
	const list = Array.from({ length: 8 }, (_, i) => action(`a${i}`, () => true));
	assert.ok(ringAt(DEFAULT_ARRANGEMENT, [0], list).wedges.every((wedge) => wedge.kind === "command"));
});

test("the first Ring's own special More wedge carries no rest", () => {
	assert.equal(ringAt(DEFAULT_ARRANGEMENT, [], commands).wedges[4].rest, undefined);
});

test("a dimmed Command keeps its position among its neighbours", () => {
	const ring = ringAt({ label: "r", wedges: ["mode-view", "connect", "gone", "mode-view"] }, [], commands);
	assert.deepEqual(ring.wedges.map((wedge) => [wedge.label, wedge.dimmed]), [["View mode", false], ["Connect", true], ["gone", true], ["View mode", false]]);
});
