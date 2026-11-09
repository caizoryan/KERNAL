import { markShapes } from "../../core/mark-rings.js";
import { swell } from "../../core/swell.js";

// The ribbon's maths, pure: a strip `width` points wide, either wound into a coil or stood up
// along a line drawn in plan (from above), and how marks are laid along it.
//
// The coil: `radius` from its axis, climbing `rise` points each of its `turns`.
//
// Space: the coil's axis is y, centred on the origin, so the ribbon runs from y = -H/2 to H/2
// (H = rise · turns). It winds clockwise seen from above (x = r cos θ, z = -r sin θ), so seen from
// outside it runs left to right and its marks read the right way round. Across its width it lies
// along the axis (tipped by the climb, so it stays square to its own length) and then turns
// `twist` degrees about its length over the whole ribbon, a share at each point along it.
//
// Either way the width swells and shrinks along the ribbon by `vary`, `waves` and `phase` (see
// core/swell.js): with `vary` above 0 it is narrower at the ends and full `width` in the middle,
// both edges drawing in about its middle, and the marks printed on it narrow with it.

const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;

const positive = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);

// How long the ribbon is along its middle, in points: each turn is a helix of circumference 2πr
// climbing `rise`.
export function ribbonLength({ radius, rise, turns }) {
	const t = Math.max(0, Number.isFinite(turns) ? turns : 0);
	return t * Math.hypot(TAU * Math.max(0, radius || 0), rise || 0);
}

// How many slices the ribbon is drawn with along its length: enough that a turn looks round and a
// twist smooth.
export function ribbonSegments({ turns, twist = 0 }) {
	const t = Math.max(0, turns || 0);
	return Math.max(16, Math.min(4096, Math.ceil(t * 128 + (Math.abs(twist) / 360) * 64)));
}

// Enough slices that the swell of the width looks smooth: 48 for each of its humps.
function swellSegments({ vary, waves = 1 }) {
	return vary ? Math.ceil(48 * Math.max(1, Number(waves) || 0)) : 0;
}

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const unit = (a) => {
	const l = Math.hypot(a.x, a.y, a.z) || 1;
	return scale(a, 1 / l);
};

// A point `t` of the way along the ribbon (0..1): its middle `centre`, the unit `tangent` along
// it, `outward` (the coil's radial direction there) and `across`, the unit direction its width
// runs from its first edge (v = 0) to its second (v = 1).
export function ribbonFrame(t, { radius, rise, turns, twist = 0 }) {
	const r = Math.max(0, radius || 0);
	const n = Math.max(0, turns || 0);
	const height = (rise || 0) * n;
	const theta = TAU * n * t;
	const centre = { x: r * Math.cos(theta), y: height * t - height / 2, z: -r * Math.sin(theta) };
	const outward = { x: Math.cos(theta), y: 0, z: -Math.sin(theta) };
	// d(centre)/dt, then made a unit; with no radius it climbs straight up the axis.
	const tangent = unit(r > 0 || height ? { x: -r * TAU * n * Math.sin(theta), y: height, z: -r * TAU * n * Math.cos(theta) } : { x: 0, y: 1, z: 0 });
	// The axis, less its share along the ribbon: square to the length, as near the axis as can be.
	// When the ribbon climbs straight up (no radius) that is nothing, so it lies across the radius.
	const up = sub({ x: 0, y: 1, z: 0 }, scale(tangent, tangent.y));
	const along = Math.hypot(up.x, up.y, up.z) > 1e-9 ? unit(up) : { x: -Math.sin(theta), y: 0, z: -Math.cos(theta) };
	const phi = (twist || 0) * DEG * t;
	const across = add(scale(along, Math.cos(phi)), scale(outward, Math.sin(phi)));
	return { centre, tangent, outward, across };
}

// The ribbon as a strip of `segments` + 1 rows, each its two edges in space and how far along the
// ribbon it is (`u`, 0..1). Vertex row i is [first edge, second edge].
export function ribbonStrip(p) {
	const segments = Math.min(4096, Math.max(ribbonSegments(p), swellSegments(p)));
	const width = positive(p.width, 1);
	return Array.from({ length: segments + 1 }, (_, i) => {
		const u = i / segments;
		const { centre, across } = ribbonFrame(u, p);
		const half = (width * swell(u, p)) / 2;
		return { u, edges: [sub(centre, scale(across, half)), add(centre, scale(across, half))] };
	});
}

// Where marks go: the length one copy of them takes along the ribbon. `tile` above 0 repeats them
// every `tile` points; 0 lays them once along the whole ribbon.
export const tileLength = ({ tile }, length) => (tile > 0 ? tile : Math.max(length, 1));

// The marks laid out on the flat ribbon, `length` × `width` points, moved `offset` points along it:
// a copy every `tile` points (clipped to that tile) from before the start to past the end, or one
// copy wrapping round the whole length when `tile` is 0. This is the `sheet` output; the scene
// paints one tile and repeats it on the GPU.
export function layoutRibbon(marks, { tile, offset = 0, width }, length) {
	if (!marks.length || !(length > 0)) return [];
	const step = tileLength({ tile }, length);
	const h = positive(width, 1);
	const shift = (((offset || 0) % step) + step) % step;
	const placed = [];
	for (let at = shift - step; at < length; at += step)
		placed.push({ type: "group", x: at, y: 0, clip: [{ type: "rect", x: 0, y: 0, width: step, height: h }], marks });
	return placed;
}

// ---- in plan: the ribbon stood up along a line seen from above

// The first shape among `marks` with at least two points, as a plan: x across the page and y
// towards the viewer (down the page is nearer). Curves are cut into pieces 2 points long; closed
// shapes (rects, circles, polygons, paths with Z) come back closed, their first point again at the
// end. Repeated points are dropped.
export function planPolyline(marks) {
	for (const { mark, rings } of markShapes(marks, 2)) {
		const points = [];
		for (const [x, y] of rings[0]) {
			const last = points.at(-1);
			if (!last || Math.hypot(x - last.x, y - last.y) > 1e-6) points.push({ x, y });
		}
		const closed = mark.type !== "path" || /z/i.test(mark.d ?? "");
		if (closed && points.length > 2) points.push(points[0]);
		if (points.length >= 2) return points;
	}
	return [];
}

// The ribbon standing on `plan` as rows: [{ u, edges: [bottom edge, top edge] }] with u how far
// along (0..1), and its `length`. The plan's x is space's x and its y is space's z (towards the
// camera at yaw 0), centred on the plan's middle; the strip stands `width` tall about y = 0, so
// seen from in front, a line drawn left to right shows the printed side and a line coming back
// shows the back, as a real ribbon curling round does. `twist` leans it about its own length,
// degrees over the whole ribbon. A corner in the plan is a crease straight up the strip.
export function planStrip(plan, p) {
	const { width, twist = 0 } = p;
	if (plan.length < 2) return { rows: [], length: 0 };
	plan = subdivide(plan, swellSegments(p));
	const xs = plan.map((p) => p.x);
	const ys = plan.map((p) => p.y);
	const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
	const cz = (Math.min(...ys) + Math.max(...ys)) / 2;
	const at = plan.map((p) => ({ x: p.x - cx, y: 0, z: p.y - cz }));
	const along = [0];
	for (let i = 1; i < at.length; i++) along.push(along[i - 1] + Math.hypot(at[i].x - at[i - 1].x, at[i].z - at[i - 1].z));
	const length = along.at(-1);
	const full = positive(width, 1);
	const rows = at.map((centre, i) => {
		const u = length > 0 ? along[i] / length : 0;
		const half = (full * swell(u, p)) / 2;
		// The way along, from the neighbours either side (a corner's crease takes their average).
		const [a, b] = [at[Math.max(0, i - 1)], at[Math.min(at.length - 1, i + 1)]];
		const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
		const tangent = { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
		// Up, leaned towards the strip's front (to the right of its way, seen from above).
		const phi = (twist || 0) * DEG * u;
		const across = { x: -tangent.z * Math.sin(phi), y: Math.cos(phi), z: tangent.x * Math.sin(phi) };
		return { u, edges: [sub(centre, scale(across, half)), add(centre, scale(across, half))] };
	});
	return { rows, length };
}

// The plan with points added along its sides so no piece is longer than 1/`pieces` of the whole
// (its own points, and so its corners, kept); unchanged when `pieces` is 0.
function subdivide(plan, pieces) {
	if (!pieces) return plan;
	let length = 0;
	for (let i = 1; i < plan.length; i++) length += Math.hypot(plan[i].x - plan[i - 1].x, plan[i].y - plan[i - 1].y);
	const step = length / pieces;
	if (!(step > 0)) return plan;
	const out = [plan[0]];
	for (let i = 1; i < plan.length; i++) {
		const [a, b] = [plan[i - 1], plan[i]];
		const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
		for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
	}
	return out;
}

// ---- the mesh

// The ribbon's rows as one mesh for the scene: flat `position` (x, y, z per vertex), `uv` (u along
// the ribbon 0..1, v across it, 1 at its second edge, where its marks' top is) and triangle `index`
// arrays, with its `length` in points and `radius`, how far its farthest vertex lies from the
// origin (for fitting the camera). Rows share vertices so the light runs smoothly over them, and
// each triangle faces its front (the printed side) the way the strip's first edge to second edge,
// turned a quarter about its length, points.
export function meshFromRows(rows, length) {
	const position = [];
	const uv = [];
	const index = [];
	let radius = 0;
	for (const { u, edges } of rows)
		edges.forEach((edge, v) => {
			position.push(edge.x, edge.y, edge.z);
			uv.push(u, v);
			radius = Math.max(radius, Math.hypot(edge.x, edge.y, edge.z));
		});
	for (let i = 0; i < rows.length - 1; i++) {
		const [a, b, c, d] = [2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1];
		index.push(a, b, c, a, c, d);
	}
	return { position, uv, index, length, radius };
}
