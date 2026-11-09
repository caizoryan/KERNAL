// Shared pieces for Handles (ADR 0008). The field maths is pure: given the fields as they were
// when a drag began, the drag so far in points and the wired fields, each returns the fields to
// edit. A wired field is never returned. The DOM helpers mount the boxes and dots a Handle draws.

import { markAspect } from "./image-size.js";

const free = (wired, ...fields) => fields.every((field) => !wired.includes(field));

// Moving: each free field follows the drag along its axis (`x…` by dx, `y…` by dy).
export function movedFields(origin, dx, dy, wired, keys) {
	return Object.fromEntries(keys.filter((key) => !wired.includes(key)).map((key) => [key, origin[key] + (key.startsWith("x") ? dx : dy)]));
}

// A movable Handle's `move` (ADR 0012) for a node positioned by `x`/`y`: pure, so a group move can
// call it without mounting; a Handle's own body drag calls the same function.
export const moveXY = (origin, dx, dy, wired) => movedFields(origin, dx, dy, wired, ["x", "y"]);

// ⇧ keeps a move horizontal or vertical: the smaller of |dx| and |dy| is zeroed.
export const lockAxis = (dx, dy) => (Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy]);

// A group move (spec: group-move): `participants` are { node, handle, origin, wired }, each node's
// resolved inputs at drag start and its wired fields. Every Handle with a `move` is asked for its
// fields at the same offset (⇧ axis-locked first); Handles without one, and moves that come back
// empty, drop out. Returns { [node]: fields }, `{}` when nothing can move.
export function groupMoveFields(participants, dx, dy, { axisLock = false } = {}) {
	if (axisLock) [dx, dy] = lockAxis(dx, dy);
	const out = {};
	for (const { node, handle, origin, wired } of participants) {
		const fields = handle?.move?.(origin, dx, dy, wired ?? []);
		if (fields && Object.keys(fields).length) out[node] = fields;
	}
	return out;
}

// A nudge (spec: group-move): the movable Handles of the selected nodes wired into ANY Frame, as
// group-move participants. Frames' outputs carry `handles` ([{ node, handle }]); a node wired into
// several Frames counts once, and one without a `move` (or not selected) is skipped. Origins are the
// node's resolved inputs and `wired` its wired fields, both as they stand now.
export function nudgeParticipants(results, selection) {
	const chosen = new Set(selection);
	const seen = new Set();
	const out = [];
	for (const result of Object.values(results ?? {})) {
		for (const { node, handle } of result?.outputs?.handles ?? []) {
			if (!chosen.has(node) || seen.has(node) || !handle?.move) continue;
			seen.add(node);
			out.push({ node, handle, origin: results[node]?.inputs ?? {}, wired: results[node]?.wired ?? [] });
		}
	}
	return out;
}

// An arrow key's nudge in points: 1, or 10 with ⇧. Null for any other key.
export function nudgeStep(key, shift = false) {
	const n = shift ? 10 : 1;
	return { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[key] ?? null;
}

// The operations that write `fieldsByNode` ({ [node]: fields }) into a Document: a field the node's
// data already holds is `set`, another is `insert`. `types` remembers the choice per node and field,
// so a gesture decides once, at its first call, and later calls agree.
export function operationsFor(document, fieldsByNode, types = {}) {
	return Object.entries(fieldsByNode).flatMap(([node, fields]) =>
		Object.entries(fields).map(([field, value]) => {
			types[`${node}\n${field}`] ??= field in (document.nodes[node]?.data ?? {}) ? "set" : "insert";
			return { type: types[`${node}\n${field}`], path: ["nodes", node, "data", field], value };
		}),
	);
}

// A grip names the box side(s) it holds: n, s, e, w or a corner.
const sides = (grip) => ({ h: grip.includes("e") ? 1 : grip.includes("w") ? -1 : 0, v: grip.includes("s") ? 1 : grip.includes("n") ? -1 : 0 });

// A circle's box resizes about the centre: the radius grows by the drag outward, averaged over the sides held.
export function resizedCircle({ radius }, grip, dx, dy, wired) {
	if (!free(wired, "radius")) return {};
	const { h, v } = sides(grip);
	const held = Math.abs(h) + Math.abs(v);
	return { radius: Math.max(0, radius + (h * dx + v * dy) / held) };
}

// An image's box keeps its aspect ratio (`aspect` is height ÷ width), so only `width` is edited: a
// side grip changes it by the drag across that side, a top or bottom grip by the drag scaled by the
// aspect. Holding the west or north side moves `x` or `y` to keep the opposite edge still.
export function resizedImage({ x, y, width }, aspect, grip, dx, dy, wired) {
	const { h, v } = sides(grip);
	if (!free(wired, "width") || (!h && !v)) return {};
	const next = Math.max(0, h ? width + h * dx : width + (v * dy) / aspect);
	const out = { width: next };
	if (h === -1) {
		if (!free(wired, "x")) return {};
		out.x = x + width - next;
	} else if (!h && v === -1) {
		if (!free(wired, "y")) return {};
		out.y = y + (width - next) * aspect;
	}
	return out;
}

// A rect's box: the held side moves, the opposite one stays, and a size never goes below zero.
export function resizedRect(origin, grip, dx, dy, wired) {
	const { h, v } = sides(grip);
	const out = {};
	const axis = (side, d, pos, size) => {
		if (side === 1 && free(wired, size)) out[size] = Math.max(0, origin[size] + d);
		if (side === -1 && free(wired, pos, size)) {
			const next = Math.max(0, origin[size] - d);
			out[pos] = origin[pos] + origin[size] - next;
			out[size] = next;
		}
	};
	axis(h, dx, "x", "width");
	axis(v, dy, "y", "height");
	return out;
}

// The box a mark covers, { left, top, right, bottom } in its own coordinates, or null when it covers
// nothing. A circle is its centre ± radius; rects, text and images are x, y, width, height (an
// image's height follows its aspect ratio once loaded, or its bitmap source's at once, and is square until then); a line, quad or polygon is its points; a group is its
// children's boxes carried through its own `matrix` (when it has one) and then its move, rotate and scale (`scaleX`/`scaleY` stretch each axis on top of `scale`).
export function markBounds(mark) {
	if (!mark) return null;
	if (mark.type === "circle") return { left: mark.x - mark.radius, top: mark.y - mark.radius, right: mark.x + mark.radius, bottom: mark.y + mark.radius };
	if (mark.type === "line" || mark.type === "quad" || mark.type === "polygon") return pointsBounds(mark.points ?? []);
	if (mark.type === "path") return pointsBounds(pathPoints(mark.d ?? "").map(({ x, y }) => ({ x: x + (mark.x ?? 0), y: y + (mark.y ?? 0) })));
	if (mark.type === "group") {
		const inner = unionBounds((mark.marks ?? []).map(markBounds));
		if (!inner) return null;
		const { x = 0, y = 0, rotation = 0, scale = 1, scaleX = 1, scaleY = 1, originX = 0, originY = 0 } = mark;
		const [sin, cos] = [Math.sin((rotation * Math.PI) / 180), Math.cos((rotation * Math.PI) / 180)];
		const corners = [[inner.left, inner.top], [inner.right, inner.top], [inner.right, inner.bottom], [inner.left, inner.bottom]].map(([px, py]) => {
			const m = mark.matrix;
			return m ? [m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]] : [px, py];
		});
		const stretched = corners.map(([px, py]) => [(px - originX) * scale * scaleX, (py - originY) * scale * scaleY]);
		return pointsBounds(stretched.map(([px, py]) => ({ x: x + originX + (px * cos - py * sin), y: y + originY + (px * sin + py * cos) })));
	}
	if (typeof mark.x !== "number" || typeof mark.y !== "number" || typeof mark.width !== "number") return null;
	const height = mark.height ?? (mark.type === "image" ? mark.width * (markAspect(mark) ?? 1) : mark.width);
	return { left: mark.x, top: mark.y, right: mark.x + mark.width, bottom: mark.y + height };
}

export function unionBounds(boxes) {
	const present = boxes.filter(Boolean);
	if (!present.length) return null;
	return {
		left: Math.min(...present.map((box) => box.left)),
		top: Math.min(...present.map((box) => box.top)),
		right: Math.max(...present.map((box) => box.right)),
		bottom: Math.max(...present.map((box) => box.bottom)),
	};
}

// The points an SVG path's commands pass through or pull towards: endpoints and control points.
// An arc counts only its endpoints, so a bulging arc's box may fall short of the curve.
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
export function pathPoints(d) {
	const points = [];
	let at = { x: 0, y: 0 };
	let start = at;
	for (const [, letter, args] of String(d).matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
		const command = letter.toUpperCase();
		const relative = letter !== command;
		const numbers = (args.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
		if (command === "Z") {
			at = start;
			continue;
		}
		for (let i = 0; i + ARGS[command] <= numbers.length; i += ARGS[command]) {
			const n = numbers.slice(i, i + ARGS[command]);
			const pairs =
				command === "H" ? [[n[0], relative ? 0 : at.y]] : command === "V" ? [[relative ? 0 : at.x, n[0]]] : command === "A" ? [[n[5], n[6]]] : Array.from({ length: n.length / 2 }, (_, k) => [n[2 * k], n[2 * k + 1]]);
			const placed = pairs.map(([x, y]) => (relative ? { x: at.x + x, y: at.y + y } : { x, y }));
			points.push(...placed);
			at = placed.at(-1);
			if (command === "M" && i === 0) start = at;
		}
	}
	return points;
}

const pointsBounds = (points) =>
	points.length ? { left: Math.min(...points.map((p) => p.x)), top: Math.min(...points.map((p) => p.y)), right: Math.max(...points.map((p) => p.x)), bottom: Math.max(...points.map((p) => p.y)) } : null;

// A group's box scales it about its own origin (x, y): the held side(s) move with the drag and
// `scale` becomes the ratio of the new reach to the old, averaged over the sides held.
export function scaledGroup({ scale, x, y, box }, grip, dx, dy, wired) {
	if (!free(wired, "scale") || !box) return {};
	const { h, v } = sides(grip);
	const ratios = [];
	if (h) ratios.push(reach(h === 1 ? box.right - x : x - box.left, h * dx));
	if (v) ratios.push(reach(v === 1 ? box.bottom - y : y - box.top, v * dy));
	const ratio = ratios.reduce((sum, r) => sum + r, 0) / ratios.length;
	return { scale: Math.max(0.01, scale * ratio) };
}

// A group turns about `centre` (its box's middle when the drag began): `rotation` grows by the angle
// the drag sweeps around it from `start`, kept within ±180°, and `x`/`y` shift so the centre stays
// put. With `x` or `y` wired it turns about its own pivot (x + originX, y + originY) instead.
export function rotatedGroup({ rotation, x, y, originX, originY }, centre, start, dx, dy, wired) {
	if (!free(wired, "rotation")) return {};
	const pivot = { x: x + originX, y: y + originY };
	const about = free(wired, "x", "y") ? centre : pivot;
	const swept = Math.atan2(start.y + dy - about.y, start.x + dx - about.x) - Math.atan2(start.y - about.y, start.x - about.x);
	const turn = ((((swept * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
	if (about === pivot) return { rotation: rotation + turn };
	// Turning about the pivot carries the centre to `moved`; shifting by the difference brings it back.
	const [sin, cos] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)];
	const [cx, cy] = [centre.x - pivot.x, centre.y - pivot.y];
	const moved = { x: pivot.x + cx * cos - cy * sin, y: pivot.y + cx * sin + cy * cos };
	return { rotation: rotation + turn, x: x + centre.x - moved.x, y: y + centre.y - moved.y };
}

const reach = (old, d) => (old > 0 ? Math.max(0, old + d) / old : 1);

// Runs a drag from a pointerdown: `fields(origin, dx, dy)` says what to edit. Live while the
// pointer moves, one edit on release.
// A drag in progress registers its stop in `ctx.dragging`, so unmounting mid-drag removes the
// global listeners without an edit.
export function drag(event, { current, point, edit, dragging }, fields) {
	if (event.button !== 0) return;
	event.preventDefault();
	event.stopPropagation();
	const origin = current();
	const start = point(event.clientX, event.clientY);
	let last = null;
	const move = (e) => {
		const at = point(e.clientX, e.clientY);
		last = fields(origin, at.x - start.x, at.y - start.y, e);
		if (Object.keys(last).length) edit(last, true);
	};
	const stop = () => {
		removeEventListener("pointermove", move);
		removeEventListener("pointerup", up);
		dragging?.delete(stop);
	};
	const up = () => {
		stop();
		if (last && Object.keys(last).length) edit(last);
	};
	addEventListener("pointermove", move);
	addEventListener("pointerup", up);
	dragging?.add(stop);
}

// Drags a mounted element starts are stopped when the Handle unmounts.
function trackDrags(ctx) {
	const dragging = new Set();
	ctx.cleanup(() => [...dragging].forEach((stop) => stop()));
	return { ...ctx, dragging };
}

const GRIPS = {
	nw: [0, 0, "nwse-resize"], n: [0.5, 0, "ns-resize"], ne: [1, 0, "nesw-resize"], e: [1, 0.5, "ew-resize"],
	se: [1, 1, "nwse-resize"], s: [0.5, 1, "ns-resize"], sw: [0, 1, "nesw-resize"], w: [0, 0.5, "ew-resize"],
};

// A bounding box over `bounds()` (left, top, width, height in points). Dragging its body runs
// `move` (or nothing); dragging a grip runs `resize(grip)`. Both are `(origin, dx, dy) => fields`.
// With `ctx.moveSelection` (a Frame with an editor) the body drag becomes a group move of the whole
// selection; `active()` (default always) lets a Handle switch the body drag off. Without it the
// drag runs `move` for this node alone. Either way ⇧ locks the move to an axis.
export function mountBox(base, { bounds, move, resize, active = () => true }) {
	const ctx = trackDrags(base);
	const box = document.createElement("div");
	box.className = move ? "handle-box handle-box-movable" : "handle-box";
	const locked = (origin, dx, dy, e) => move(origin, ...(e?.shiftKey ? lockAxis(dx, dy) : [dx, dy]));
	if (move)
		box.addEventListener("pointerdown", (event) => {
			if (!active()) return;
			if (ctx.moveSelection) ctx.moveSelection(event, ctx.dragging);
			else drag(event, ctx, locked);
		});
	for (const [grip, [fx, fy, cursor]] of Object.entries(GRIPS)) {
		const el = document.createElement("div");
		el.className = `handle-grip handle-grip-${grip}`;
		el.style.cssText = `left:${fx * 100}%;top:${fy * 100}%;cursor:${cursor}`;
		el.addEventListener("pointerdown", (event) => drag(event, ctx, resize(grip)));
		box.append(el);
	}
	ctx.track(() => {
		const { left, top, width, height } = bounds();
		Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
	});
	return box;
}

// The Handle of anything that is a box at x, y, width × height in the Frame's points (a rect, a
// text frame, a dimension): the box moves `x`/`y` and, from its edges and corners, resizes
// `width`/`height`. Wired fields are left alone. `move` is the pure verb of ADR 0012.
export const boxHandle = (inputs) => ({
	hit: ({ x, y }) => x >= inputs.x && x <= inputs.x + inputs.width && y >= inputs.y && y <= inputs.y + inputs.height,
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, width, height } = current();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: (grip) => (origin, dx, dy) => resizedRect(origin, grip, dx, dy, wired()),
			},
		);
	},
});

// Dots at points, each dragging its own fields. `dots()` lists { key, x, y, fields } where
// `fields(origin, dx, dy)` says what dragging it edits.
export function mountDots(base, { dots }) {
	const ctx = trackDrags(base);
	const layer = document.createElement("div");
	layer.className = "handle-dots";
	const els = new Map();
	ctx.track(() => {
		for (const { key, x, y, fields } of dots()) {
			let el = els.get(key);
			if (!el) {
				el = document.createElement("div");
				el.className = `handle-dot handle-dot-${key}`;
				el.addEventListener("pointerdown", (event) => drag(event, ctx, (...args) => els.get(key).fields(...args)));
				els.set(key, el);
				layer.append(el);
			}
			el.fields = fields;
			Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
		}
	});
	return layer;
}
