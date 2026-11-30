import { test } from "node:test";
import assert from "node:assert/strict";
import { parseXML, serializeXML, marksOfTree, svgMarks } from "../core/svg-marks.js";
import { elementAt, svgElements, elementAtPoint, setAttrs, removeElement, insertElement, moveElement, styleOf, newPathElement } from "../core/svg-tree.js";

const SRC = `<svg viewBox="0 0 100 100" fill="red">
	<rect x="0" y="0" width="10" height="10"/>
	<g transform="translate(20 30) scale(2)" stroke="blue" stroke-width="3">
		<circle cx="5" cy="5" r="5"/>
		<defs><rect id="d" width="5" height="5"/></defs>
		<g transform="rotate(90)"><path d="M0 0L10 0L10 5Z" fill="green"/></g>
	</g>
	<rect width="4" height="4" display="none"/>
</svg>`;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ""} ${a} ≠ ${b}`);

test("addresses lead from the root and elementAt finds them", () => {
	const tree = parseXML(SRC);
	assert.equal(elementAt(tree, []), tree);
	assert.equal(elementAt(tree, [0]).name, "svg");
	assert.equal(elementAt(tree, [0, 1, 0]).name, "circle");
	assert.equal(elementAt(tree, [0, 9]), null);
});

test("svgElements lists drawable shapes in paint order with accumulated matrices", () => {
	const els = svgElements(parseXML(SRC));
	assert.deepEqual(els.map((e) => e.address), [[0, 0], [0, 1, 0], [0, 1, 2, 0]]);
	assert.deepEqual(els[1].matrix, [2, 0, 0, 2, 20, 30]);
	assert.deepEqual(els[1].bounds, { left: 20, top: 30, right: 40, bottom: 50 });
	// rotate(90) maps (x, y) to (-y, x), then scale 2 and translate
	const [a, b, c, d, e, f] = els[2].matrix;
	[a, b, c, d, e, f].forEach((v, i) => near(v, [0, 2, -2, 0, 20, 30][i], "matrix " + i));
	const { left, top, right, bottom } = els[2].bounds;
	[left, top, right, bottom].forEach((v, i) => near(v, [10, 30, 20, 50][i], "bounds " + i));
});

test("hit testing returns the topmost element, or null", () => {
	const tree = parseXML(SRC);
	assert.deepEqual(elementAtPoint(tree, { x: 5, y: 5 }), [0, 0]);
	assert.deepEqual(elementAtPoint(tree, { x: 30, y: 40 }), [0, 1, 0]);
	assert.equal(elementAtPoint(tree, { x: 90, y: 90 }), null);
	assert.deepEqual(elementAtPoint(tree, { x: 12, y: 5 }, 3), [0, 0]);
});

test("set, remove and insert return new trees and share untouched subtrees", () => {
	const tree = parseXML(SRC);
	const frozen = JSON.stringify(tree);
	const set = setAttrs(tree, [0, 0], { fill: "blue", width: undefined });
	assert.equal(elementAt(set, [0, 0]).attrs.fill, "blue");
	assert.equal("width" in elementAt(set, [0, 0]).attrs, false);
	assert.equal(elementAt(set, [0, 1]), elementAt(tree, [0, 1]));
	const removed = removeElement(tree, [0, 1]);
	assert.equal(elementAt(removed, [0]).children.length, 2);
	assert.equal(elementAt(removed, [0, 0]), elementAt(tree, [0, 0]));
	const added = insertElement(tree, [0, 1], 1, newPathElement("M0 0L1 1", { stroke: "red" }));
	assert.equal(elementAt(added, [0, 1, 1]).name, "path");
	assert.equal(elementAt(added, [0, 1, 0]), elementAt(tree, [0, 1, 0]));
	assert.equal(elementAt(insertElement(tree, [0], undefined, newPathElement("M0 0")), [0, 3]).name, "path");
	assert.equal(JSON.stringify(tree), frozen);
});

test("moveElement shifts bounds by exactly dx, dy under a scaled, rotated parent", () => {
	const tree = parseXML(SRC);
	for (const address of [[0, 0], [0, 1, 0], [0, 1, 2, 0]]) {
		const before = svgElements(tree).find((e) => e.address.join() === address.join()).bounds;
		const moved = moveElement(tree, address, 7, -3);
		const after = svgElements(moved).find((e) => e.address.join() === address.join()).bounds;
		for (const k of ["left", "top"]) near(after[k] - before[k], k === "left" ? 7 : -3, address + k);
		for (const k of ["right", "bottom"]) near(after[k] - before[k], k === "right" ? 7 : -3, address + k);
	}
	assert.equal(elementAt(tree, [0, 0]).attrs.transform, undefined);
});

test("moveElement merges with a leading translate", () => {
	const tree = parseXML('<svg><rect width="5" height="5" transform="translate(1 2) scale(2)"/></svg>');
	const moved = moveElement(tree, [0, 0], 3, 4);
	assert.equal(elementAt(moved, [0, 0]).attrs.transform, "translate(4 6) scale(2)");
	const bare = moveElement(parseXML('<svg><rect width="5" height="5"/></svg>'), [0, 0], 3, 4);
	assert.equal(elementAt(bare, [0, 0]).attrs.transform, "translate(3 4)");
});

test("styleOf resolves inherited fill, stroke and stroke-width", () => {
	const tree = parseXML(SRC);
	assert.deepEqual(styleOf(tree, [0, 1, 0]), { fill: "red", stroke: "blue", "stroke-width": "3" });
	assert.deepEqual(styleOf(tree, [0, 1, 2, 0]), { fill: "green", stroke: "blue", "stroke-width": "3" });
	assert.deepEqual(styleOf(parseXML("<svg><path d='M0 0'/></svg>"), [0, 0]), { fill: "black", stroke: "none", "stroke-width": "1" });
});

test("serialising round-trips to the same marks, escaping text and attributes", () => {
	const tree = parseXML(`<svg viewBox="0 0 10 10"><style>.a{fill:lime}</style><path class="a" d="M0 0L5 5" data-x='a"&amp;&lt;b'/><g><rect width="2" height="2"/></g></svg>`);
	const text = serializeXML(tree);
	assert.match(text, /data-x="a&quot;&amp;&lt;b"/);
	assert.match(text, /<rect width="2" height="2"\/>/);
	assert.deepEqual(marksOfTree(parseXML(text)), marksOfTree(tree));
	assert.deepEqual(parseXML(text).children[0].children[1].attrs["data-x"], 'a"&<b');
	assert.deepEqual(svgMarks(SRC), marksOfTree(parseXML(SRC)));
	assert.deepEqual(marksOfTree(parseXML(serializeXML(parseXML(SRC)))), svgMarks(SRC));
});

test("renameElement changes the name and keeps the attributes", async () => {
	const { renameElement } = await import("../core/svg-tree.js");
	const { parseXML } = await import("../core/svg-marks.js");
	const tree = parseXML('<svg><polyline points="0,0 1,1 2,0"/></svg>');
	const next = renameElement(tree, [0, 0], "polygon");
	assert.equal(next.children[0].children[0].name, "polygon");
	assert.equal(next.children[0].children[0].attrs.points, "0,0 1,1 2,0");
	assert.equal(tree.children[0].children[0].name, "polyline");
});
