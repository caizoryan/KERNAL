// Shared pieces for Handles (ADR 0008). The field maths is pure: given the fields as they were
// when a drag began, the drag so far in points and the wired fields, each returns the fields to
// edit. A wired field is never returned. The DOM helpers mount the boxes and dots a Handle draws.

const free = (wired, ...fields) => fields.every((field) => !wired.includes(field));

// Moving: each free field follows the drag along its axis (`x…` by dx, `y…` by dy).
export function movedFields(origin, dx, dy, wired, keys) {
	return Object.fromEntries(keys.filter((key) => !wired.includes(key)).map((key) => [key, origin[key] + (key.startsWith("x") ? dx : dy)]));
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
		last = fields(origin, at.x - start.x, at.y - start.y);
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
export function mountBox(base, { bounds, move, resize }) {
	const ctx = trackDrags(base);
	const box = document.createElement("div");
	box.className = move ? "handle-box handle-box-movable" : "handle-box";
	if (move) box.addEventListener("pointerdown", (event) => drag(event, ctx, move));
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
