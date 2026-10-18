// The lens blur's iris: pure maths shared by the component and its Handle.

// How far from the iris's centre its edge lies, as a fraction of `radius`, in the direction `theta`
// (radians). A circle is 1 everywhere; a polygon reaches its corners at 1 and dips to cos(π/n) at the
// middle of its sides; `curvature` blends the two. The component's fragment shader does the same sum.
export function irisScale(theta, blades, curvature = 0, rotation = 0) {
	if (blades < 3) return 1;
	const sector = (2 * Math.PI) / blades;
	const local = positiveMod(theta - (rotation * Math.PI) / 180, sector) - sector / 2;
	const polygon = Math.cos(Math.PI / blades) / Math.cos(local);
	return polygon + (1 - polygon) * Math.min(1, Math.max(0, curvature));
}

const positiveMod = (a, n) => ((a % n) + n) % n;

// Dragging the iris dot moves the point at `rotation` on the rim by (dx, dy): the new distance from
// the centre is the radius, and a polygon's dot also turns the iris with it. A wired field is left alone.
export function irisDrag({ radius, blades, rotation }, dx, dy, wired = []) {
	const angle = (rotation * Math.PI) / 180;
	const [px, py] = [radius * Math.cos(angle) + dx, radius * Math.sin(angle) + dy];
	const out = {};
	if (!wired.includes("radius")) out.radius = Math.hypot(px, py);
	if (blades >= 3 && !wired.includes("rotation") && Math.hypot(px, py) > 0.5) out.rotation = (Math.atan2(py, px) * 180) / Math.PI;
	return out;
}

// The outline of the iris as an SVG path centred on the origin, sampled around the rim.
export function irisPath(radius, blades, curvature, rotation) {
	const steps = blades >= 3 ? 96 : 48;
	const points = Array.from({ length: steps }, (_, i) => {
		const theta = (i / steps) * 2 * Math.PI;
		const reach = radius * irisScale(theta, blades, curvature, rotation);
		return `${i ? "L" : "M"}${(reach * Math.cos(theta)).toFixed(2)} ${(reach * Math.sin(theta)).toFixed(2)}`;
	});
	return `${points.join("")}Z`;
}

// The lens's origin, the focal point the blur grows away from, in the marks' own coordinates: the
// middle of the area unless `originX`/`originY` say otherwise.
export const originOf = ({ originX, originY, width, height }) => ({ x: originX ?? width / 2, y: originY ?? height / 2 });

// Dragging the iris moves the origin with it. A wired field is left alone.
export function originDrag(values, dx, dy, wired = []) {
	const { x, y } = originOf(values);
	return Object.fromEntries([["originX", x + dx], ["originY", y + dy]].filter(([key]) => !wired.includes(key)));
}

// How blurred a point is, as a fraction of `radius`: nothing at the origin, growing to the full
// radius `focus` away. With no `focus` the whole area is blurred alike. The fragment does the same sum.
export const blurAt = (distance, focus) => (focus > 0 ? Math.min(1, Math.max(0, distance / focus)) : 1);

// The focus dot sits on the line from the origin toward the middle of the area (up, when the origin
// is the middle), `focus` away, held inside the area so it can always be reached. Dragging it sets
// `focus` to the pointer's distance from the origin. A wired focus is left alone.
const MARGIN = 8;
export function focusDot(values) {
	const { x, y } = originOf(values);
	const [mx, my] = [values.width / 2 - x, values.height / 2 - y];
	const length = Math.hypot(mx, my);
	const [ux, uy] = length > 1 ? [mx / length, my / length] : [0, -1];
	const focus = Math.max(0, values.focus);
	return {
		x: Math.min(values.width - MARGIN, Math.max(MARGIN, x + ux * focus)),
		y: Math.min(values.height - MARGIN, Math.max(MARGIN, y + uy * focus)),
	};
}

export function focusDrag(values, dx, dy, wired = []) {
	if (wired.includes("focus")) return {};
	const origin = originOf(values);
	const dot = focusDot(values);
	return { focus: Math.hypot(dot.x + dx - origin.x, dot.y + dy - origin.y) };
}

// The radius that puts the iris's edge at `point`, a point in the marks' coordinates: its distance
// from the origin, undone by how far this iris reaches in that direction. A wired radius is left alone.
export function radiusDrag(values, point, wired = []) {
	if (wired.includes("radius")) return {};
	const origin = originOf(values);
	const [dx, dy] = [point.x - origin.x, point.y - origin.y];
	const reach = irisScale(Math.atan2(dy, dx), values.blades, values.curvature, values.rotation);
	return { radius: Math.hypot(dx, dy) / reach };
}
