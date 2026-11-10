// Woodgreen intersect system: every shape is built on a 25-unit grid with 3:4 diagonals
// (100 across, 75 down), so arms, roofs and heart lobes share the same lines and any
// overlap between them lands on clean vertices — no slivers.

export const C = {
	dk: "#0f4a31", // forest
	gr: "#00802b", // green
	md: "#5db024", // leaf
	lt: "#87bc40", // lime
	ol: "#3a633b", // olive
	cream: "#edf4c8",
	pale: "#dcf6d7",
	paper: "#f6f5ee",
	ink: "#0b2e1f",
	pink: "#ff6c74",
	sand: "#e8d7ab",
};

const r2 = (n) => Math.round(n * 1000) / 1000;
export const poly = (pts) => "M" + pts.map(([x, y]) => `${r2(x)} ${r2(y)}`).join("L") + "Z";
export const circle = (cx, cy, r) =>
	`M${r2(cx - r)} ${r2(cy)}A${r2(r)} ${r2(r)} 0 1 0 ${r2(cx + r)} ${r2(cy)}A${r2(r)} ${r2(r)} 0 1 0 ${r2(cx - r)} ${r2(cy)}Z`;
export const rect = (x, y, w, h) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);

// A Person: bar at y = by, 400s wide; arms drop 75s over 100s to the torso (200s wide),
// torso runs to by + 300s; head (r 75s) sits on the bar.
export const bodyPts = (cx, by, s = 1) => [
	[cx - 200 * s, by], [cx + 200 * s, by], [cx + 100 * s, by + 75 * s],
	[cx + 100 * s, by + 300 * s], [cx - 100 * s, by + 300 * s], [cx - 100 * s, by + 75 * s],
];
export const body = (cx, by, s = 1) => poly(bodyPts(cx, by, s));
export const head = (cx, by, s = 1) => circle(cx, by - 75 * s, 75 * s);
export const person = (cx, by, s = 1) => body(cx, by, s) + head(cx, by, s);

// A House that fits exactly inside a Person's body: walls on the torso, eaves at the armpits,
// peak touching the bar.
export const housePts = (cx, by, s = 1) => [
	[cx - 100 * s, by + 300 * s], [cx - 100 * s, by + 75 * s], [cx, by],
	[cx + 100 * s, by + 75 * s], [cx + 100 * s, by + 300 * s],
];
export const house = (cx, by, s = 1) => poly(housePts(cx, by, s));
// The two dark wings left when a House sits in a Person.
export const wings = (cx, by, s = 1) =>
	poly([[cx - 200 * s, by], [cx, by], [cx - 100 * s, by + 75 * s]]) + poly([[cx, by], [cx + 200 * s, by], [cx + 100 * s, by + 75 * s]]);

// A Heart the width of a Person's bar: lobe peaks at cx ± 100s on y = by, notch and outer
// points at by + 75s, tip at by + 225s. Its edges are parallel to the arms.
export const heartPts = (cx, by, s = 1) => [
	[cx - 200 * s, by + 75 * s], [cx - 100 * s, by], [cx, by + 75 * s], [cx + 100 * s, by],
	[cx + 200 * s, by + 75 * s], [cx, by + 225 * s],
];
export const heart = (cx, by, s = 1) => poly(heartPts(cx, by, s));

// A Door: 75s × 100s, standing on y = bottom.
export const door = (cx, bottom, s = 1) => rect(cx - 37.5 * s, bottom - 100 * s, 75 * s, 100 * s);

// The roof triangle and the notch between two touching people are the same shape.
export const roof = (cx, by, s = 1) => poly([[cx - 100 * s, by + 75 * s], [cx, by], [cx + 100 * s, by + 75 * s]]);
export const vee = (cx, by, s = 1) => poly([[cx - 100 * s, by], [cx + 100 * s, by], [cx, by + 75 * s]]);

// A quarter-turned "door arch": a torso with a round top, for the alt (speech/arch) shapes.
export const arch = (x, y, w, h) => {
	const r = w / 2;
	return `M${r2(x)} ${r2(y + h)}V${r2(y + r)}A${r2(r)} ${r2(r)} 0 0 1 ${r2(x + w)} ${r2(y + r)}V${r2(y + h)}Z`;
};
// A circle wedge (pie slice) from angle a0 to a1 (degrees, 0 = up, clockwise).
export const wedge = (cx, cy, r, a0, a1) => {
	const p = (a) => [cx + r * Math.sin((a * Math.PI) / 180), cy - r * Math.cos((a * Math.PI) / 180)];
	const [x0, y0] = p(a0), [x1, y1] = p(a1);
	const large = (a1 - a0 + 360) % 360 > 180 ? 1 : 0;
	return `M${r2(cx)} ${r2(cy)}L${r2(x0)} ${r2(y0)}A${r2(r)} ${r2(r)} 0 ${large} 1 ${r2(x1)} ${r2(y1)}Z`;
};

// The same shapes drawn at scale k about an origin (ox, oy), for placing marks in layouts.
export const G = (k = 1, ox = 0, oy = 0) => {
	const X = (x) => ox + x * k, Y = (y) => oy + y * k;
	return {
		person: (cx, by, s = 1) => person(X(cx), Y(by), s * k),
		body: (cx, by, s = 1) => body(X(cx), Y(by), s * k),
		head: (cx, by, s = 1) => head(X(cx), Y(by), s * k),
		house: (cx, by, s = 1) => house(X(cx), Y(by), s * k),
		heart: (cx, by, s = 1) => heart(X(cx), Y(by), s * k),
		door: (cx, bottom, s = 1) => door(X(cx), Y(bottom), s * k),
		wings: (cx, by, s = 1) => wings(X(cx), Y(by), s * k),
		circle: (cx, cy, r) => circle(X(cx), Y(cy), r * k),
		poly: (pts) => poly(pts.map(([x, y]) => [X(x), Y(y)])),
		rect: (x, y, w, h) => rect(X(x), Y(y), w * k, h * k),
		arch: (x, y, w, h) => arch(X(x), Y(y), w * k, h * k),
		wedge: (cx, cy, r, a0, a1) => wedge(X(cx), Y(cy), r * k, a0, a1),
	};
};
// The logo mark: two people meeting at the bar, a door between. 800 × 525 units at k = 1,
// with (x, y) its top-left.
export const logo = (x, y, width) => {
	const g = G(width / 800, x, y - 100 * (width / 800));
	return g.person(200, 325) + g.person(600, 325) + g.door(400, 625);
};

// The door-shaped gap left between two people standing 300s apart (cx is the gap's centre):
// 100s wide, its roof the two crossing arms, from by + 37.5s to the floor at by + 300s.
export const gap = (cx, by, s = 1) => poly([
	[cx - 50 * s, by + 75 * s], [cx, by + 37.5 * s], [cx + 50 * s, by + 75 * s],
	[cx + 50 * s, by + 300 * s], [cx - 50 * s, by + 300 * s],
]);
// The overlap of those two people's bars: a small down-pointing "transom".
export const transom = (cx, by, s = 1) => poly([[cx - 50 * s, by], [cx + 50 * s, by], [cx, by + 37.5 * s]]);
export const Gx = (k = 1, ox = 0, oy = 0) => ({
	...G(k, ox, oy),
	gap: (cx, by, s = 1) => gap(ox + cx * k, oy + by * k, s * k),
	transom: (cx, by, s = 1) => transom(ox + cx * k, oy + by * k, s * k),
});
