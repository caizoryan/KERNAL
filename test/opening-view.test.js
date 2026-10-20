import test from "node:test";
import assert from "node:assert/strict";
import { inView, lastAdded, openingPan } from "../core/opening-view.js";

const viewport = { width: 1000, height: 800 };
const at = (x, y, extra = {}) => ({ component: "number", x, y, data: {}, ...extra });

test("a node is in view when any part of it is inside the viewport", () => {
	const view = { pan: { x: 0, y: 0 }, zoom: 1 };
	assert.equal(inView(at(100, 100), view, viewport), true);
	assert.equal(inView(at(-200, 100), view, viewport), true, "an unmeasured node is about 240 wide, so its right side shows");
	assert.equal(inView(at(-300, 100), view, viewport), false);
	assert.equal(inView(at(5000, 100), view, viewport), false);
	assert.equal(inView(at(5000, 100), { pan: { x: -4900, y: 0 }, zoom: 1 }, viewport), true);
	assert.equal(inView(at(2000, 100), { pan: { x: 0, y: 0 }, zoom: 0.4 }, viewport), true, "zoomed out, far nodes come into view");
	assert.equal(inView(at(-50, 0, { width: 40, height: 40 }), view, viewport), false, "a measured size is used when the node has one");
});

test("the node added last is the last in the Document's nodes", () => {
	assert.equal(lastAdded({ nodes: { a: at(0, 0), b: at(0, 0), c: at(0, 0) } }), "c");
	assert.equal(lastAdded({ nodes: {} }), undefined);
});

test("opening onto empty space centres the node added last, at the view's zoom", () => {
	const document = { nodes: { old: at(9000, 0), recent: at(9500, 400, { width: 200, height: 100 }) } };
	assert.deepEqual(openingPan(document, { pan: { x: 0, y: 0 }, zoom: 1 }, viewport), { x: 500 - 9600, y: 400 - 450 });
	assert.deepEqual(openingPan(document, { pan: { x: 0, y: 0 }, zoom: 0.5 }, viewport), { x: 500 - 9600 * 0.5, y: 400 - 450 * 0.5 });
});

test("a view already showing a node, or an empty Document, stays put", () => {
	const document = { nodes: { here: at(100, 100), far: at(9000, 0) } };
	assert.equal(openingPan(document, { pan: { x: 0, y: 0 }, zoom: 1 }, viewport), null);
	assert.equal(openingPan({ nodes: {} }, { pan: { x: 0, y: 0 }, zoom: 1 }, viewport), null);
});
