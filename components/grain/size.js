// The grain's size dot: pure maths shared by the Handle and its tests.
import { originOf } from "../lens-blur/iris.js";

const GAP = 20;

// The dot sits to the right of the origin by a fixed gap plus the grain size.
export function sizeDot(values) {
	const { x, y } = originOf(values);
	return { x: x + GAP + Math.max(0, values.size), y };
}

// Dragging the dot sideways by dx changes the size by dx, never below 0.1. A wired size is left alone.
export function sizeDrag({ size }, dx, wired = []) {
	return wired.includes("size") ? {} : { size: Math.max(0.1, size + dx) };
}
