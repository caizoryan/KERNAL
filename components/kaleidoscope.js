// A kaleidoscope: the marks it receives, repeated `count` times in a ring about the point
// (centreX, centreY), like paper dolls cut from a folded circle. Each copy is turned a further
// 360 / `count` degrees, starting `angle` degrees round from straight up. The marks' own point
// (anchorX, anchorY) is the one that faces the centre, `radius` points out from it, so the marks
// stand on the ring, pointing away: for a wg-person, the feet (its `torsoCentre`, `height`) keep
// the people standing on a globe with their heads out.
//
// `facing` "inward" turns each copy half round about its anchor, so the anchor still stands on the
// ring but the marks point at the centre (for a wg-person, heads in); "outward" points them away.
//
// `anchor` says where each copy's anchor is: "point" uses (anchorX, anchorY) for every source;
// "centre" and "bottom" use each source's own box (from markBounds): its middle, or the middle of
// its bottom edge, so differently placed shapes all stand on the ring, pointing out (or in).
//
// `mirror` "alternate" flips every other copy left to right about its anchor, as a kaleidoscope's
// mirrors do, so neighbours face each other; "none" keeps every copy the same way round.
// It only lays out: each copy is a group mark around marks that keep their own coordinates and
// colours. With several sources wired into `marks`, the copies take them in turn, in connection
// order: with A and B wired, the copies go A, B, A, B round the ring (a count that is not a
// multiple of the sources leaves the last turn short). One source fills every copy.
//
// Its Handle draws the ring: drag the ring (or the dot where the first copy stands) to set
// `radius`, the cross at its middle to move the centre, and the ⌃⌄ button beside it to set
// `count` (click a half to step by one, or drag up and down).

import { IDENTITY, drag, groupMatrix, markBounds, unionBounds } from "../core/handles.js";

export const id = "kaleidoscope";
export const icon = "./icons/kaleidoscope.svg";

export const schema = {
	count: { kind: "number", default: 8, min: 1, step: 1 },
	radius: { kind: "number", default: 80, min: 0 },
	angle: { kind: "number", default: 0 },
	facing: { kind: "choice", options: ["outward", "inward"], default: "outward" },
	anchor: { kind: "choice", options: ["point", "centre", "bottom"], default: "point" },
	mirror: { kind: "choice", options: ["none", "alternate"], default: "none" },
	centreX: { kind: "number", default: 300, group: "transform" },
	centreY: { kind: "number", default: 300, group: "transform" },
	anchorX: { kind: "number", default: 0, group: "transform" },
	anchorY: { kind: "number", default: 0, group: "transform" },
};

// The input nodes dropped into this node's box are wired into (ADR 0032).
export const container = "marks";

export const inputs = {
	marks: { kind: "marks", collect: true },
	count: { kind: "number" },
	radius: { kind: "number" },
	angle: { kind: "number" },
	centreX: { kind: "number" },
	centreY: { kind: "number" },
	anchorX: { kind: "number" },
	anchorY: { kind: "number" },
};

// A level (ADR 0027, 0028): click it, double-click into what it repeats. The Handles of each wire
// stand on the first copy that draws it, turned and flipped as that copy is.
export const handles = "level";
export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => {
	// One list of marks per source wired in, in connection order; a source with no marks is skipped.
	const wires = (Array.isArray(inputs.marks) ? inputs.marks : [inputs.marks]).map((source) => [source].flat(Infinity).filter(Boolean));
	const sources = wires.filter((marks) => marks.length);
	const count = Math.max(1, Math.floor(inputs.count ?? 1));
	const { radius = 0, angle = 0, centreX = 0, centreY = 0 } = inputs;
	// Each source's anchor: the fields' point, or a point of the source's own box.
	const anchors = sources.map((marks) => anchorOf(marks, data.anchor, inputs));
	const copies = Array.from({ length: count }, (_, i) => {
		const around = angle + (i * 360) / count;
		const radians = (around * Math.PI) / 180;
		const rotation = around + (data.facing === "inward" ? 180 : 0);
		// The anchor lands `radius` from the centre, out along the copy's own "up".
		const at = { x: centreX + Math.sin(radians) * radius, y: centreY - Math.cos(radians) * radius };
		const flipped = data.mirror === "alternate" && i % 2 === 1;
		const marks = sources.length ? sources[i % sources.length] : [];
		const { x: anchorX, y: anchorY } = sources.length ? anchors[i % sources.length] : { x: inputs.anchorX ?? 0, y: inputs.anchorY ?? 0 };
		return { type: "group", x: at.x - anchorX, y: at.y - anchorY, rotation, scale: 1, scaleX: flipped ? -1 : 1, originX: anchorX, originY: anchorY, marks };
	});
	// Copy i draws source i mod n, so a source's first copy is the one of its own index (none when
	// there are fewer copies than sources); an empty wire draws nothing.
	let source = 0;
	const wireMatrices = wires.map((marks) => {
		if (!marks.length) return null;
		const index = source++;
		return index < count ? groupMatrix(copies[index]) : null;
	});
	return { marks: copies, handle: { ...handle(copies), matrix: IDENTITY, bounds: unionBounds(copies.map(markBounds)), wireMatrices } };
};

// Where a source's copies are anchored: (anchorX, anchorY) for "point" (and when the source covers
// nothing), else the middle or bottom middle of the source's box.
export function anchorOf(marks, mode = "point", { anchorX = 0, anchorY = 0 } = {}) {
	const box = mode === "point" ? null : unionBounds(marks.map(markBounds));
	if (!box) return { x: anchorX, y: anchorY };
	return { x: (box.left + box.right) / 2, y: mode === "bottom" ? box.bottom : (box.top + box.bottom) / 2 };
}

// The Handle's field maths, pure. A wired field is never returned.
const free = (wired, fields) => Object.fromEntries(Object.entries(fields).filter(([key]) => !wired.includes(key)));

// The radius reaches from the centre to wherever the pointer is.
export const radiusTo = ({ centreX = 0, centreY = 0 }, point, wired = []) => free(wired, { radius: Math.hypot(point.x - centreX, point.y - centreY) });

// The centre follows the drag; the move verb of ADR 0012, so a group move carries the ring too.
export const movedCentre = (origin, dx, dy, wired = []) => free(wired, { centreX: (origin.centreX ?? 0) + dx, centreY: (origin.centreY ?? 0) + dy });

// The count steps by `steps`, never below one; {} when that changes nothing.
export function steppedCount({ count = 1 }, steps, wired = []) {
	const next = Math.max(1, Math.floor(count) + steps);
	return next === Math.floor(count) ? {} : free(wired, { count: next });
}

// Dragging the count button this many client pixels steps it by one.
const STEP_PIXELS = 16;
// The count button sits this many client pixels outside the ring, at its right.
const BUTTON_GAP = 28;
const SVG = "http://www.w3.org/2000/svg";

const handle = (copies) => ({
	hit: ({ x, y }) => {
		const box = unionBounds(copies.map(markBounds));
		return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
	},
	move: movedCentre,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const dragging = new Set();
		ctx.cleanup(() => [...dragging].forEach((stop) => stop()));
		const base = { ...ctx, current, dragging };

		const root = document.createElement("div");
		root.className = "kaleidoscope-handle";

		// The ring and the centre's cross, drawn in the Frame's points with strokes kept thin.
		const svg = document.createElementNS(SVG, "svg");
		svg.setAttribute("class", "kaleidoscope-ring");
		svg.innerHTML = '<circle class="kaleidoscope-ring-grip"/><circle class="kaleidoscope-ring-line"/><path class="kaleidoscope-centre-line"/>';
		const [grip, line, cross] = svg.children;
		const toRadius = (event) => drag(event, base, (origin, dx, dy) => {
			const start = ctx.point(event.clientX, event.clientY);
			return radiusTo(origin, { x: start.x + dx, y: start.y + dy }, wired());
		});
		grip.addEventListener("pointerdown", toRadius);

		const dot = document.createElement("div");
		dot.className = "handle-dot kaleidoscope-radius";
		dot.title = "Drag to set the radius";
		dot.addEventListener("pointerdown", toRadius);

		const centre = document.createElement("div");
		centre.className = "kaleidoscope-centre";
		centre.title = "Drag to move the centre";
		centre.addEventListener("pointerdown", (event) => drag(event, base, (origin, dx, dy) => movedCentre(origin, dx, dy, wired())));

		// Count: a click on the upper half adds one, on the lower half takes one away; a drag steps
		// by one every STEP_PIXELS, up for more.
		const count = document.createElement("div");
		count.className = "kaleidoscope-count";
		count.title = "Count: click ⌃ or ⌄, or drag up and down";
		count.innerHTML = '<svg viewBox="0 0 16 16"><path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3"/></svg><span class="kaleidoscope-count-value"></span>';
		let dragged = false;
		count.addEventListener("pointerdown", (event) => {
			dragged = false;
			drag(event, base, (origin, dx, dy) => {
				const steps = Math.round((-dy * ctx.scale()) / STEP_PIXELS);
				if (steps) dragged = true;
				return steppedCount(origin, steps, wired());
			});
		});
		count.addEventListener("click", (event) => {
			if (dragged) return;
			const box = count.getBoundingClientRect();
			const fields = steppedCount(current(), event.clientY < box.top + box.height / 2 ? 1 : -1, wired());
			if (Object.keys(fields).length) ctx.edit(fields);
		});

		root.append(svg, centre, dot, count);

		ctx.track(() => {
			const { centreX = 0, centreY = 0, radius = 0, angle = 0, count: n = 1 } = current();
			const unit = 1 / ctx.scale();
			root.style.setProperty("--unit", `${unit}px`);
			for (const ring of [grip, line]) {
				ring.setAttribute("cx", centreX);
				ring.setAttribute("cy", centreY);
				ring.setAttribute("r", radius);
			}
			const arm = 5 * unit;
			cross.setAttribute("d", `M${centreX - arm} ${centreY - arm}L${centreX + arm} ${centreY + arm}M${centreX + arm} ${centreY - arm}L${centreX - arm} ${centreY + arm}`);
			// The dot stands where the first copy's anchor does: `angle` round from straight up.
			const radians = (angle * Math.PI) / 180;
			Object.assign(dot.style, { left: `${centreX + Math.sin(radians) * radius}px`, top: `${centreY - Math.cos(radians) * radius}px` });
			Object.assign(centre.style, { left: `${centreX}px`, top: `${centreY}px` });
			Object.assign(count.style, { left: `${centreX + radius + BUTTON_GAP * unit}px`, top: `${centreY}px` });
			count.lastChild.textContent = String(Math.max(1, Math.floor(n)));
			const fixed = wired();
			dot.hidden = fixed.includes("radius");
			grip.style.pointerEvents = fixed.includes("radius") ? "none" : "";
			centre.hidden = fixed.includes("centreX") && fixed.includes("centreY");
			count.hidden = fixed.includes("count");
		});
		return root;
	},
});
