import { test } from "node:test";
import assert from "node:assert/strict";
import * as pathText from "../components/path-text/path-text.js";

const text = { type: "text", text: "AB C", x: 0, y: 0, width: 400, fontSize: 20, fill: "#eee" };
const run = (extra = {}, path = [{ type: "path", d: "M0 100L300 100" }]) => pathText.transform({ marks: [text], path, ...extra }, { spacing: 40, offset: 10, orient: "upright", bead: 1.4, beadFill: "#ccc", precision: 1 });

test("letters stand spacing apart along the path, spaces skipped", () => {
	const { letters, count } = run();
	assert.equal(count, 3);
	assert.deepEqual(letters.map((mark) => mark.text), ["A", "B", "C"]);
	assert.deepEqual(letters.map((mark) => mark.x), [10, 50, 90]);
	letters.forEach((mark) => assert.equal(mark.align, "center"));
});

test("overlapping beads merge into one strand behind the letters", () => {
	const close = run({ spacing: 20 });
	assert.equal(close.beads.length, 1);
	assert.equal(close.beads[0].fill, "#ccc");
	assert.equal(close.beads[0].d.match(/M/g).length, 1, "28-wide beads 20 apart: one outline");
	assert.equal(close.marks[0], close.beads[0], "the strand is drawn under the letters");
	assert.equal(run().beads[0].d.match(/M/g).length, 3, "40 apart they stand apart");
});

test("past an open path's end the letters carry on straight", () => {
	const { letters } = run({ offset: 280 });
	assert.deepEqual(letters.map((mark) => Math.round(mark.x)), [280, 320, 360]);
});

test("tangent turns each letter with the path", () => {
	const { letters } = run({ orient: undefined }, [{ type: "path", d: "M0 0L0 300" }]);
	assert.equal(letters[0].type, "text");
	const turned = pathText.transform({ marks: [text], path: [{ type: "path", d: "M0 0L0 300" }] }, { spacing: 40, offset: 0, orient: "tangent", bead: 0 });
	assert.equal(turned.letters[0].type, "group");
	assert.equal(turned.letters[0].rotation, 90);
	assert.equal(turned.beads.length, 0);
});

test("square beads are squares a bead wide, merging where they overlap", () => {
	const squares = pathText.transform({ marks: [text], path: [{ type: "path", d: "M0 100L300 100" }] }, { spacing: 40, offset: 10, orient: "upright", bead: 1.4, beadShape: "square", beadFill: "#ccc", precision: 1 });
	const outlines = squares.beads[0].d.split("M").filter(Boolean);
	assert.equal(outlines.length, 3, "40 apart, 28-wide squares stand apart");
	assert.equal(outlines[0].split("L").length, 4, "each a four-cornered outline");
	const close = pathText.transform({ marks: [text], path: [{ type: "path", d: "M0 100L300 100" }] }, { spacing: 20, offset: 10, orient: "upright", bead: 1.4, beadShape: "square", precision: 1 });
	assert.equal(close.beads[0].d.match(/M/g).length, 1, "20 apart they merge into one bar");
});

test("diamond beads are diamonds with their tips a bead apart", () => {
	const out = pathText.transform({ marks: [text], path: [{ type: "path", d: "M0 100L300 100" }] }, { spacing: 40, offset: 10, orient: "upright", bead: 1.4, beadShape: "diamond", precision: 1 });
	const outlines = out.beads[0].d.split("M").filter(Boolean);
	assert.equal(outlines.length, 3, "40 apart, 28-wide diamonds stand apart");
	const points = outlines[0].replace("Z", "").split("L").map((pair) => pair.split(" ").map(Number));
	assert.equal(points.length, 4, "each a four-cornered outline");
	const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
	assert.equal(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), "as tall as it is wide");
	assert.ok(points.some(([x, y]) => y === 100 && x === Math.min(...xs)), "a tip, not a side, at the left");
});

// ---- fading in: `typed` from a typewriter brings each letter in over its own turn.
const typedRun = (typed, extra = {}) => pathText.transform({ marks: [text], path: [{ type: "path", d: "M0 100L300 100" }], typed }, { spacing: 40, offset: 10, orient: "upright", bead: 1.4, beadFill: "#ccc", precision: 1, fade: 1, beadIn: "fade", ...extra });

test("with typed wired, the letter being typed fades in and its bead stands apart until whole", () => {
	// "AB C": A at 0, B at 1, the space at 2, C at 3. typed 3.25: C a quarter through its turn.
	const out = typedRun(3.25);
	assert.deepEqual(out.letters.map((m) => m.opacity), [undefined, undefined, 0.25]);
	assert.equal(out.beads.length, 2, "the strand of A and B, and C's bead on its own");
	assert.equal(out.beads[1].opacity, 0.25);
	assert.equal(out.beads[0].opacity, undefined);
	const whole = typedRun(4);
	assert.equal(whole.beads.length, 1);
	assert.ok(whole.letters.every((m) => m.opacity === undefined));
});

test("beadIn grow merges a growing bead into the strand, and fade 0 or no typed shows letters whole", () => {
	const grown = typedRun(3.25, { beadIn: "grow" });
	assert.equal(grown.beads.length, 1);
	assert.equal(grown.letters[2].opacity, 0.25);
	assert.ok(typedRun(3.25, { fade: 0 }).letters.every((m) => m.opacity === undefined));
	assert.ok(run().letters.every((m) => m.opacity === undefined));
	const half = typedRun(3.25, { fade: 0.5 });
	assert.equal(half.letters[2].opacity, 0.5, "fade 0.5: in by halfway through its turn");
});

test("beadIn static shows each letter and bead whole the moment it is typed, typed wired or not", () => {
	const out = typedRun(3.25, { beadIn: "static" });
	assert.equal(out.beads.length, 1);
	assert.ok(out.letters.every((m) => m.opacity === undefined));
	assert.equal(out.beads[0].opacity, undefined);
});
