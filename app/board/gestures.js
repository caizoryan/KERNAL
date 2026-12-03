// The maths and edits behind Board gestures: pointer to Board coordinates, wheel zoom, marquee hits, Container drop targets,
// node moves and wire edits. Pure (no DOM); app/board.js feeds it pointer samples and sends the Transactions it returns.

import { containerIndex, dropIntoContainer, pullOutOfContainer, withEdgeOrder, replaceInputEdges, idAllocator, applyOperations, insert, set } from "../../engine/index.js";

import { componentInput } from "../../engine/handles.js";

// A client point as Board coordinates, given the surface's top-left (`origin`) and the View state's pan and zoom.
export const toBoard = (view, origin, point) => ({ x: (point.x - origin.x - view.pan.x) / view.zoom, y: (point.y - origin.y - view.pan.y) / view.zoom });

// The zoom factor after a wheel turn of `deltaY` px: smooth, and the same step back as forward. A mouse wheel notch reports ±100
// and a pinch a few, so the delta is capped to keep a notch to a small step (v1's).
export const wheelZoomFactor = (deltaY) => Math.exp(-Math.max(-10, Math.min(10, deltaY)) * 0.01);
export const wheelZoom = (zoom, deltaY) => zoom * wheelZoomFactor(deltaY);

// Coalesces high-frequency wheel / trackpad pinch bursts to at most one reactive camera flush per animation frame.
export function createWheelBatcher({ onFlush, schedule = (fn) => globalThis.requestAnimationFrame(fn), cancel = (id) => globalThis.cancelAnimationFrame(id) }) {
	let frame = 0;
	let dx = 0;
	let dy = 0;
	let factor = 1;
	let clientX = 0;
	let clientY = 0;
	const reset = () => {
		frame = 0;
		dx = 0;
		dy = 0;
		factor = 1;
	};
	return {
		push({ deltaX = 0, deltaY = 0, zoom = false, clientX: x = 0, clientY: y = 0 }) {
			if (zoom) {
				factor *= wheelZoomFactor(deltaY);
				clientX = x;
				clientY = y;
			} else {
				dx -= deltaX;
				dy -= deltaY;
			}
			if (frame) return;
			frame = schedule(() => {
				const pending = { dx, dy, factor, clientX, clientY };
				reset();
				onFlush(pending);
			});
		},
		stop() {
			if (frame) cancel(frame);
			reset();
		},
	};
}

// The rectangle between two points, whichever way it was dragged.
export const rectBetween = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
export const contains = (rect, point) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

// The ids of the boxes a marquee touches (a box need only overlap it, as in v1).
export const marqueeHits = (rect, layout) => Object.keys(layout).filter((id) => overlaps(rect, layout[id]));

// The strip along a Container box's top that names it (v1's CONTAINER_HEADER): the box reaches this far above its cards.
export const CONTAINER_HEADER = 64;

// The box of a Container and everything in it: its own card and each descendant's, with padding, and room for the header on top.
export function containerBox(id, layout, index, pad = 16) {
	const boxes = [layout[id], ...index.descendantsOf(id).map((member) => layout[member])].filter(Boolean);
	const x = Math.min(...boxes.map((b) => b.x)) - pad;
	const y = Math.min(...boxes.map((b) => b.y)) - pad - CONTAINER_HEADER;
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
	const collects = componentInput(components[document.nodes[to.node]?.component], to.name)?.collect;
	const target = { node: to.node, input: to.name };
	const source = { node: from.node, output: from.name };
	const same = (edge) => edge.to.node === target.node && edge.to.input === target.input && edge.from?.node === source.node && edge.from.output === source.output;
	if (Object.values(document.edges).some(same)) return { name: "connect", operations: [] };
	if (!collects) return replaceInputEdges(document, target, source, { id: alloc("edge-") });
	return { name: "connect", operations: withEdgeOrder(document, [insert(["edges", alloc("edge-")], { from: source, to: target })]) };
}

// The output of `spec` (a component module or manifest) of `kind`: the one named like the kind, else the first.
const portOfKind = (ports = {}, kind) => (ports[kind]?.kind === kind ? kind : Object.keys(ports).find((name) => ports[name]?.kind === kind) ?? null);

// Where a node added into a Frame goes (v1's frameSourcePlacement): under the lowest of the Frame's sources, else to its left.
// `sources` are the boxes ({ x, y, height }) of the nodes already wired into it.
export function frameSourcePlacement(frame, sources, { width = 180, lead = 120, gap = 30 } = {}) {
	if (!sources.length) return { x: frame.x - width - lead, y: frame.y };
	const lowest = sources.reduce((low, source) => (source.y + source.height > low.y + low.height ? source : low));
	return { x: lowest.x, y: lowest.y + lowest.height + gap };
}

// Adds node `id` of component `name` and wires its marks into `frame`'s marks, so the Frame draws it (and its Handle travels
// along, ADR 0028). `specs` maps component names to modules or manifests, the new one included. Null when either side has no
// marks port. `operations` are the ones that add the node; the wire is worked out against the Document after them.
export function addIntoFrameTransaction(document, specs, frame, { id, name, operations }) {
	const out = portOfKind(specs[name]?.outputs, "marks");
	const into = portOfKind(specs[document.nodes[frame]?.component]?.inputs, "marks");
	if (!out || !into) return null;
	const after = applyOperations(document, operations).document;
	const wire = connectTransaction(after, specs, { node: id, name: out }, { node: frame, name: into });
	return { name: `add ${name.split("/").at(-1)} into ${frame}`, operations: [...operations, ...wire.operations] };
}

// The box a resize handle drag gives (v1's resizedNode): `start` is the box at the press ({ x, y, width, height }), `direction`
// one of n, ne, e, se, s, sw, w, nw, (dx, dy) the drag in Board units. A west or north edge moves the box's corner too.
export function resizedBounds(start, direction, dx, dy, least = { width: 120, height: 60 }) {
	const bounds = {};
	if (/[ew]/.test(direction)) {
		bounds.width = Math.round(Math.max(least.width, start.width + (direction.includes("w") ? -dx : dx)));
		if (direction.includes("w")) bounds.x = Math.round(start.x + start.width - bounds.width);
	}
	if (/[ns]/.test(direction)) {
		bounds.height = Math.round(Math.max(least.height, start.height + (direction.includes("n") ? -dy : dy)));
		if (direction.includes("n")) bounds.y = Math.round(start.y + start.height - bounds.height);
	}
	return bounds;
}
