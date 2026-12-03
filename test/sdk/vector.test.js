// Public SVG, point editing, and vector geometry outcomes shared with the browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import "../../scripts/core-imports.js";
import { elementAtPoint, moveElement, parseXML, serializeSvg, walkSvgTree } from "../../sdk/svg.js";
import { pathPointAdapter, polygonPointAdapter } from "../../sdk/point-adapters.js";
import { markLines } from "../../sdk/mark-rings.js";
import { fieldOperations } from "../../engine/edits.js";
import { applyOperations } from "../../engine/operations.js";

const [svg, union, intersections, trim, squiggle, line, arc, clip, polygon] = await Promise.all(
	["svg", "union", "intersections", "trim", "squiggle", "line", "arc", "clip", "polygon"].map((name) => import(`../../components/core/${name}/${name}.js`)),
);
const defaults = (module) => Object.fromEntries(Object.entries(module.schema).map(([field, spec]) => [field, spec.default]));

test("the same SVG tree gives styled marks, transformed selection, and normalized editable text", () => {
	const tree = parseXML('<svg viewBox="2 4 100 50"><style>#card { fill: green } rect { fill: red }</style><g transform="translate(5 9) scale(2)"><rect id="card" x="1" y="2" width="8" height="10"/><rect display="none" width="90" height="90"/></g></svg>');
	const drawing = walkSvgTree(tree);
	assert.deepEqual(drawing.viewBox, { x: 2, y: 4, width: 100, height: 50 });
	assert.equal(drawing.marks[0].marks[0].fill, "green");
	assert.deepEqual(drawing.elements[0].bounds, { left: 7, top: 13, right: 23, bottom: 33 });
	assert.equal(drawing.elements.length, 1);
	assert.deepEqual(elementAtPoint(tree, { x: 22, y: 30 }).address, [0, 1, 0]);
	const moved = moveElement(tree, [0, 1, 0], 10, -4);
	assert.equal(tree.children[0].children[0], moved.children[0].children[0]);
	assert.deepEqual(walkSvgTree(moved).elements[0].bounds, { left: 17, top: 9, right: 33, bottom: 29 });
	assert.deepEqual(walkSvgTree(parseXML(serializeSvg(moved))).marks, walkSvgTree(moved).marks);
});

test("SVG use resolves local symbols once per paint branch and safely stops cycles", () => {
	const tree = parseXML('<svg><defs><symbol id="s"><circle cx="3" cy="4" r="2"/><use href="#s"/></symbol></defs><use href="#s" x="10" fill="blue"/><use href="#s" y="9" fill="red"/></svg>');
	const { marks, elements } = walkSvgTree(tree);
	assert.equal(elements.length, 0);
	assert.deepEqual(marks.map((mark) => [mark.matrix.slice(4), mark.marks[0].fill]), [[[10, 0], "blue"], [[0, 9], "red"]]);
});

test("importing SVG text persists its tree in the same Transaction, and a wired value takes priority", () => {
	const mime = '<svg width="100" height="25"><rect width="10" height="5"/></svg>';
	const node = { component: "core/svg", data: { svg: "", tree: null } };
	const source = { nodes: { icon: node }, edges: {} };
	const ops = fieldOperations(source, { icon: { svg: mime } }, () => svg.schema);
	const { document, inverse } = applyOperations(source, ops);
	const saved = document.nodes.icon.data;
	assert.ok(saved.tree.children[0].children[0]);
	assert.equal(saved.treeSource, mime);
	assert.equal(svg.schema.svg.displayValue(saved), mime);
	assert.deepEqual(applyOperations(document, inverse).document, source);
	const fields = { ...defaults(svg), ...saved, svg: '<svg viewBox="0 0 20 10"><circle r="2"/></svg>' };
	const result = svg.transform(fields, saved, { wired: ["svg"] });
	assert.equal(result.height, 50);
	assert.equal(result.marks[0].marks[0].type, "circle");
});

test("the path adapter inserts, drags controls, toggles smooth, draws, closes, and opens", () => {
	const editor = pathPointAdapter;
	const initial = "M0 0 L20 0 L40 20";
	const anchors = editor.list(initial);
	const smooth = editor.smooth(initial, anchors[1]);
	const control = editor.list(smooth).find(({ kind }) => kind === "control");
	assert.ok(control);
	const moved = editor.move(smooth, [control], 3, 2, true);
	assert.notEqual(moved, smooth);
	assert.equal(editor.list(smooth).find(({ key }) => key === control.key), control);
	const hit = editor.nearest(initial, { x: 10, y: 0 });
	const split = editor.insert(initial, hit);
	assert.equal(editor.list(split).filter(({ kind }) => kind === "anchor").length, 4);
	const removed = editor.remove(split, [editor.list(split)[1]]);
	assert.equal(removed, "M0 0L20 0L40 20");
	const end = editor.list(initial).find(({ last, kind }) => kind === "anchor" && last);
	const drawn = editor.append(initial, { x: 50, y: 30 }, { from: end, control: { x: 55, y: 33 } });
	assert.match(drawn, /C40 20 45 27 50 30$/);
	const closed = editor.close(drawn, editor.list(drawn)[0]);
	assert.match(closed, /Z$/);
	assert.doesNotMatch(editor.open(closed, editor.list(closed)[0]), /Z/);
});

test("the polygon adapter shares insert, move, remove, and open or close actions", () => {
	const editor = polygonPointAdapter;
	const initial = { points: "0,0 10,0 10,10", closed: true };
	const opened = editor.open(initial, editor.list(initial)[0]);
	assert.deepEqual(opened, { points: "10,0 10,10 0,0", closed: false });
	const hit = editor.nearest(opened, { x: 10, y: 6 });
	const inserted = editor.insert(opened, hit);
	const moved = editor.move(inserted, [editor.list(inserted)[1]], 3, 0);
	assert.equal(moved.points, "10,0 13,6 10,10 0,0");
	assert.equal(editor.remove(moved, [editor.list(moved)[1]]).points, opened.points);
	assert.equal(editor.append(opened, { x: 15, y: 0 }, { from: editor.list(opened)[0] }).points, "15,0 10,0 10,10 0,0");
	assert.equal(polygon.transform({ ...defaults(polygon), ...editor.close(opened) }).marks[0].type, "polygon");
	assert.equal(polygon.transform({ ...defaults(polygon), ...opened }).marks[0].type, "line");
});

test("vector components preserve their output geometry through grouped and overlapping marks", () => {
	const card = { type: "rect", x: 0, y: 0, width: 10, height: 10 };
	const shifted = { type: "group", x: 5, marks: [card] };
	const shapes = [card, shifted];
	const united = union.transform({ ...defaults(union), marks: shapes }).marks[0];
	assert.match(united.d, /15 10/);
	const overlap = intersections.transform({ ...defaults(intersections), marks: shapes }).marks[0];
	assert.equal(overlap.type, "polygon");
	assert.deepEqual([...new Set(overlap.points.map(({ x }) => x))], [5, 10]);
	assert.equal(trim.trimmed([{ type: "line", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }], { start: 0.25, end: 0.75 }), "M25 0L75 0");
	assert.match(squiggle.transform(defaults(squiggle)).d, /^M/);
	const arcMarks = arc.transform({ ...defaults(arc), close: "pie" }).marks;
	assert.match(arcMarks[0].d, /L0 0 Z$/);
	assert.equal(markLines(arcMarks)[0].closed, true);
	assert.equal(line.transform(defaults(line)).marks[0].points.length, 2);
	assert.equal(clip.transform({ marks: [card], mask: [shifted] }).marks[0].clip[0].points[0].x, 5);
});
