import test from "node:test";
import assert from "node:assert/strict";
import { movedFields, resizedCircle, resizedRect } from "../core/handles.js";
import * as circle from "../components/circle/circle.js";
import * as rect from "../components/rect/rect.js";
import * as line from "../components/line/line.js";
import * as frame from "../components/frame/frame.js";
import { evaluate } from "../core/evaluate.js";

test("resizing a circle's box changes only its radius, from any edge or corner", () => {
	const origin = { x: 100, y: 100, radius: 50 };
	assert.deepEqual(resizedCircle(origin, "e", 10, 99, []), { radius: 60 });
	assert.deepEqual(resizedCircle(origin, "w", 10, 99, []), { radius: 40 });
	assert.deepEqual(resizedCircle(origin, "s", 99, 20, []), { radius: 70 });
	assert.deepEqual(resizedCircle(origin, "n", 99, 20, []), { radius: 30 });
	assert.deepEqual(resizedCircle(origin, "se", 10, 20, []), { radius: 65 });
	assert.deepEqual(resizedCircle(origin, "e", -80, 0, []), { radius: 0 }, "the radius never goes negative");
});

test("a wired radius can't be resized", () => {
	assert.deepEqual(resizedCircle({ x: 1, y: 1, radius: 5 }, "e", 10, 0, ["radius"]), {});
});

test("a rect's box moves it and resizes width and height", () => {
	const o = { x: 10, y: 20, width: 100, height: 60 };
	assert.deepEqual(movedFields(o, 5, -5, [], ["x", "y"]), { x: 15, y: 15 });
	assert.deepEqual(resizedRect(o, "e", 10, 99, []), { width: 110 });
	assert.deepEqual(resizedRect(o, "w", 10, 99, []), { x: 20, width: 90 });
	assert.deepEqual(resizedRect(o, "n", 99, 10, []), { y: 30, height: 50 });
	assert.deepEqual(resizedRect(o, "se", 10, 10, []), { width: 110, height: 70 });
	assert.deepEqual(resizedRect(o, "nw", 10, 10, []), { x: 20, y: 30, width: 90, height: 50 });
	assert.deepEqual(resizedRect(o, "e", -500, 0, []), { width: 0 }, "width stops at zero");
	assert.deepEqual(resizedRect(o, "w", 500, 0, []), { x: 110, width: 0 }, "the far edge stays put");
});

test("a rect leaves wired fields alone", () => {
	const o = { x: 10, y: 20, width: 100, height: 60 };
	assert.deepEqual(movedFields(o, 5, 5, ["x"], ["x", "y"]), { y: 25 });
	assert.deepEqual(resizedRect(o, "e", 10, 0, ["width"]), {});
	assert.deepEqual(resizedRect(o, "w", 10, 0, ["x"]), {}, "the west edge needs x and width");
	assert.deepEqual(resizedRect(o, "se", 10, 10, ["height"]), { width: 110 });
});

test("a line's endpoints drag independently, each respecting wired fields", () => {
	const o = { x1: 0, y1: 0, x2: 100, y2: 100 };
	assert.deepEqual(movedFields(o, 5, 6, [], ["x1", "y1"]), { x1: 5, y1: 6 });
	assert.deepEqual(movedFields(o, 5, 6, ["y2"], ["x2", "y2"]), { x2: 105 });
});

test("rect and line offer a Handle that hits their marks", () => {
	const document = {
		nodes: {
			r: { component: "rect", data: { x: 10, y: 10, width: 40, height: 20 } },
			l: { component: "line", data: { x1: 0, y1: 0, x2: 100, y2: 0 } },
			f: { component: "frame", data: {} },
		},
		edges: {
			a: { from: { node: "r", output: "handle" }, to: { node: "f", input: "handle" } },
			b: { from: { node: "l", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	const { f } = evaluate(document, { rect, line, frame });
	const [r, l] = f.outputs.handles.map((h) => h.handle);
	assert.equal(r.hit({ x: 30, y: 20 }), true);
	assert.equal(r.hit({ x: 60, y: 20 }), false);
	assert.equal(l.hit({ x: 50, y: 3 }), true);
	assert.equal(l.hit({ x: 50, y: 30 }), false);
});

test("a line fed points is hit by its drawn segments, not its own endpoints", () => {
	const document = {
		nodes: {
			l: { component: "line", data: { x1: 0, y1: 0, x2: 10, y2: 0 } },
			p: { component: "points", data: {} },
			f: { component: "frame", data: {} },
		},
		edges: {
			a: { from: { node: "l", output: "handle" }, to: { node: "f", input: "handle" } },
			b: { from: { node: "p", output: "points" }, to: { node: "l", input: "points" } },
		},
	};
	const points = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }];
	const { f } = evaluate(document, { line, frame, points: { id: "points", schema: {}, inputs: {}, outputs: { points: { kind: "points" } }, transform: () => ({ points }) } });
	const [{ handle }] = f.outputs.handles;
	assert.equal(handle.hit({ x: 150, y: 102 }), true);
	assert.equal(handle.hit({ x: 198, y: 150 }), true);
	assert.equal(handle.hit({ x: 5, y: 0 }), false, "the node's own endpoints are not drawn");
});

test("a text node's Handle hits its box and stays out of the Frame's marks", async () => {
	const text = await import("../components/text/text.js");
	const document = {
		nodes: {
			t: { component: "text", data: { x: 10, y: 20, width: 100, height: 40 } },
			f: { component: "frame", data: {} },
		},
		edges: {
			m: { from: { node: "t", output: "marks" }, to: { node: "f", input: "marks" } },
			h: { from: { node: "t", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	const { f } = evaluate(document, { text, frame });
	const [{ node, handle }] = f.outputs.handles;
	assert.equal(node, "t");
	assert.equal(handle.hit({ x: 50, y: 30 }), true);
	assert.equal(handle.hit({ x: 150, y: 30 }), false);
	assert.deepEqual(f.outputs.marks.map((mark) => mark.type), ["text"]);
});

test("a group's Handle hits the box of its children carried through the group's transform", async () => {
	const group = await import("../components/group.js");
	const document = {
		nodes: {
			r: { component: "rect", data: { x: 10, y: 10, width: 20, height: 20 } },
			c: { component: "circle", data: { x: 60, y: 10, radius: 10 } },
			g: { component: "group", data: { x: 100, y: 100, scale: 2 } },
			f: { component: "frame", data: {} },
		},
		edges: {
			a: { from: { node: "r", output: "marks" }, to: { node: "g", input: "marks" } },
			b: { from: { node: "c", output: "marks" }, to: { node: "g", input: "marks" } },
			m: { from: { node: "g", output: "marks" }, to: { node: "f", input: "marks" } },
			h: { from: { node: "g", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	const { f } = evaluate(document, { rect, circle, group, frame });
	// children span x 10…70, y 0…30; at scale 2 about (100, 100) that is x 120…240, y 100…160
	const [{ handle }] = f.outputs.handles;
	assert.equal(handle.hit({ x: 130, y: 110 }), true);
	assert.equal(handle.hit({ x: 100, y: 110 }), false);
	assert.equal(handle.hit({ x: 130, y: 170 }), false);
	assert.deepEqual(f.outputs.marks.map((mark) => mark.type), ["group"]);
});

test("scaling a group's box scales about its origin and respects a wired scale", async () => {
	const { scaledGroup } = await import("../core/handles.js");
	const group = { scale: 1, x: 0, y: 0, box: { left: 0, top: 0, right: 100, bottom: 50 } };
	assert.deepEqual(scaledGroup(group, "e", 100, 0, []), { scale: 2 });
	assert.deepEqual(scaledGroup(group, "w", 0, 0, []), { scale: 1 });
	assert.deepEqual(scaledGroup(group, "e", 100, 0, ["scale"]), {});
});

test("rotating a group turns it about its box centre, or its pivot when x or y is wired, and respects a wired rotation", async () => {
	const { rotatedGroup } = await import("../core/handles.js");
	const group = { rotation: 10, x: 0, y: 0, originX: 0, originY: 0 };
	const centre = { x: 50, y: 50 };
	const start = { x: 50, y: 0 };
	const turned = rotatedGroup(group, centre, start, 50, 50, []);
	assert.deepEqual([turned.rotation, turned.x, turned.y].map(Math.round), [100, 100, 0]);
	assert.equal(Math.round(rotatedGroup(group, centre, start, -50, 50, []).rotation), -80);
	assert.deepEqual(rotatedGroup({ ...group, originX: 50, originY: 50 }, centre, start, 50, 50, ["x"]), { rotation: 100 });
	assert.deepEqual(rotatedGroup(group, centre, start, 50, 50, ["rotation"]), {});
});

test("resizing an image's box edits only width, keeping the aspect ratio and the opposite edge still", async () => {
	const { resizedImage } = await import("../core/handles.js");
	const image = { x: 10, y: 20, width: 100 };
	assert.deepEqual(resizedImage(image, 0.5, "e", 30, 0, []), { width: 130 });
	assert.deepEqual(resizedImage(image, 0.5, "w", -30, 0, []), { width: 130, x: -20 });
	assert.deepEqual(resizedImage(image, 0.5, "s", 0, 10, []), { width: 120 });
	assert.deepEqual(resizedImage(image, 0.5, "n", 0, -10, []), { width: 120, y: 10 });
	assert.deepEqual(resizedImage(image, 0.5, "e", 30, 0, ["width"]), {});
	assert.deepEqual(resizedImage(image, 0.5, "w", -30, 0, ["x"]), {});
});

test("an image's Handle hits its box", async () => {
	const image = await import("../components/image.js");
	const document = {
		nodes: { i: { component: "image", data: { x: 10, y: 20, width: 100, src: "a.png" } }, f: { component: "frame", data: {} } },
		edges: { h: { from: { node: "i", output: "handle" }, to: { node: "f", input: "handle" } } },
	};
	const [{ handle }] = evaluate(document, { image, frame }).f.outputs.handles;
	assert.equal(handle.hit({ x: 50, y: 60 }), true);
	assert.equal(handle.hit({ x: 5, y: 60 }), false);
});

test("a polygon's box is its points', and a group's scaleX and scaleY stretch its children's box", async () => {
	const { markBounds } = await import("../core/handles.js");
	const polygon = { type: "polygon", points: [{ x: -5, y: 0 }, { x: 5, y: -2 }, { x: 3, y: 4 }] };
	assert.deepEqual(markBounds(polygon), { left: -5, top: -2, right: 5, bottom: 4 });
	assert.deepEqual(markBounds({ type: "group", x: 0, y: 0, scaleX: 2, scaleY: 3, marks: [polygon] }), { left: -10, top: -6, right: 10, bottom: 12 });
});

test("a dimension outputs its box as numbers, a wired value passing through, and offers the box as its Handle", async () => {
	const dimension = await import("../components/dimension.js");
	const number = await import("../components/number/number.js");
	const document = {
		nodes: {
			w: { component: "number", x: 0, y: 0, data: { value: 40 } },
			d: { component: "dimension", x: 0, y: 0, data: { x: 10, y: 20, height: 30 } },
			f: { component: "frame", x: 0, y: 0, data: {} },
		},
		edges: {
			a: { from: { node: "w", output: "value" }, to: { node: "d", input: "width" } },
			b: { from: { node: "d", output: "handle" }, to: { node: "f", input: "handle" } },
		},
	};
	const results = evaluate(document, { dimension, number, frame });
	const { handle, ...values } = results.d.outputs;
	assert.deepEqual(values, { x: 10, y: 20, width: 40, height: 30 });
	assert.deepEqual(results.d.wired, ["width"]);
	assert.equal(handle.hit({ x: 30, y: 25 }), true);
	assert.equal(handle.hit({ x: 60, y: 25 }), false);
	assert.deepEqual(results.f.outputs.marks, [], "a dimension draws nothing");
	assert.deepEqual(results.f.outputs.handles.map(({ node }) => node), ["d"]);
});
