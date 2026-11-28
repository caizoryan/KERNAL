import { markShapes } from "../../core/mark-rings.js";
import { difference, intersect, union, unionRings } from "../../core/polygon-ops.js";

// snowflake's geometry, pure: the fold, cut and unfold in the wedge's own coordinates (apex at
// 0, 0, spine straight up), and multipolygons as path data. Its own module so the Display can
// import it without importing snowflake.js, whose top-level await on the Display would deadlock.

// The fold, cut and unfold, in the wedge's coordinates (apex at 0, 0; spine up): the folded paper
// `paper` (one ring), the cut's rings on it `cut`, the paper after the cut `piece`, the unfolded
// snowflake `flake` and `shade`, the facets on one side of every fold (multipolygons).
export function fold(cutMarks, { arms = 6, radius = 100, mode = "cut", mirror = "yes", edge = "arc", precision = 1, cutX = 0, cutY = 0, cutScale = 1, open = 1, unfold = "fan" } = {}) {
	const n = Math.max(1, Math.floor(arms) || 1);
	const half = Math.PI / n;
	const paper = paperRing(Math.max(0, radius), half, edge, Math.max(0.05, precision || 1));
	const cut = markShapes(cutMarks ?? [], precision)
		.flatMap((shape) => shape.rings)
		.map((ring) => ring.map(([x, y]) => [(x - cutX) * cutScale, (y - cutY) * cutScale]));
	const shape = cut.length ? unionRings(cut) : [];
	const piece = mode === "keep" ? intersect([[paper]], shape) : shape.length ? difference([[paper]], shape) : [[paper]];
	const t = Math.min(1, Math.max(0, Number(open ?? 1)));
	if (unfold === "repeat") return { paper, cut, piece, ...repeated(piece, n, half, mirror, t) };
	// Unfolding as a fan: at `open` t each copy is turned t of the way to its place, and a mirrored
	// copy is flipped over the spine like a turning page (its width scaled by cos πt, 1 to −1), so 0
	// is the folded wedge, every layer stacked on it, and 1 the snowflake.
	const flip = Math.cos(Math.PI * t);
	// The fan opens both ways: each copy's place is taken less half a turn's worth of copies (a whole
	// number of them, so the snowflake ends as it would unturned) and the copies swing out either side.
	const mirrored = Math.floor(n / 2) * 2 * half; // half a turn, or the nearest whole number of arms under it
	const copies =
		mirror === "no"
			? Array.from({ length: 2 * n }, (_, i) => turn(piece, (i - n) * half * t))
			: Array.from({ length: n }, (_, i) => turn([...piece, ...(t >= 1 ? reflect(piece) : squash(piece, flip))], (i * 2 * half - mirrored) * t));
	const flake = copies.some((copy) => copy.length) ? union(...copies.filter((copy) => copy.length)) : [];
	// One side of every fold: the wedge as cut, turned to each arm but never reflected. Open, the
	// copies meet only at the apex, so they need no union.
	const shade = Array.from({ length: n }, (_, i) => turn(piece, (i * 2 * half - mirrored) * t)).flat();
	return { paper, cut, piece, flake, shade };
}

// Unfolding as a radial repeat: every copy stands in its final place (mirrored copies already
// mirrored), and `open` t shows them one after another clockwise from the wedge: the wedge alone at
// 0, all 2 × n at 1.
function repeated(piece, n, half, mirror, t) {
	// Each half-wedge copy with the angle its slice starts at, clockwise from the spine.
	const halves =
		mirror === "no"
			? Array.from({ length: 2 * n }, (_, k) => ({ start: k * half, geometry: turn(piece, k * half), shaded: k % 2 === 0 }))
			: Array.from({ length: n }, (_, i) => [
					{ start: i * 2 * half, geometry: turn(piece, i * 2 * half), shaded: true },
					{ start: i * 2 * half - half, geometry: turn(reflect(piece), i * 2 * half), shaded: false },
				]).flat();
	const around = (angle) => ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
	halves.sort((a, b) => around(a.start) - around(b.start));
	const shown = halves.slice(0, Math.floor(t * (halves.length - 1) + 1e-9) + 1).filter((half) => half.geometry.length);
	return {
		flake: shown.length ? union(...shown.map((half) => half.geometry)) : [],
		shade: shown.filter((half) => half.shaded).flatMap((half) => half.geometry),
	};
}

// The folded paper: the apex, then its far end from the spine (straight up) round `half` radians clockwise.
function paperRing(radius, half, edge, step) {
	const at = (angle) => [radius * Math.sin(angle), -radius * Math.cos(angle)];
	// Straight across, square to the spine (so six arms unfold a hexagon); a wedge 90° or wider has
	// no such edge, so it is cut along the chord instead.
	if (edge === "straight") return [[0, 0], at(0), half < Math.PI / 2 - 1e-9 ? [radius * Math.tan(half), -radius] : at(half)];
	const pieces = Math.max(2, Math.ceil((half * radius) / step));
	return [[0, 0], ...Array.from({ length: pieces + 1 }, (_, i) => at((half * i) / pieces))];
}

// A multipolygon turned `angle` radians clockwise (on screen, y down) about the origin.
const turn = (geometry, angle) => {
	const cos = Math.cos(angle), sin = Math.sin(angle);
	return geometry.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos])));
};

// A multipolygon reflected across the spine (x = 0): unfolding the paper.
const reflect = (geometry) => geometry.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => [-x, y])));

// A multipolygon's x scaled by `k` (a page part way through turning over the spine). Seen edge on
// (k near 0) it has no area and is dropped.
const squash = (geometry, k) => (Math.abs(k) < 1e-6 ? [] : geometry.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => [x * k, y]))));

// A multipolygon as a `d` of straight closed subpaths. polygon-clipping closes its rings by
// repeating the first point, which is dropped; holes wind opposite outlines, so nonzero keeps them open.
export function toD(geometry) {
	return geometry
		.flatMap((polygon) =>
			polygon.map((ring) => {
				const open = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
				return open.length >= 3 ? `M${open.map(([x, y]) => `${r(x)} ${r(y)}`).join("L")}Z` : "";
			}),
		)
		.join("");
}

const r = (value) => Math.round(value * 100) / 100;
