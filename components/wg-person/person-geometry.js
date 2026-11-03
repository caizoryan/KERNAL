// wg-person's geometry, shared by its Transform and its Display. `figure` lays the person out:
// the torso, each arm's points (see `arm`) and the head. `draw` turns that into path data.

// The person laid out, every field read as the Transform receives it.
export function figure(data) {
	const torso = { x: data.leftReach, y: 0, width: data.torsoWidth, height: data.height };
	const torsoCentre = torso.x + torso.width / 2;
	const head = data.head === "yes" ? { x: torsoCentre + data.headOffset, y: -data.headGap - data.headRadius, r: Math.max(0, data.headRadius) } : null;
	return { torso, torsoCentre, head, left: arm(data, "left", torso.x, -1), right: arm(data, "right", torso.x + torso.width, 1) };
}

// The outline `body`, and `d`: the body with the head's circle.
export function draw(data) {
	const shape = figure(data);
	const body = outline(corners(shape), data.handRadius);
	const head = shape.head && shape.head.r > 0 ? circle(shape.head.x, shape.head.y, shape.head.r) : "";
	return { ...shape, d: body + head, body };
}

// The outline's corners clockwise from the left hand, hands marked, a curved underside carrying
// its control point.
function corners({ torso, left, right }) {
	const bottom = torso.y + torso.height;
	return dedupe([
		{ ...left.handTop, hand: true },
		...shoulderLine(left, right),
		{ ...right.handTop, hand: true },
		{ ...right.handBottom, hand: true },
		{ ...right.armpit, control: right.control },
		{ x: right.armpit.x, y: bottom },
		{ x: left.armpit.x, y: bottom },
		left.armpit,
		{ ...left.handBottom, hand: true, control: left.control },
	]);
}

// One arm's points. It is laid out level, along `along` from its armpit with `down` below it, then
// both are turned by its angle; `facing` is -1 for the left arm, 1 for the right. `depth` is the
// armpit as drawn (kept within the torso). The underside runs from `handBottom` to `armpit`:
// `middle` is its middle when straight, and `inner` the corner a curve of 1 pulls it towards.
function arm(data, side, edge, facing) {
	const reach = Math.max(0, data[`${side}Reach`]);
	const stub = Math.max(0, data[`${side}Stub`]);
	const depth = clamp(data[`${side}Armpit`], 0, Math.max(0, data.height));
	const curve = clamp(data[`${side}Curve`], -1, 1);
	const angle = (clamp(data[`${side}Angle`], -90, 90) * Math.PI) / 180;
	const along = { x: facing * Math.cos(angle), y: -Math.sin(angle) };
	const down = { x: facing * Math.sin(angle), y: Math.cos(angle) };
	const armpit = { x: edge, y: depth };
	const at = (out, below) => ({ x: armpit.x + along.x * out + down.x * below, y: armpit.y + along.y * out + down.y * below });
	const root = at(0, -depth);
	const handBottom = at(reach, stub - depth);
	const middle = at(reach / 2, (stub - depth) / 2);
	const inner = at(0, stub - depth);
	const corner = curve > 0 ? inner : at(reach, 0);
	return {
		facing,
		root,
		along,
		down,
		reach,
		depth,
		armpit,
		middle,
		inner,
		handTop: at(reach, -depth),
		handBottom,
		control: curve === 0 ? undefined : { x: middle.x + (corner.x - middle.x) * Math.abs(curve), y: middle.y + (corner.y - middle.y) * Math.abs(curve) },
	};
}

// Where each arm's top edge crosses the shoulder line (no further out than its hand). Arms raised
// until those crossings pass each other meet in one point instead, while it lies on both arms.
function shoulderLine(left, right) {
	const cut = ({ root, along, reach }) => {
		const t = Math.abs(along.y) < 1e-9 ? 0 : Math.min(-root.y / along.y, reach);
		return { x: root.x + along.x * t, y: root.y + along.y * t };
	};
	const a = cut(left);
	const b = cut(right);
	if (a.x <= b.x) return [a, b];
	const cross = left.along.x * right.along.y - left.along.y * right.along.x;
	if (Math.abs(cross) < 1e-9) return [];
	const dx = right.root.x - left.root.x;
	const dy = right.root.y - left.root.y;
	const s = (dx * right.along.y - dy * right.along.x) / cross;
	const t = (dx * left.along.y - dy * left.along.x) / cross;
	if (s > left.reach || t > right.reach) return [];
	return [{ x: left.root.x + left.along.x * s, y: left.root.y + left.along.y * s }];
}

// Drops corners that repeat the one before (a stub of 0, an armpit at the torso's foot), keeping
// the first's incoming control and either's hand mark.
function dedupe(points) {
	const same = (p, q) => Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9;
	const kept = [];
	for (const p of points) {
		const last = kept.at(-1);
		if (last && same(last, p)) last.hand ||= p.hand;
		else kept.push({ ...p });
	}
	if (kept.length > 1 && same(kept.at(-1), kept[0])) {
		const last = kept.pop();
		kept[0] = { ...kept[0], hand: kept[0].hand || last.hand, control: last.control };
	}
	return kept;
}

// A closed path through the corners, each hand cut by an arc of `radius` tangent to both its sides.
// A corner's `control` makes the side arriving at it a quadratic curve. The cut is kept to half of
// either side (for a curve, half of the way to its control point), so a short side gets a smaller
// arc; a curve then starts from the arc's end, still aimed at its control point, so it stays smooth.
function outline(points, radius) {
	const at = (i) => points[(i + points.length) % points.length];
	const turns = points.map((p, i) => {
		if (!p.hand || !(radius > 0)) return null;
		const a = unit(p.control ?? at(i - 1), p);
		const b = unit(at(i + 1).control ?? at(i + 1), p);
		if (!(a.length > 1e-9 && b.length > 1e-9)) return null;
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
		if (i === points.length && !turn && !p.control) break;
		const end = turn ? turn.from : p;
		d += p.control ? `Q${n(p.control.x)} ${n(p.control.y)} ${n(end.x)} ${n(end.y)}` : `L${n(end.x)} ${n(end.y)}`;
		if (turn) d += `A${n(turn.r)} ${n(turn.r)} 0 0 ${turn.sweep} ${n(turn.to.x)} ${n(turn.to.y)}`;
	}
	return `${d}Z`;
}

const circle = (x, y, r) => `M${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x - r)} ${n(y)}Z`;
const unit = (to, from) => {
	const length = Math.hypot(to.x - from.x, to.y - from.y);
	const safe = length || 1;
	return { x: (to.x - from.x) / safe, y: (to.y - from.y) / safe, length };
};
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const n = (value) => Math.round(value * 100) / 100 || 0;
