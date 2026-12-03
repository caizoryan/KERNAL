// Shared robust union, intersection and offset operations on flattened mark outlines.
import polygonClipping from "../vendor/polygon-clipping/polygon-clipping.js";
import { EndType, FillRule, JoinType, inflatePathsD, unionD } from "../vendor/clipper2/clipper2.js";

// Union and intersection of polygons (polygon-clipping's geometry: a polygon is a list of rings,
// each ring a list of [x, y]), made robust for shapes in motion.
//
// polygon-clipping can fail with "Unable to complete output ring" when edges nearly, but not
// exactly, coincide: copies of one shape made by repeat or kaleidoscope, turned by floating-point
// rotations, do this all the time, so an animated union broke on some frames. Snapping every point
// to a grid first makes near-coincident edges coincide exactly, which the library handles. The
// grid starts far finer than anything visible (1/1024 pt) and coarsens only if a frame still
// fails; if every grid fails, `fallback` is returned rather than throwing, so the node keeps
// drawing.

const GRIDS = [1 / 1024, 1 / 64, 1 / 8];

// A ring on the grid: points rounded, repeats dropped, and null when it no longer encloses area.
function snapRing(ring, grid) {
	const out = [];
	for (const [x, y] of ring) {
		const point = [Math.round(x / grid) * grid, Math.round(y / grid) * grid];
		const last = out.at(-1);
		if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
	}
	while (out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
	if (out.length < 3) return null;
	let area = 0;
	for (let i = 0; i < out.length; i++) {
		const [ax, ay] = out[i], [bx, by] = out[(i + 1) % out.length];
		area += ax * by - bx * ay;
	}
	return area === 0 ? null : out;
}

const snapPolygon = (polygon, grid) => {
	const rings = polygon.map((ring) => snapRing(ring, grid));
	// A polygon whose outer ring collapsed is gone; a collapsed hole just closes.
	return rings[0] ? rings.filter(Boolean) : null;
};

function robust(operation, geometries, fallback) {
	for (const grid of GRIDS) {
		const each = geometries.map((geometry) => geometry.map((polygon) => snapPolygon(polygon, grid)).filter(Boolean));
		// A difference of nothing is nothing, whatever it takes away.
		if (operation === "difference" && !each[0].length) return [];
		const snapped = each.filter((geometry) => geometry.length);
		if (snapped.length < geometries.length && operation === "intersection") return [];
		if (!snapped.length) return [];
		try {
			return polygonClipping[operation](...snapped);
		} catch {
			// a finer grid could not settle it: try the next, coarser one
		}
	}
	return fallback;
}

// The union of rings, each one a polygon of its own: a multipolygon. When no grid settles it, the
// rings are returned unmerged (each its own polygon), so the shapes still show, overlaps and all.
export const unionRings = (rings) => robust("union", rings.map((ring) => [[ring]]), rings.map((ring) => [ring]));

// The intersection of two multipolygons; nothing when no grid settles it.
export const intersect = (a, b) => robust("intersection", [a, b], []);

// The union of multipolygons, holes and all; when no grid settles it, every polygon unmerged.
export const union = (...geometries) => robust("union", geometries, geometries.flat());

// `a` with `b` taken out (both multipolygons); `a` unchanged when no grid settles it.
export const difference = (a, b) => robust("difference", [a, b], a);

// ---- Offsetting (Clipper2, vendored in /vendor/clipper2). polygon-clipping can merge but not
// offset; Clipper does both, on integer coordinates, so it doesn't share polygon-clipping's trouble
// with nearly coincident edges.

const JOINS = { miter: JoinType.Miter, round: JoinType.Round, bevel: JoinType.Bevel };
// Clipper works to this many decimal places of a point.
const DECIMALS = 3;

const signedArea = (ring) => {
	let area = 0;
	for (let i = 0; i < ring.length; i++) {
		const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
		area += ax * by - bx * ay;
	}
	return area / 2;
};

// The rings ([[x, y], …], each its own shape) merged into one outline and pushed `padding` points
// outward (inward when negative), as rings ([[x, y], …], not closed): outlines and the holes in
// them, wound opposite ways, so SVG's nonzero rule keeps the holes open. Every ring counts as filled
// whichever way it winds, as `unionRings` has it. `join` shapes the corners the offset makes:
// "miter" (sharp, cut off past `miterLimit` paddings out), "round" (arcs off the true circle by at
// most `tolerance` points) or "bevel".
export function offsetRings(rings, padding, { join = "miter", miterLimit = 4, tolerance = 0.1 } = {}) {
	const paths = rings
		.filter((ring) => ring.length >= 3)
		.map((ring) => {
			const path = ring.map(([x, y]) => ({ x, y }));
			return signedArea(ring) < 0 ? path.reverse() : path;
		});
	if (!paths.length) return [];
	const merged = unionD(paths, null, FillRule.NonZero, DECIMALS);
	const grown = padding ? inflatePathsD(merged, padding, JOINS[join] ?? JoinType.Miter, EndType.Polygon, miterLimit, DECIMALS, tolerance) : merged;
	return grown.map((path) => path.map(({ x, y }) => [x, y]));
}
