// A person with their arms out, as one closed outline `d` to wire into a path. The arms run along
// y = 0 from one hand at 0 to the other at `span`. From each hand an arm's underside falls to a
// shoulder, and the torso drops from the shoulders to `height`. Both hands are rounded by
// `handRadius`. To stand people side by side, wire their paths into `columns`.
//
// The torso is centred, `torsoWidth` wide. A `seed` with jitter moves it by up to
// `positionJitter`, its width by up to `torsoJitter` and its shoulders by up to `shoulderJitter`,
// so one seed is one variation. The torso is kept between the hands.

export const id = "wg-person";
export const icon = "./icons/wg-person.svg";

export const schema = {
	span: { kind: "number", default: 335, min: 0 },
	torsoWidth: { kind: "number", default: 140, min: 0 },
	shoulders: { kind: "number", default: 63 },
	height: { kind: "number", default: 194 },
	handRadius: { kind: "number", default: 2, min: 0 },
	seed: { kind: "number", default: 0, step: 1, group: "variation" },
	positionJitter: { kind: "number", default: 0, min: 0, group: "variation" },
	torsoJitter: { kind: "number", default: 0, min: 0, group: "variation" },
	shoulderJitter: { kind: "number", default: 0, min: 0, group: "variation" },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { d: { kind: "string" }, torso: { kind: "object" } };

export function transform(props) {
	const torso = layout(props);
	return { d: outline(corners(torso, props.span), props.handRadius), torso };
}

// The torso's box, from the shoulders down to `height`.
export function layout({ span, torsoWidth, shoulders, height, seed, positionJitter, torsoJitter, shoulderJitter }) {
	const random = mulberry32(Math.round(seed));
	const jitter = (amount) => (random() * 2 - 1) * amount;
	const w = clamp(torsoWidth + jitter(torsoJitter), 1, span);
	const centre = clamp(span / 2 + jitter(positionJitter), w / 2, span - w / 2);
	const top = Math.min(shoulders + jitter(shoulderJitter), height);
	return { x: centre - w / 2, y: top, width: w, height: height - top };
}

// The outline's corners in order, hands marked.
function corners(torso, span) {
	const bottom = torso.y + torso.height;
	const right = torso.x + torso.width;
	return [
		{ x: 0, y: 0, hand: true },
		{ x: torso.x, y: torso.y },
		{ x: torso.x, y: bottom },
		{ x: right, y: bottom },
		{ x: right, y: torso.y },
		{ x: span, y: 0, hand: true },
	];
}

// A closed path through the corners, each hand cut by an arc of `radius` tangent to both its sides.
// The cut is kept to half of either side, so a short side gets a smaller arc.
function outline(points, radius) {
	const at = (i) => points[(i + points.length) % points.length];
	const turns = points.map((p, i) => {
		if (!p.hand || !(radius > 0)) return null;
		const a = unit(at(i - 1), p);
		const b = unit(at(i + 1), p);
		const angle = Math.acos(clamp(a.x * b.x + a.y * b.y, -1, 1));
		if (!(angle > 1e-6 && angle < Math.PI - 1e-6)) return null;
		const cut = Math.min(radius / Math.tan(angle / 2), a.length / 2, b.length / 2);
		return {
			from: { x: p.x + a.x * cut, y: p.y + a.y * cut },
			to: { x: p.x + b.x * cut, y: p.y + b.y * cut },
			r: cut * Math.tan(angle / 2),
			sweep: a.x * b.y - a.y * b.x < 0 ? 1 : 0,
		};
	});
	const start = turns[0]?.to ?? points[0];
	let d = `M${n(start.x)} ${n(start.y)}`;
	for (let i = 1; i <= points.length; i++) {
		const turn = turns[i % points.length];
		const p = at(i);
		if (turn) d += `L${n(turn.from.x)} ${n(turn.from.y)}A${n(turn.r)} ${n(turn.r)} 0 0 ${turn.sweep} ${n(turn.to.x)} ${n(turn.to.y)}`;
		else if (i < points.length) d += `L${n(p.x)} ${n(p.y)}`;
	}
	return `${d}Z`;
}

const unit = (to, from) => {
	const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	return { x: (to.x - from.x) / length, y: (to.y - from.y) / length, length };
};
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const n = (value) => Math.round(value * 100) / 100;

function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
