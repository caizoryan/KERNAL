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

import { IDENTITY, groupMatrix, markBounds, unionBounds } from "@lp/sdk/geometry.js";
import { mountDots } from "@lp/sdk/handles.js";

export const icon = "./kaleidoscope.svg";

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

function copiesOf(inputs, data) {
	// One list of marks per source wired in, in connection order; a source with no marks is skipped.
	const wires = (Array.isArray(inputs.marks) ? inputs.marks : [inputs.marks]).map((source) => [source].flat(Infinity).filter(Boolean));
	const sources = wires.filter((marks) => marks.length);
	const count = Math.min(2048, Math.max(1, Math.floor(inputs.count ?? 1)));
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
	return { copies, wireMatrices };
}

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


export const transform = (inputs, data) => ({ marks: copiesOf({ ...data, ...inputs }, data).copies });
export function handle(inputs, data, { marks }) {
	const { wireMatrices } = copiesOf({ ...data, ...inputs }, data);
	const bounds = unionBounds(marks.map(markBounds));
	return {
		matrix: IDENTITY, bounds, wireMatrices,
		hit: ({ x, y }) => bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom,
		move: movedCentre,
		mount: (base) => mountDots(base, { dots: () => {
			const { centreX, centreY, radius } = base.inputs();
			return [
				{ key: "centre", x: centreX, y: centreY, fields: (origin, dx, dy) => movedCentre(origin, dx, dy, base.wired()) },
				{ key: "radius", x: centreX + radius, y: centreY, fields: (origin, dx, dy) => radiusTo(origin, { x: origin.centreX + origin.radius + dx, y: origin.centreY + dy }, base.wired()) },
				{ key: "count", x: centreX + radius + 28 / base.scale(), y: centreY, fields: (origin, dx) => steppedCount(origin, Math.round(dx * base.scale() / 16), base.wired()) },
			];
		} }),
	};
}
