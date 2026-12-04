import { test } from "node:test";
import assert from "node:assert/strict";
import { useDrag } from "../../app/ui/use-drag.js";

// A fake surface: `el` and its document are event targets; events are plain Events carrying pointer fields.
function surface() {
	const doc = new EventTarget();
	const captured = [];
	const el = { ownerDocument: doc, setPointerCapture: (id) => captured.push(id), hasPointerCapture: () => false, releasePointerCapture() {} };
	const fire = (type, fields = {}) => {
		const event = Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, ...fields });
		doc.dispatchEvent(event);
		return event;
	};
	return { el, doc, captured, fire, down: Object.assign(new Event("pointerdown"), { pointerId: 1, clientX: 10, clientY: 10 }) };
}

test("a press that stays inside the threshold is a click: no start, no move, one end with moved false", () => {
	const s = surface();
	const calls = [];
	useDrag(s.el, s.down, { threshold: 4, onStart: () => calls.push("start"), onMove: () => calls.push("move"), onEnd: (_, info) => calls.push(info) });
	s.fire("pointermove", { clientX: 12, clientY: 11 });
	s.fire("pointerup", { clientX: 12, clientY: 11 });
	assert.deepEqual(calls, [{ moved: false, canceled: false }]);
	assert.deepEqual(s.captured, []);
});

test("past the threshold it captures the pointer, reports live moves as distances from the press, and ends once on release", () => {
	const s = surface();
	const moves = [];
	const ends = [];
	useDrag(s.el, s.down, { threshold: 3, onMove: ({ dx, dy }) => moves.push([dx, dy]), onEnd: (sample, info) => ends.push([sample.dx, sample.dy, info]) });
	s.fire("pointermove", { clientX: 20, clientY: 10 });
	s.fire("pointermove", { clientX: 30, clientY: 25 });
	s.fire("pointerup", { clientX: 32, clientY: 26 });
	s.fire("pointerup", { clientX: 99, clientY: 99 });
	assert.deepEqual(moves, [[10, 0], [20, 15]]);
	assert.deepEqual(ends, [[22, 16, { moved: true, canceled: false }]]);
	assert.deepEqual(s.captured, [1]);
});

test("Escape cancels a started drag and goes no further", () => {
	const s = surface();
	const ends = [];
	useDrag(s.el, s.down, { onEnd: (_, info) => ends.push(info) });
	s.fire("pointermove", { clientX: 40, clientY: 40 });
	const escape = s.fire("keydown", { key: "Escape" });
	s.fire("pointerup", {});
	assert.deepEqual(ends, [{ moved: true, canceled: true }]);
	assert.equal(escape.defaultPrevented, true);
});

test("onStart returning false gives the drag up without an end; another pointer is ignored", () => {
	const s = surface();
	const calls = [];
	useDrag(s.el, s.down, { onStart: () => false, onMove: () => calls.push("move"), onEnd: () => calls.push("end") });
	s.fire("pointermove", { pointerId: 2, clientX: 50, clientY: 50 });
	s.fire("pointermove", { clientX: 50, clientY: 50 });
	s.fire("pointerup", {});
	assert.deepEqual(calls, []);
});

test("an exception in onMove unlocks useDrag so subsequent drags still work", () => {
	const listeners = new Map();
	const doc = {
		addEventListener: (type, fn, opts) => listeners.set(type, [...(listeners.get(type) ?? []), { fn, capture: Boolean(opts?.capture ?? opts) }]),
		removeEventListener: (type, fn, opts) => listeners.set(type, (listeners.get(type) ?? []).filter((l) => l.fn !== fn || l.capture !== Boolean(opts?.capture ?? opts))),
		dispatchEvent: (event) => {
			for (const { fn } of [...(listeners.get(event.type) ?? [])]) fn(event);
		},
	};
	const el = { ownerDocument: doc, setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} };
	const fire = (type, fields = {}) => doc.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, ...fields }));
	useDrag(el, Object.assign(new Event("pointerdown"), { pointerId: 1, clientX: 10, clientY: 10 }), {
		threshold: 2,
		onMove() {
			throw new Error("boom");
		},
	});
	assert.throws(() => fire("pointermove", { clientX: 30, clientY: 10 }), /boom/);
	const second = surface();
	const ended = [];
	useDrag(second.el, second.down, { threshold: 2, onEnd: (_, info) => ended.push(info) });
	second.fire("pointermove", { clientX: 25, clientY: 10 });
	second.fire("pointerup", { clientX: 25, clientY: 10 });
	assert.deepEqual(ended, [{ moved: true, canceled: false }]);
});

test("lostpointercapture does not cancel a drag, and released mouse buttons on move commit normally", () => {
	const doc = new EventTarget();
	const el = Object.assign(new EventTarget(), { ownerDocument: doc, setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} });
	const ends = [];
	useDrag(el, Object.assign(new Event("pointerdown"), { pointerId: 1, clientX: 10, clientY: 10 }), {
		threshold: 2,
		onEnd: (_, info) => ends.push(info),
	});
	doc.dispatchEvent(Object.assign(new Event("pointermove"), { pointerId: 1, clientX: 30, clientY: 10 }));
	el.dispatchEvent(Object.assign(new Event("lostpointercapture"), { pointerId: 1 }));
	assert.deepEqual(ends, []);
	doc.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1, clientX: 30, clientY: 10 }));
	assert.deepEqual(ends, [{ moved: true, canceled: false }]);

	const s = surface();
	const mouseEnds = [];
	useDrag(s.el, s.down, { threshold: 2, onEnd: (_, info) => mouseEnds.push(info) });
	s.fire("pointermove", { pointerId: 1, pointerType: "mouse", buttons: 1, clientX: 30, clientY: 10 });
	s.fire("pointermove", { pointerId: 1, pointerType: "mouse", buttons: 0, clientX: 35, clientY: 10 });
	assert.deepEqual(mouseEnds, [{ moved: true, canceled: false }]);
});
