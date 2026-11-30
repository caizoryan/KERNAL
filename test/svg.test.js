import { test } from "node:test";
import assert from "node:assert/strict";
import * as svg from "../components/svg.js";

const close = (actual, expected) => Object.entries(expected).forEach(([key, value]) => assert.ok(Math.abs(actual[key] - value) < 1e-9, `${key}: ${actual[key]} ≠ ${value}`));

test("the aspect comes from the viewBox, else width and height, else square", () => {
	assert.equal(svg.svgAspect('<svg viewBox="0 0 200 50" width="10" height="10"></svg>'), 0.25);
	assert.equal(svg.svgAspect("<svg width='40px' height='20px'></svg>"), 0.5);
	assert.equal(svg.svgAspect("<svg></svg>"), 1);
	assert.equal(svg.svgAspect("not an svg"), 1);
});

test("the mark is the drawing's vector marks, its viewBox fitted to the box and turned about its centre", () => {
	const out = svg.transform({ svg: '<svg viewBox="10 0 100 50"><rect x="10" y="0" width="100" height="50" fill="red"/></svg>', x: 10, y: 20, width: 80, rotation: 30 });
	assert.equal(out.height, 40);
	const [outer] = out.marks;
	assert.deepEqual({ ...outer, marks: undefined }, { type: "group", x: 10, y: 20, rotation: 30, originX: 40, originY: 20, marks: undefined });
	assert.deepEqual(outer.marks, [{ type: "group", matrix: [0.8, 0, 0, 0.8, -8, -0], marks: [{ type: "rect", x: 10, y: 0, width: 100, height: 50, fill: "red", stroke: null, strokeWeight: 1 }] }]);
	assert.deepEqual(svg.transform({ svg: "", x: 0, y: 0, width: 10 }).marks, []);
});

test("the handle hits the turned box", () => {
	const fields = { x: 0, y: 0, width: 100, height: 20, rotation: 90 };
	// Turned a quarter about (50, 10), the box spans x 40–60 and y −40–60.
	assert.ok(svg.onBox(fields, { x: 50, y: -35 }));
	assert.ok(!svg.onBox(fields, { x: 5, y: 10 }));
});

test("a corner grip scales about the opposite corner, aspect kept", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
	close(svg.scaledSvg(fields, "se", 100, 50, []), { width: 200, x: 0, y: 0 });
	close(svg.scaledSvg(fields, "nw", 50, 25, []), { width: 50, x: 50, y: 25 });
	close(svg.scaledSvg(fields, "e", 20, 999, []), { width: 120, x: 0, y: -5 });
});

test("a turned box scales along its own axes and keeps the opposite corner still", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 90 };
	// Turned a quarter, the east grip points down: dragging down 100 doubles it, the west edge's middle (50, -25) held.
	const out = svg.scaledSvg(fields, "e", 0, 100, []);
	close(out, { width: 200 });
	const centre = { x: out.x + 100, y: out.y + 50 };
	close({ x: centre.x, y: centre.y - 100 }, { x: 50, y: -25 });
});

test("wired fields are left alone", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
	assert.deepEqual(svg.scaledSvg(fields, "se", 10, 10, ["width"]), {});
	assert.deepEqual(Object.keys(svg.scaledSvg(fields, "nw", 10, 10, ["x"])), ["width"]);
	assert.deepEqual(svg.turnedSvg(fields, { x: 50, y: -20 }, 10, 0, ["rotation"]), {});
});

test("the rotate dot turns about the centre", () => {
	const fields = { x: 0, y: 0, width: 100, height: 50, rotation: 10 };
	// From straight above the centre (50, 25) round to its right: a quarter turn clockwise.
	close(svg.turnedSvg(fields, { x: 50, y: -25 }, 50, 50, []), { rotation: 100 });
});

test("the drawing is the node's tree while the text is the one it was written as, else the text parsed", async () => {
	const { parseXML, serializeXML } = await import("../core/svg-marks.js");
	const text = '<svg viewBox="0 0 100 100"><rect width="10" height="10" fill="red"/></svg>';
	const edited = { ...parseXML(text) };
	edited.children = [{ ...edited.children[0], children: [] }];
	const typed = serializeXML(edited);
	const data = { tree: edited, treeOf: typed };
	assert.equal(svg.treeFor(typed, data), edited);
	// The text moved on (typed, pasted or wired in): an import.
	assert.notEqual(svg.treeFor(text, data), edited);
	assert.notEqual(svg.treeFor(typed, data, true), edited);
	assert.equal(svg.transform({ svg: typed, width: 10 }, data).marks.length, 0);
	assert.equal(svg.transform({ svg: text, width: 10 }, data).marks.length, 1);
});

test("the placement carries viewBox units to the Frame, scaled, turned about the box centre and moved", () => {
	const at = (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
	const m = svg.placementMatrix({ x: 10, y: 20, width: 200, rotation: 0 }, { x: 0, y: 0, width: 100, height: 50 });
	close(at(m, 100, 50), { x: 210, y: 120 });
	const turned = svg.placementMatrix({ x: 0, y: 0, width: 200, rotation: 90 }, { x: 0, y: 0, width: 100, height: 100 });
	// A quarter turn about the centre (100, 100): the top-left corner goes to the top-right.
	close(at(turned, 0, 0), { x: 200, y: 0 });
});

test("a new path joins the end of the root svg with the last element's paint, else a black hairline", async () => {
	const { parseXML } = await import("../core/svg-marks.js");
	const tree = parseXML('<svg viewBox="0 0 10 10"><g><rect width="1" height="1" fill="red"/></g></svg>');
	assert.deepEqual(svg.rootAddress(tree), [0]);
	assert.deepEqual(svg.newPathStyle(tree, null), { stroke: "black", "stroke-width": "1", fill: "none" });
	assert.equal(svg.newPathStyle(tree, [0, 0, 0]).fill, "red");
	const added = svg.withNewPath(tree, "M0 0L1 1", svg.newPathStyle(tree, null));
	assert.deepEqual(added.address, [0, 1]);
	assert.equal(added.tree.children[0].children[1].attrs.d, "M0 0L1 1");
});

test("writing geometry edits d or points; closing renames a polyline; an emptied path goes", async () => {
	const { parseXML } = await import("../core/svg-marks.js");
	const tree = parseXML('<svg><path d="M0 0L5 5"/><polyline points="0,0 5,5 9,0"/></svg>');
	assert.equal(svg.writeGeometry(tree, [0, 0], "M1 1L2 2").children[0].children[0].attrs.d, "M1 1L2 2");
	assert.equal(svg.writeGeometry(tree, [0, 0], "").children[0].children.length, 1);
	const points = svg.geometryOf(tree.children[0].children[1]);
	assert.equal(points.length, 3);
	const closed = svg.writeGeometry(tree, [0, 1], points, { closed: true }).children[0].children[1];
	assert.equal(closed.name, "polygon");
	assert.equal(closed.attrs.points, "0,0 5,5 9,0");
	assert.ok(svg.editableName("polygon") && !svg.editableName("rect"));
});
