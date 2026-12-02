// The maths and edits behind Board gestures: pointer to Board coordinates, wheel zoom, marquee hits, Container drop targets,
// node moves and wire edits. Pure (no DOM); app/board.js feeds it pointer samples and sends the Transactions it returns.

import { containerIndex, dropIntoContainer, pullOutOfContainer, withEdgeOrder, replaceInputEdges, idAllocator, applyOperations, insert, set } from "../../engine/index.js";

// A client point as Board coordinates, given the surface's top-left (`origin`) and the View state's pan and zoom.
export const toBoard = (view, origin, point) => ({ x: (point.x - origin.x - view.pan.x) / view.zoom, y: (point.y - origin.y - view.pan.y) / view.zoom });

// The zoom after a wheel turn of `deltaY` px: smooth, and the same step back as forward.
export const wheelZoom = (zoom, deltaY) => zoom * Math.exp(-deltaY * 0.01);

// The rectangle between two points, whichever way it was dragged.
export const rectBetween = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
export const contains = (rect, point) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

// The ids of the boxes a marquee touches (a box need only overlap it, as in v1).
export const marqueeHits = (rect, layout) => Object.keys(layout).filter((id) => overlaps(rect, layout[id]));

// The box of a Container and everything in it: its own card and each descendant's, with padding.
export function containerBox(id, layout, index, pad = 16) {
	const boxes = [layout[id], ...index.descendantsOf(id).map((member) => layout[member])].filter(Boolean);
	const x = Math.min(...boxes.map((b) => b.x)) - pad;
	const y = Math.min(...boxes.map((b) => b.y)) - pad;
	return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) + pad - x, height: Math.max(...boxes.map((b) => b.y + b.height)) + pad - y };
}

// The Container a release at `point` would drop into: the smallest Container box under it that is not itself being
// dragged or inside what is dragged. Boxes are measured without the dragged nodes so a member can be pulled out of its own.
export function dropTarget(point, layout, index, dragged) {
	const away = new Set(dragged);
	for (const id of dragged) index.descendantsOf(id).forEach((member) => away.add(member));
	const kept = Object.fromEntries(Object.entries(layout).filter(([id]) => !away.has(id)));
	const inside = { descendantsOf: (of) => index.descendantsOf(of).filter((member) => !away.has(member)) };
	let target = null;
	let area = Infinity;
	for (const id of Object.keys(kept)) {
		if (!index.isContainer(id)) continue;
		const box = containerBox(id, kept, inside);
		if (contains(box, point) && box.width * box.height <= area) [target, area] = [id, box.width * box.height];
	}
	return target;
}

// What a release over `target` does to the dragged `ids`' memberships: { join } the nodes that go into `target`, { exit } the
// ones taken out of their Containers. A loose node joins a Container it is dropped on; a member only with `leave` (a held
// modifier), then joining another or, over none, leaving its own. A node held by another dragged node keeps its place.
// The Board's highlight and the Transaction both come from this.
export function membershipPlan(index, ids, target, leave) {
	const roots = ids.filter((id) => !ids.some((other) => other !== id && index.descendantsOf(other).includes(id)));
	if (target !== null) return { join: roots.filter((id) => index.containerOf(id) !== target && (index.containerOf(id) === null || leave)), exit: [] };
	return { join: [], exit: leave ? roots.filter((id) => index.containerOf(id) !== null) : [] };
}

// The nodes a drag of `ids` moves: them and everything in them.
export const movingWith = (ids, index) => [...new Set(ids.flatMap((id) => [id, ...index.descendantsOf(id)]))];

// Moves nodes by (dx, dy): their `x` and `y` set from where they were.
export const moveOperations = (document, ids, dx, dy) =>
	ids.filter((id) => document.nodes[id]).flatMap((id) => {
		const node = document.nodes[id];
		return ["x", "y"].map((axis) => {
			const path = ["nodes", id, axis];
			const value = (node[axis] ?? 0) + (axis === "x" ? dx : dy);
			return axis in node ? set(path, value) : insert(path, value);
		});
	});

// One Transaction for a finished node drag: the move, then the Container change membershipPlan asks for, worked out against
// the moved Document. A drop that would make a membership loop is a plain move; any other failure is a bug and throws.
export function dragTransaction(document, components, ids, { dx, dy }, target, leave) {
	const index = containerIndex(document, components);
	const moved = moveOperations(document, movingWith(ids, index), dx, dy);
	const { join, exit } = membershipPlan(index, ids, target, leave);
	const after = applyOperations(document, moved).document;
	try {
		if (join.length) return { name: "move into container", operations: [...moved, ...dropIntoContainer(after, components, join, target).operations] };
		if (exit.length) return { name: "move out of container", operations: [...moved, ...pullOutOfContainer(after, components, exit).operations] };
	} catch (error) {
		if (!/loop/.test(error.message)) throw error;
	}
	return { name: "move nodes", operations: moved };
}

// Connects an output to an input as a Wire: an input that collects adds one more, any other has its edges replaced.
export function connectTransaction(document, components, from, to, alloc = idAllocator(document.edges)) {
	if (from.node === to.node) throw new Error("a node can't be wired to itself");
	const collects = components[document.nodes[to.node]?.component]?.schema?.[to.name]?.collect;
	const target = { node: to.node, input: to.name };
	const source = { node: from.node, output: from.name };
	const same = (edge) => edge.to.node === target.node && edge.to.input === target.input && edge.from?.node === source.node && edge.from.output === source.output;
	if (Object.values(document.edges).some(same)) return { name: "connect", operations: [] };
	if (!collects) return replaceInputEdges(document, target, source, { id: alloc("edge-") });
	return { name: "connect", operations: withEdgeOrder(document, [insert(["edges", alloc("edge-")], { from: source, to: target })]) };
}
