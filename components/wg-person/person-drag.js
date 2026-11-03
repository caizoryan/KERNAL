// The dots wg-person's Display draws on the person, and what dragging each sets. Pure, so the
// maths is tested without a DOM. A dot is `{ key, side, at, fields, drag }`: `at` is where it sits
// in the person's points, `fields` what it may edit, and `drag(data, point)` the fields it sets
// when dropped at `point`. Lengths and angles are kept to whole numbers, curves to hundredths.
import { figure } from "./person-geometry.js";

const SIDES = ["left", "right"];

export function dots(data) {
	const shape = figure(data);
	const arms = SIDES.flatMap((side) => {
		const arm = shape[side];
		const name = (field) => `${side}${field}`;
		const bend = arm.control ?? arm.middle;
		return [
			{ key: `${side}-armpit`, side, at: arm.armpit, fields: [name("Armpit")], drag: (data, point) => ({ [name("Armpit")]: whole(clamp(point.y, 0, Math.max(0, data.height))) }) },
			{ key: `${side}-curve`, side, at: { x: (arm.middle.x + bend.x) / 2, y: (arm.middle.y + bend.y) / 2 }, fields: [name("Curve")], drag: (data, point) => curve(figure(data)[side], name("Curve"), point) },
			{ key: `${side}-stub`, side, at: arm.handBottom, fields: [name("Stub")], drag: (data, point) => stub(figure(data)[side], name("Stub"), point) },
			{ key: `${side}-hand`, side, at: arm.handTop, fields: [name("Reach"), name("Angle")], drag: (data, point) => hand(figure(data)[side], side, point) },
		];
	});
	const { torso, head } = shape;
	const foot = {
		key: "foot",
		at: { x: torso.x + torso.width, y: torso.y + torso.height },
		fields: ["torsoWidth", "height"],
		drag: (data, point) => ({ torsoWidth: whole(Math.max(0, point.x - figure(data).torso.x)), height: whole(Math.max(0, point.y)) }),
	};
	if (!head) return [...arms, foot];
	return [
		...arms,
		foot,
		{ key: "head-size", at: { x: head.x + head.r, y: head.y }, fields: ["headRadius", "headGap"], drag: (data, point) => headSize(figure(data).head, point) },
		{
			key: "head",
			at: { x: head.x, y: head.y },
			fields: ["headOffset", "headGap"],
			drag: (data, point) => ({ headOffset: whole(point.x - figure(data).torsoCentre), headGap: whole(-point.y - data.headRadius) }),
		},
	];
}

// The fields with every arm field copied to the other arm, for an edit that holds Alt.
export function mirror(fields) {
	const mirrored = { ...fields };
	for (const [field, value] of Object.entries(fields)) {
		const side = SIDES.find((side) => field.startsWith(side));
		if (side) mirrored[`${SIDES.find((other) => other !== side)}${field.slice(side.length)}`] = value;
	}
	return mirrored;
}

// The fields that trade each left arm field for its right one, as ⇧H does. A pair with either
// side wired is left out (a wired field would not show the edit), as is a pair already equal.
export function swap(data, wired = []) {
	const fields = {};
	for (const field of Object.keys(data)) {
		if (!field.startsWith("left")) continue;
		const other = `right${field.slice("left".length)}`;
		if (!(other in data) || wired.includes(field) || wired.includes(other) || data[field] === data[other]) continue;
		fields[field] = data[other];
		fields[other] = data[field];
	}
	return fields;
}

// The hand's top corner sits `reach` along the arm and `depth` above it, so its distance from the
// armpit gives reach, and its direction, less the slant that depth adds, gives the angle.
function hand(arm, side, point) {
	const dx = point.x - arm.armpit.x;
	const dy = point.y - arm.armpit.y;
	const reach = Math.sqrt(Math.max(0, dx * dx + dy * dy - arm.depth * arm.depth));
	const angle = Math.atan2(-dy, arm.facing * dx) - Math.atan2(arm.depth, reach);
	return { [`${side}Reach`]: whole(reach), [`${side}Angle`]: whole(clamp((angle * 180) / Math.PI, -90, 90)) };
}

// How far below the hand's top corner, across the arm, the point is.
function stub(arm, field, point) {
	const below = (point.x - arm.handTop.x) * arm.down.x + (point.y - arm.handTop.y) * arm.down.y;
	return { [field]: whole(Math.max(0, below)) };
}

// The underside's middle moves halfway to its control point, which a curve of 1 puts on the inner
// corner (-1 on the opposite one), so twice the point's share of the way there is the curve.
function curve(arm, field, point) {
	const towards = { x: arm.inner.x - arm.middle.x, y: arm.inner.y - arm.middle.y };
	const length = towards.x * towards.x + towards.y * towards.y;
	if (!(length > 1e-9)) return {};
	const share = ((point.x - arm.middle.x) * towards.x + (point.y - arm.middle.y) * towards.y) / length;
	return { [field]: Math.round(clamp(2 * share, -1, 1) * 100) / 100 };
}

// The head grows from its centre, so its gap shrinks as its radius grows.
function headSize(head, point) {
	const r = whole(Math.hypot(point.x - head.x, point.y - head.y));
	return { headRadius: r, headGap: whole(-head.y - r) };
}

const whole = (value) => Math.round(value) || 0;
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
