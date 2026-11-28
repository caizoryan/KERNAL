// The radial accordion's maths, pure: a fan. The flat sheet is a sector of a ring, `sweep` degrees
// round, from `inner` to `radius` points out from its apex, opening upwards, cut by `panels`
// radial creases into equal wedges. Folded, the creases pleat it like a hand fan: alternate
// creases rise out of the sheet's plane and sink below it by β, and the fan closes up round its
// apex until, at fold 1, every wedge stands in one plane, stacked.
//
// Space: x right, y up (the fan's middle crease), z towards the viewer. Crease k runs from the apex
// along d_k = (cos β_k · sin ψ_k, cos β_k · cos ψ_k, ±sin β_k), the sign alternating. A wedge
// α = sweep / panels wide keeps its angle between its creases, so
//   cos α = cos β_k cos β_{k+1} cos Δψ − sin β_k sin β_{k+1}   (β's taken unsigned)
// which settles Δψ, the angle the wedge opens round the apex. Each crease's fold f (from `fold`
// through the accordion's panelFolds, so `stagger` and `easing` mean what they do there: the fold
// travels from the last crease to the first) sets its lean so that a wedge between two creases
// leaning alike opens (1 − f) · α: cos β = cos(α/2) / cos((1 − f) · α/2). So the fan closes evenly
// as the fold grows, and at fold 1 (f = CLOSED) is open by 1% of its sweep, just short of shut.

import { CLOSED, panelFolds } from "../accordion/accordion-geometry.js";

const DEG = Math.PI / 180;
// A wedge is never wider than this, so its creases never lie in one line.
export const MAX_WEDGE = 170;
// The arc of a wedge is drawn in steps of at most this many degrees.
const STEP = 3;

// How many wedges: `panels`, but at least enough that none is wider than MAX_WEDGE.
export function panelCount({ sweep, panels }) {
	const s = clampSweep(sweep);
	return Math.max(1, Math.round(panels) || 1, Math.ceil(s / MAX_WEDGE));
}

const clampSweep = (sweep) => Math.min(360, Math.max(1, Number.isFinite(sweep) ? sweep : 180));
const radii = ({ inner = 0, radius }) => {
	const R = Math.max(1, radius);
	return { R, r0: Math.min(Math.max(0, inner), R * 0.99) };
};

// The flat sheet: its size and where its apex lies on it. The fan opens upwards, centred: its
// apex is `radius` below the sheet's top and halfway across.
export function sheetSize(p) {
	const { R } = radii(p);
	const half = (clampSweep(p.sweep) / 2) * DEG;
	const width = half >= Math.PI / 2 ? 2 * R : 2 * R * Math.sin(half);
	const height = R + Math.max(0, -R * Math.cos(half));
	return { width, height, apex: { x: width / 2, y: R } };
}

// The crease angles on the flat sheet, measured from straight up, clockwise: panels + 1 of them.
export function creaseAngles(p) {
	const n = panelCount(p);
	const s = clampSweep(p.sweep) * DEG;
	return Array.from({ length: n + 1 }, (_, k) => -s / 2 + (k * s) / n);
}

// Each crease's lean out of the sheet (radians, unsigned) for this fold.
export function creaseLeans(p) {
	const n = panelCount(p);
	const alpha = (clampSweep(p.sweep) / n) * DEG;
	return panelFolds(n + 1, p).map((f) => Math.acos(Math.min(1, Math.cos(alpha / 2) / Math.cos(((1 - f) * alpha) / 2))));
}

// How far round the apex each wedge opens (radians) between creases leaning by b0 and b1.
function opening(alpha, b0, b1) {
	const c = (Math.cos(alpha) + Math.sin(b0) * Math.sin(b1)) / (Math.cos(b0) * Math.cos(b1));
	return Math.acos(Math.min(1, Math.max(-1, c)));
}

// How far the fan opens round its apex (degrees): the sum of its wedges' openings. Flat, `sweep`.
export function spread(p) {
	const n = panelCount(p);
	const alpha = (clampSweep(p.sweep) / n) * DEG;
	const leans = creaseLeans(p);
	let total = 0;
	for (let i = 0; i < n; i++) total += opening(alpha, leans[i], leans[i + 1]);
	return total / DEG;
}

// The fold that opens the fan to `target` degrees: the inverse of `spread`, found by halving, as
// the spread only shrinks as the fold grows.
export function foldForSpread(p, target) {
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		if (spread({ ...p, fold: mid }) > target) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}

// The creases in space, unit vectors from the apex, the fan centred on y.
export function creaseDirections(p) {
	const n = panelCount(p);
	const alpha = (clampSweep(p.sweep) / n) * DEG;
	const leans = creaseLeans(p);
	const turns = [0];
	for (let i = 0; i < n; i++) turns.push(turns[i] + opening(alpha, leans[i], leans[i + 1]));
	const middle = turns[n] / 2;
	return turns.map((turn, k) => {
		const psi = turn - middle;
		const b = leans[k] * (k % 2 === 0 ? 1 : -1);
		return { x: Math.cos(b) * Math.sin(psi), y: Math.cos(b) * Math.cos(psi), z: Math.sin(b) };
	});
}

// Each wedge as { index, from, to, angle, mesh } where from and to are its creases' angles on the
// flat sheet and mesh its surface in space: { positions, uvs, index, outline } (flat arrays for
// three.js; uv (0, 0) the flat sheet's bottom left; outline the wedge's edge as one loop). The
// whole fan is centred on the origin by its box. `apex` is where its apex now stands.
export function foldWedges(p) {
	const { R, r0 } = radii(p);
	const n = panelCount(p);
	const angles = creaseAngles(p);
	const dirs = creaseDirections(p);
	const alpha = angles[1] - angles[0];
	const sheet = sheetSize(p);
	const steps = Math.max(2, Math.ceil(alpha / DEG / STEP));
	const wedges = [];
	for (let i = 0; i < n; i++) {
		const a = dirs[i];
		const b = dirs[i + 1];
		const positions = [];
		const uvs = [];
		for (let j = 0; j <= steps; j++) {
			const t = (j / steps) * alpha;
			// The point t round the wedge, on its plane: a's and b's weights for an angle t from a.
			const wa = Math.sin(alpha - t) / Math.sin(alpha);
			const wb = Math.sin(t) / Math.sin(alpha);
			const theta = angles[i] + t;
			for (const r of [r0, R]) {
				positions.push(r * (wa * a.x + wb * b.x), r * (wa * a.y + wb * b.y), r * (wa * a.z + wb * b.z));
				const sx = sheet.apex.x + r * Math.sin(theta);
				const sy = sheet.apex.y - r * Math.cos(theta);
				uvs.push(sx / sheet.width, 1 - sy / sheet.height);
			}
		}
		const index = [];
		for (let j = 0; j < steps; j++) {
			const q = j * 2; // inner j, outer j, inner j+1, outer j+1
			index.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
		}
		// The edge: out along one crease, round the rim, in along the other, back round the hole.
		const loop = [];
		for (let j = 0; j <= steps; j++) loop.push(j * 2 + 1);
		for (let j = steps; j >= 0; j--) loop.push(j * 2);
		const outline = loop.flatMap((v) => positions.slice(v * 3, v * 3 + 3));
		wedges.push({ index: i, from: angles[i], to: angles[i + 1], angle: alpha, mesh: { positions, uvs, index, outline } });
	}
	// Centre the fan by its box.
	const all = wedges.flatMap((w) => w.mesh.positions);
	const centre = [0, 1, 2].map((axis) => {
		const values = all.filter((_, k) => k % 3 === axis);
		return values.length ? (Math.min(...values) + Math.max(...values)) / 2 : 0;
	});
	for (const { mesh } of wedges)
		for (const list of [mesh.positions, mesh.outline]) for (let k = 0; k < list.length; k++) list[k] -= centre[k % 3];
	return Object.assign(wedges, { apex: { x: -centre[0], y: -centre[1], z: -centre[2] } });
}

// The marks laid out on the flat sheet. "panels" gives each wedge one set, repeating as the
// accordion's do: set i stands on wedge i upright (its top towards the rim), its origin at the top
// left of the wedge's box (as wide as the wedge's chord at the rim, `radius` tall, the apex at the
// bottom middle), clipped to the wedge. "sheet" lays every mark across the whole sheet as it comes.
export function layoutFan(sets, p) {
	if (p.layout === "sheet") return sets.flat(Infinity);
	const { R, r0 } = radii(p);
	const { apex } = sheetSize(p);
	const angles = creaseAngles(p);
	const alpha = angles[1] - angles[0];
	const steps = Math.max(2, Math.ceil(alpha / DEG / STEP));
	const width = 2 * R * Math.sin(Math.min(alpha, Math.PI) / 2);
	// The wedge upright, apex at (0, 0) and pointing up: its rim, then back round its hole.
	const arc = (r) => Array.from({ length: steps + 1 }, (_, j) => -alpha / 2 + (j / steps) * alpha).map((t) => ({ x: r * Math.sin(t), y: -r * Math.cos(t) }));
	const clip = [{ type: "polygon", points: [...arc(R), ...(r0 > 0 ? arc(r0).reverse() : [{ x: 0, y: 0 }])] }];
	const placed = [];
	for (let i = 0; i < angles.length - 1; i++) {
		const marks = sets.length ? sets[i % sets.length] : [];
		if (!marks.length) continue;
		placed.push({
			type: "group",
			x: apex.x,
			y: apex.y,
			rotation: ((angles[i] + alpha / 2) / DEG),
			clip,
			marks: [{ type: "group", x: -width / 2, y: -R, marks }],
		});
	}
	return placed;
}
