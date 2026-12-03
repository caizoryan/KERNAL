// The lens blur's iris and focus: pure maths the component's fragment shader mirrors.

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

// The lens's origin, the focal point the blur grows away from, in the marks' own coordinates: the
// middle of the area unless `originX`/`originY` say otherwise.
export const originOf = ({ originX, originY, width, height }) => ({ x: originX ?? width / 2, y: originY ?? height / 2 });

// How blurred a point is, as a fraction of `radius`: nothing at the origin, growing to the full
// radius `focus` away. With no `focus` the whole area is blurred alike. The fragment does the same sum.
export const blurAt = (distance, focus) => (focus > 0 ? Math.min(1, Math.max(0, distance / focus)) : 1);
