// The shared point editor (Point editing in GLOSSARY.md): a mounted Handle layer that edits the
// points of a path `d` or of a polygon/polyline `points` list. `path` uses it for its own `d`, `svg`
// for a path, polygon or polyline element inside its drawing. The geometry is held by the caller
// (`get`/`set`); this file only draws dots over it and turns pointer and key presses into edits.
//
//   mountPointEditor(ctx, {
//     kind: "path" | "poly",
//     closed,            // poly: whether the list is a polygon (boolean or () => boolean)
//     get,               // () => d string, or [{ x, y }]
//     set,               // (geometry, live, change?) => void; change is { closed } when a poly opens or closes
//     toFrame,           // (point) => point, geometry coordinates to the Handle layer's (or a 6-array matrix)
//     readOnly,          // () => boolean
//     onExit,            // () => void, Escape (after pen mode has ended)
//     pen,               // start in pen mode
//     exitWithPen,       // Enter / Escape in pen mode also calls onExit
//   })
//
// Keys: P pen, C close, O open, Delete/Backspace remove, arrows nudge (⇧ ×10), Escape/Enter.

import { applyMatrix, invert, IDENTITY } from "./handles.js";
import {
	appendToPath,
	closeSubpath,
	moveControl,
	movePathPoints,
	nearestOnPath,
	openSubpath,
	pathAnchors,
	pathHandles,
	absoluteSegments,
	removePathPoints,
	splitPathAt,
	toggleSmooth,
} from "./path-edit.js";
import { insertPoint, movePoints, nearestOnPolyline, removePoints } from "./polygon-edit.js";

const NS = "http://www.w3.org/2000/svg";
const HIT = 6; // screen px from a segment that a click still inserts a point
const CLOSE_HIT = 8; // screen px from the first anchor that a pen click closes the shape
const MOVED = 3; // screen px before a press is a drag
const NEAR = 1e-3;

const near = (a, b) => Math.abs(a.x - b.x) < NEAR && Math.abs(a.y - b.y) < NEAR;

// A function of a point that is affine → the 6-array matrix it applies.
export function affineOf(fn) {
	const o = fn({ x: 0, y: 0 });
	const ex = fn({ x: 1, y: 0 });
	const ey = fn({ x: 0, y: 1 });
	return [ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y];
}

// A path's editable points: anchors (`a<segment>:<index>`) and controls (`c<segment>:<index>`), each
// { key, kind, ref, x, y }. An anchor also carries its pathAnchors fields (subpath, first, last,
// closed, smooth). A control carries `links` (the anchor points it pulls on) and `smooth` (whether
// its anchor is smooth, so dragging it mirrors the other control).
export function pathList(d) {
	const anchors = pathAnchors(d);
	const out = anchors.map((a) => ({ ...a, key: `a${a.segment}:${a.index}`, kind: "anchor", ref: { segment: a.segment, index: a.index } }));
	const segments = absoluteSegments(d);
	const before = [];
	let at = { x: 0, y: 0 };
	let start = at;
	segments.forEach(({ command, args }, i) => {
		before[i] = at;
		if (command === "M") at = start = { x: args[0], y: args[1] };
		else if (command === "Z") at = start;
		else at = { x: args.at(-2), y: args.at(-1) };
	});
	const anchorAt = (p) => anchors.find((a) => near(a, p));
	for (const h of pathHandles(d)) {
		if (h.kind !== "control") continue;
		const segment = segments[h.segment];
		const end = { x: segment.args.at(-2), y: segment.args.at(-1) };
		const links = segment.command === "Q" ? [before[h.segment], end] : h.index === 0 ? [before[h.segment]] : [end];
		const owner = links.length === 1 ? anchorAt(links[0]) : null;
		out.push({ key: `c${h.segment}:${h.index}`, kind: "control", ref: { segment: h.segment, index: h.index }, x: h.x, y: h.y, links, smooth: !!owner?.smooth });
	}
	return out;
}

export const polyList = (points) => points.map((p, i) => ({ key: `a${i}`, kind: "anchor", ref: i, x: p.x, y: p.y }));

// A closed polygon's points opened after index i: the list starts at the next point and ends at i.
export const openPolyAfter = (points, i) => [...points.slice(i + 1), ...points.slice(0, i + 1)];

// The keys in `after` standing where the keys of `selected` stood in `before`.
export function remapSelection(selected, before, after) {
	const out = new Set();
	for (const key of selected) {
		const was = before.find((p) => p.key === key);
		const now = was && after.find((p) => p.kind === was.kind && near(p, was));
		if (now) out.add(now.key);
	}
	return out;
}

const typing = (target) => !!target?.closest?.("input, textarea, select, [contenteditable]");

export function mountPointEditor(ctx, opts) {
	const isPath = opts.kind === "path";
	const closedNow = () => (typeof opts.closed === "function" ? opts.closed() : !!opts.closed);
	const readOnly = () => !!opts.readOnly?.();
	const geometry = () => opts.get() ?? (isPath ? "" : []);
	const list = () => (isPath ? pathList(String(geometry())) : polyList(geometry()));
	const matrix = () => (typeof opts.toFrame === "function" ? affineOf(opts.toFrame) : opts.toFrame ?? IDENTITY);
	const toFrame = (p) => applyMatrix(matrix(), p);
	const fromFrame = (p) => applyMatrix(invert(matrix()) ?? IDENTITY, p);
	const local = (event) => fromFrame(ctx.point(event.clientX, event.clientY));
	const deltaLocal = (a, b) => {
		const [p, q] = [fromFrame(a), fromFrame(b)];
		return [p.x - q.x, p.y - q.y];
	};
	const screen = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * ctx.scale();

	let selected = new Set();
	let pen = !!opts.pen;
	let penSub = null; // path: the subpath being drawn; poly: true once a point is placed
	let penControl = null; // the out-control the last pen drag pulled, for the next segment to start on
	let cursor = null;

	const root = document.createElement("div");
	root.className = "point-editor";
	const catcher = document.createElement("div");
	catcher.className = "point-catcher";
	const lines = document.createElementNS(NS, "svg");
	lines.setAttribute("class", "point-lines");
	const dotLayer = document.createElement("div");
	dotLayer.className = "handle-dots point-dots";
	const marquee = document.createElement("div");
	marquee.className = "point-marquee";
	marquee.hidden = true;
	root.append(catcher, lines, dotLayer, marquee);

	const active = new Set();
	ctx.cleanup(() => [...active].forEach((stop) => stop()));

	const write = (geometry, live = false, change) => {
		if (readOnly()) return;
		opts.set(geometry, live, change);
	};

	// A press: window listeners follow it; `move` runs once it passes MOVED px, `up` on release.
	const press = (event, { move, up }) => {
		event.preventDefault();
		event.stopPropagation();
		const start = ctx.point(event.clientX, event.clientY);
		let moved = false;
		const onMove = (e) => {
			const at = ctx.point(e.clientX, e.clientY);
			if (!moved && screen(at, start) < MOVED) return;
			moved = true;
			move?.(at, start, e);
		};
		const stop = () => {
			removeEventListener("pointermove", onMove);
			removeEventListener("pointerup", onUp);
			active.delete(stop);
		};
		const onUp = (e) => {
			stop();
			up?.(moved, ctx.point(e.clientX, e.clientY), start, e);
		};
		addEventListener("pointermove", onMove);
		addEventListener("pointerup", onUp);
		active.add(stop);
	};

	const dots = new Map();
	let dead = false;
	const render = () => {
		if (dead) return;
		const points = list();
		root.classList.toggle("readonly", readOnly());
		root.classList.toggle("pen", pen);
		const seen = new Set();
		const frameAt = new Map();
		for (const p of points) {
			const at = toFrame(p);
			frameAt.set(p.key, at);
			seen.add(p.key);
			let dot = dots.get(p.key);
			if (!dot) {
				dot = document.createElement("div");
				dot.addEventListener("pointerdown", (event) => dotDown(event, dot));
				dot.addEventListener("dblclick", (event) => dotDouble(event, dot));
				dots.set(p.key, dot);
				dotLayer.append(dot);
			}
			dot.point = p;
			dot.className = `handle-dot path-${p.kind}${selected.has(p.key) ? " selected" : ""}`;
			Object.assign(dot.style, { left: `${at.x}px`, top: `${at.y}px` });
		}
		for (const [key, dot] of dots) if (!seen.has(key)) (dot.remove(), dots.delete(key));
		// Control lines, and the pen's rubber band.
		const segments = [];
		for (const p of points) if (p.kind === "control") for (const link of p.links) segments.push([frameAt.get(p.key), toFrame(link)]);
		const tail = pen && cursor ? tailPoint() : null;
		if (tail && cursor) segments.push([toFrame(tail), cursor]);
		lines.replaceChildren(
			...segments.map(([a, b], i) => {
				const line = document.createElementNS(NS, "line");
				line.setAttribute("x1", a.x);
				line.setAttribute("y1", a.y);
				line.setAttribute("x2", b.x);
				line.setAttribute("y2", b.y);
				if (tail && i === segments.length - 1) line.setAttribute("class", "rubber");
				return line;
			}),
		);
		// What the empty-space presses land on: the points' box, grown a little; everywhere in pen mode.
		if (pen) Object.assign(catcher.style, { left: "-100000px", top: "-100000px", width: "200000px", height: "200000px" });
		else if (!frameAt.size) Object.assign(catcher.style, { left: "0px", top: "0px", width: "0px", height: "0px" });
		else {
			const xs = [...frameAt.values()].map((p) => p.x);
			const ys = [...frameAt.values()].map((p) => p.y);
			const pad = 24 / ctx.scale();
			const [left, top] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
			Object.assign(catcher.style, { left: `${left}px`, top: `${top}px`, width: `${Math.max(...xs) + pad - left}px`, height: `${Math.max(...ys) + pad - top}px` });
		}
	};
	ctx.track(() => {
		geometry();
		closedNow();
		readOnly();
		render();
	});

	// The point the pen would extend from, in geometry coordinates.
	function tailPoint() {
		const points = list().filter((p) => p.kind === "anchor");
		if (!isPath) return points.at(-1) ?? null;
		if (penSub !== null) return points.find((a) => a.subpath === penSub && a.last) ?? null;
		const sel = [...selected].map((k) => points.find((p) => p.key === k)).filter(Boolean);
		return sel.length === 1 && !sel[0].closed && (sel[0].first || sel[0].last) ? sel[0] : null;
	}

	const selectedPoints = () => {
		const points = list();
		return [...selected].map((key) => points.find((p) => p.key === key)).filter(Boolean);
	};
	// Re-selects, after a structural edit, what stood where the selection did, plus `extra` (a point).
	const reselect = (before, after, extra) => {
		selected = remapSelection(selected, before, after);
		if (extra) {
			const found = after.find((p) => p.kind === "anchor" && near(p, extra));
			if (found) selected.add(found.key);
		}
	};

	// ---- dots
	function dotDown(event, dot) {
		if (event.button !== 0 || readOnly()) return;
		const p = dot.point;
		if (pen && p.kind === "anchor") {
			// A pen press on an anchor is the catcher's business (closing); let it through.
			return catcherDown(event);
		}
		if (event.shiftKey) {
			event.preventDefault();
			event.stopPropagation();
			if (!selected.delete(p.key)) selected.add(p.key);
			render();
			return;
		}
		if (!selected.has(p.key)) selected = new Set([p.key]);
		render();
		const origin = geometry();
		const refs = selectedPoints();
		let build = (dx, dy, e) => {
			if (!isPath) return movePoints(origin, refs.map((r) => r.ref), dx, dy);
			if (refs.length === 1 && refs[0].kind === "control") return moveControl(origin, refs[0].ref, dx, dy, { mirror: refs[0].smooth && !(event.altKey || e?.altKey) });
			return movePathPoints(origin, refs.map((r) => r.ref), dx, dy);
		};
		// ⌥-drag out of an anchor: pull its out control (turning it smooth first).
		if (isPath && event.altKey && p.kind === "anchor") {
			const pulled = pullOut(String(origin), p);
			if (pulled) build = (dx, dy) => moveControl(pulled.d, pulled.control.ref, dx, dy, { mirror: true });
		}
		press(event, {
			move: (at, start, e) => write(build(...deltaLocal(at, start), e), true),
			up: (moved, at, start, e) => {
				if (moved) write(build(...deltaLocal(at, start), e));
				else if (selected.size > 1) (selected = new Set([p.key]), render());
			},
		});
	}
	function pullOut(d, anchor) {
		const smooth = anchor.smooth ? d : toggleSmooth(d, anchor.ref);
		const points = pathList(smooth);
		const here = points.find((p) => p.kind === "anchor" && near(p, anchor));
		if (!here) return null;
		const control = points.find((p) => p.kind === "control" && p.links.length === 1 && near(p.links[0], here) && p.ref.index === 0) ?? points.find((p) => p.kind === "control" && p.links.length === 1 && near(p.links[0], here));
		return control ? { d: smooth, control } : null;
	}
	function dotDouble(event, dot) {
		event.stopPropagation();
		if (readOnly() || !isPath || dot.point.kind !== "anchor") return;
		const before = list();
		const d = toggleSmooth(String(geometry()), dot.point.ref);
		write(d);
		reselect(before, pathList(d));
	}

	// ---- empty space: marquee, and a click on a segment inserts a point
	catcher.addEventListener("pointerdown", (event) => catcherDown(event));
	catcher.addEventListener("dblclick", (event) => event.stopPropagation());
	catcher.addEventListener("pointermove", (event) => {
		if (!pen) return;
		cursor = ctx.point(event.clientX, event.clientY);
		render();
	});
	function catcherDown(event) {
		if (event.button !== 0 || readOnly()) return;
		if (pen) return penDown(event);
		const base = event.shiftKey ? new Set(selected) : new Set();
		const points = list();
		const hit = segmentHit(local(event));
		press(event, {
			move: (at, start) => {
				const [x0, x1] = [Math.min(at.x, start.x), Math.max(at.x, start.x)];
				const [y0, y1] = [Math.min(at.y, start.y), Math.max(at.y, start.y)];
				Object.assign(marquee.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
				marquee.hidden = false;
				selected = new Set(base);
				for (const p of points) {
					const f = toFrame(p);
					if (f.x >= x0 && f.x <= x1 && f.y >= y0 && f.y <= y1) selected.add(p.key);
				}
				render();
			},
			up: (moved) => {
				marquee.hidden = true;
				if (moved) return;
				if (hit) insertAt(hit);
				else if (!event.shiftKey) (selected = new Set(), render());
			},
		});
	}
	function segmentHit(at) {
		const hit = isPath ? nearestOnPath(String(geometry()), at) : nearestOnPolyline(geometry(), closedNow(), at);
		return hit && screen(toFrame(at), toFrame(hit)) <= HIT ? hit : null;
	}
	function insertAt(hit) {
		const before = list();
		if (isPath) {
			if (hit.t < 0.001 || hit.t > 0.999) return;
			const d = splitPathAt(String(geometry()), hit.segment, hit.t);
			write(d);
			selected = new Set();
			reselect(before, pathList(d), hit);
		} else {
			const points = insertPoint(geometry(), hit.index, hit);
			write(points);
			selected = new Set([`a${hit.index + 1}`]);
		}
	}

	// ---- the pen
	function penDown(event) {
		event.preventDefault();
		event.stopPropagation();
		const at = local(event);
		const origin = geometry();
		const closeAt = (first) => screen(toFrame(first), toFrame(at)) <= CLOSE_HIT;
		if (!isPath) {
			if (closedNow()) return;
			let points = origin;
			const sel = selectedPoints();
			if (penSub === null && sel.length === 1 && sel[0].ref === 0 && points.length > 1) points = [...points].reverse();
			if (points.length >= 3 && closeAt(points[0])) {
				write(points, false, { closed: true });
				penSub = null;
				selected = new Set();
				return;
			}
			write([...points, { x: at.x, y: at.y }]);
			penSub = true;
			selected = new Set([`a${points.length}`]);
			return;
		}
		const d = String(origin);
		const anchors = pathAnchors(d);
		const from = tailPoint();
		if (from) {
			const sub = anchors.filter((a) => a.subpath === from.subpath);
			if (sub.length >= 3 && closeAt(sub[0]) && !(from.first && !from.last)) {
				const closed = closeSubpath(d, { segment: sub[0].segment, index: sub[0].index });
				write(closed);
				penSub = null;
				penControl = null;
				selected = new Set();
				return;
			}
		}
		const startControl = from && penControl ? penControl : undefined;
		const build = (control) => appendToPath(d, at, { from: from ? { segment: from.segment, index: from.index } : undefined, control, startControl });
		const sub = from ? from.subpath : (anchors.at(-1)?.subpath ?? -1) + 1;
		press(event, {
			move: (pointer) => write(build(fromFrame(pointer)), true),
			up: (moved, pointer) => {
				const pull = moved ? fromFrame(pointer) : null;
				const control = pull ?? (from && penControl ? at : undefined);
				const result = build(control);
				write(result);
				penControl = pull;
				penSub = sub;
				const last = pathList(result).filter((p) => p.kind === "anchor" && p.subpath === sub).at(-1);
				selected = new Set(last ? [last.key] : []);
			},
		});
	}
	const setPen = (on) => {
		pen = on;
		penSub = null;
		penControl = null;
		cursor = null;
		render();
	};

	// ---- keys
	const nudgeOf = (event) => {
		const n = event.shiftKey ? 10 : 1;
		return { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[event.key] ?? null;
	};
	const onKey = (event) => {
		if (typing(event.target)) return;
		const eat = () => (event.preventDefault(), event.stopImmediatePropagation());
		if (event.key === "Escape") {
			eat();
			if (pen) {
				setPen(false);
				if (opts.exitWithPen) opts.onExit?.();
			} else opts.onExit?.();
			return;
		}
		if (event.key === "Enter" && pen) {
			eat();
			setPen(false);
			if (opts.exitWithPen) opts.onExit?.();
			return;
		}
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		if (readOnly()) return;
		const points = selectedPoints();
		const lower = event.key.toLowerCase();
		if (lower === "p") {
			eat();
			setPen(!pen);
		} else if ((event.key === "Delete" || event.key === "Backspace") && points.some((p) => p.kind === "anchor")) {
			eat();
			const before = list();
			const anchors = points.filter((p) => p.kind === "anchor");
			const next = isPath ? removePathPoints(String(geometry()), anchors.map((a) => a.ref)) : removePoints(geometry(), anchors.map((a) => a.ref), closedNow() ? 3 : 2);
			write(next);
			selected = new Set();
			reselect(before, isPath ? pathList(next) : polyList(next));
		} else if (nudgeOf(event) && points.length) {
			eat();
			const [fx, fy] = nudgeOf(event);
			const [dx, dy] = deltaLocal({ x: fx, y: fy }, { x: 0, y: 0 });
			const refs = points.map((p) => p.ref);
			write(isPath ? movePathPoints(String(geometry()), refs, dx, dy) : movePoints(geometry(), refs, dx, dy));
		} else if ((lower === "c" || lower === "o") && points.length === 1 && points[0].kind === "anchor") {
			eat();
			const before = list();
			const [only] = points;
			if (isPath) {
				const d = lower === "c" ? closeSubpath(String(geometry()), only.ref) : openSubpath(String(geometry()), only.ref);
				write(d);
				reselect(before, pathList(d));
			} else if (lower === "c" && !closedNow() && geometry().length >= 3) write(geometry(), false, { closed: true });
			else if (lower === "o" && closedNow()) {
				write(openPolyAfter(geometry(), only.ref), false, { closed: false });
				selected = new Set();
			}
		}
	};
	addEventListener("keydown", onKey, true);
	// Unmounting early (the caller leaves point editing) stops everything this editor listens to.
	const destroy = () => {
		dead = true;
		removeEventListener("keydown", onKey, true);
		[...active].forEach((stop) => stop());
		root.remove();
	};
	ctx.cleanup(destroy);

	root.api = { setPen, isPen: () => pen, selection: () => [...selected], destroy };
	return root;
}
