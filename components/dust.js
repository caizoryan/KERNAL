import { markShapes } from "../core/mark-rings.js";

// Dust: small dots scattered at random inside the shapes wired into `area` (paths, polygons,
// rects, circles, as union reads them; a union's outline, padded or not, is the usual one).
//
// The dots are drawn from `count` candidate points spread over the box (x, y, width, height), each
// at a place and with a size that depend only on `seed` and its index. A candidate shows when it
// falls inside the area and its turn has come: candidate i appears once `progress` (0–1) passes
// i / count, fading in over `fade` of that range. So wiring a slowly rising number (a keyframes
// track, a time) into `progress` fills the area with dust over time, and a growing area gains dots
// where it grows without the others moving. A dot's radius is `size` give or take `sizeJitter`
// of it, and it is `fill` at its own `opacity`, give or take `opacityJitter` of it.

export const id = "dust";
export const icon = "./icons/dust.svg";

export const schema = {
	count: { kind: "number", default: 2000, min: 0, step: 1 },
	progress: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	fade: { kind: "number", default: 0.05, min: 0, max: 1, step: 0.01 },
	seed: { kind: "number", default: 1, step: 1 },
	size: { kind: "number", default: 0.8, min: 0, step: 0.1, group: "style" },
	sizeJitter: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.05, group: "style" },
	opacity: { kind: "number", default: 0.9, min: 0, max: 1, step: 0.05, group: "style" },
	opacityJitter: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.05, group: "style" },
	fill: { kind: "colour", default: "#ffffff", group: "style" },
	precision: { kind: "number", default: 2, min: 0.05 },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	width: { kind: "number", default: 700, min: 0, group: "transform" },
	height: { kind: "number", default: 700, min: 0, group: "transform" },
};

export const inputs = {
	area: { kind: "marks", collect: true, handles: false },
	count: { kind: "number" },
	progress: { kind: "number" },
	seed: { kind: "number" },
	size: { kind: "number" },
	opacity: { kind: "number" },
	fill: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	count: { kind: "number" },
};

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const rings = markShapes(inputs.area ?? [], p.precision).flatMap((shape) => shape.rings);
	const inside = insideTest(rings);
	const count = Math.max(0, Math.floor(Number(p.count) || 0));
	const progress = Number(p.progress) || 0;
	const fade = Math.max(0, Number(p.fade) || 0);
	const marks = [];
	for (let i = 0; i < count; i++) {
		const turn = i / count;
		if (turn > progress) break;
		const x = p.x + random(p.seed, i, 1) * p.width;
		const y = p.y + random(p.seed, i, 2) * p.height;
		if (!inside(x, y)) continue;
		const grown = fade > 0 ? Math.min(1, (progress - turn) / fade) : 1;
		const radius = Math.max(0, p.size * (1 + (random(p.seed, i, 3) * 2 - 1) * p.sizeJitter));
		const opacity = Math.max(0, Math.min(1, p.opacity * (1 - random(p.seed, i, 4) * p.opacityJitter))) * grown;
		if (radius > 0 && opacity > 0) marks.push({ type: "circle", x, y, radius, fill: p.fill, stroke: null, strokeWeight: 0, opacity });
	}
	return { marks, count: marks.length };
}

// Whether (x, y) is inside the rings, counted as union counts them: inside any ring, less the
// holes (rings wound against the first ring that encloses them, as an offset or union outline
// draws them). A ring's box is checked before its edges.
export function insideTest(rings) {
	const boxed = rings
		.filter((ring) => ring.length >= 3)
		.map((ring) => {
			let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, area = 0;
			for (let i = 0; i < ring.length; i++) {
				const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
				left = Math.min(left, ax); right = Math.max(right, ax); top = Math.min(top, ay); bottom = Math.max(bottom, ay);
				area += ax * by - bx * ay;
			}
			return { ring, left, top, right, bottom, sign: Math.sign(area) };
		});
	if (!boxed.length) return () => false;
	// Nonzero winding over every ring, so a hole (wound the other way inside its outline) cancels it
	// and separate or overlapping outlines all count.
	return (x, y) => {
		let winding = 0;
		for (const { ring, left, top, right, bottom } of boxed) {
			if (x < left || x > right || y < top || y > bottom) continue;
			winding += windingAround(ring, x, y);
		}
		return winding !== 0;
	};
}

function windingAround(ring, x, y) {
	let winding = 0;
	for (let i = 0; i < ring.length; i++) {
		const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
		const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
		if (ay <= y) {
			if (by > y && side > 0) winding++;
		} else if (by <= y && side < 0) winding--;
	}
	return winding;
}

// A stable number from 0 to 1 for a seed, a dot and a use.
function random(seed, index, salt) {
	let n = (Math.imul(Math.round(Number(seed) || 0), 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b) ^ Math.imul(salt, 0xc2b2ae35)) >>> 0;
	n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
	n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
	return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}
