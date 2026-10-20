// The swirl's maths, pure: the grid of cells, the wave field that turns each one, and the 3D camera.
// Ported from wilson-tool/swirl (`app.js`'s render loop and `projection.js`); the equations are
// kept as they were so the marks match. Lengths are in points, angles in degrees unless named
// otherwise, and `phase` is the wave's progress in radians (`time × speed × 2`).

const radians = (degrees) => (degrees * Math.PI) / 180;

export const MODES = ["ripple", "swirl", "flow", "swirl3d"];
export const CONTENTS = ["lines", "words", "shape"];

// Camera angles the orbit drag keeps within, as the original's sliders did.
export const CAMERA_LIMITS = { min: -75, max: 175 };

// The original's shape (its shape.svg): a 93 × 100 slanted bar, as six vertices.
export const SHAPE = {
	width: 93,
	height: 100,
	vertices: [
		[22.4421, 3.87822],
		[3.88406, -0.00100528],
		[0.000624639, 18.5772],
		[70.5441, 95.7682],
		[89.1022, 99.6474],
		[92.9861, 81.0672],
	],
};

// Cells on a `spacing` grid centred in the area, 18 points clear of each edge, spread from the
// spacing origin by `spacingDiff` (see spread). In 3D with depth, `layers` copies of the grid spread
// from -depth/2 to depth/2 on z; otherwise one, at z = 0.
export function cells({ width, height, spacing, mode, depth, layers, ...values }) {
	spacing = Math.max(1, spacing);
	const columns = Math.max(1, Math.floor((width - 36) / spacing));
	const rows = Math.max(1, Math.floor((height - 36) / spacing));
	const offsetX = (width - (columns - 1) * spacing) / 2;
	const offsetY = (height - (rows - 1) * spacing) / 2;
	const box = { left: offsetX, top: offsetY, right: offsetX + (columns - 1) * spacing, bottom: offsetY + (rows - 1) * spacing };
	const count = mode === "swirl3d" && depth > 0 ? Math.max(1, Math.round(layers)) : 1;
	const out = [];
	for (let layer = 0; layer < count; layer++) {
		const z = count > 1 ? (layer / (count - 1) - 0.5) * depth : 0;
		for (let row = 0; row < rows; row++)
			for (let col = 0; col < columns; col++) out.push({ ...spread(offsetX + col * spacing, offsetY + row * spacing, { width, height, box, ...values }), z, index: out.length });
	}
	return out;
}

// Where the spacing spreads from, in the area's points: `spacingOriginX/Y` as fractions of the area,
// or, unset, the wave's origin.
export function spacingOrigin({ width, height, spacingOriginX, spacingOriginY, originX = 0.5, originY = 0.5 }) {
	const x = Number.isFinite(spacingOriginX) ? spacingOriginX : originX;
	const y = Number.isFinite(spacingOriginY) ? spacingOriginY : originY;
	return { x: x * width, y: y * height };
}

// A grid point moved along the line from the spacing origin: `d` from it becomes R·(d/R)^p, R being
// how far that line runs until it leaves the grid (`box`, the outer rows and columns; the area when
// not given) and p = 2^spacingDiff. Above 0, cells near the origin draw together and the spacing
// grows the farther out they are; below 0, the spacing is widest at the origin and closes up farther
// out. At 0 the grid is even. The origin and the grid's edge stay put, so the glyphs still fill the
// area; nothing crosses another cell or leaves the area, and the order and count of cells never
// change. The origin may sit outside the grid (in its margin, or wired past 0 to 1).
export function spread(x, y, { width, height, spacingDiff = 0, box = { left: 0, top: 0, right: width, bottom: height }, ...values }) {
	const diff = Math.max(-3, Math.min(3, Number(spacingDiff) || 0));
	if (diff === 0) return { x, y };
	const origin = spacingOrigin({ width, height, ...values });
	const [dx, dy] = [x - origin.x, y - origin.y];
	const distance = Math.hypot(dx, dy);
	if (!(distance > 0)) return { x, y };
	const reach = toEdge(origin, dx / distance, dy / distance, box);
	if (!(reach >= distance)) return { x, y };
	const scale = (reach * (distance / reach) ** (2 ** diff)) / distance;
	return { x: origin.x + dx * scale, y: origin.y + dy * scale };
}

// How far a line from `origin` in direction (ux, uy) runs before it leaves `box` for good (from
// outside the box, past where it went in).
function toEdge(origin, ux, uy, { left, top, right, bottom }) {
	const exit = (u, from, low, high) => (u > 0 ? (high - from) / u : u < 0 ? (low - from) / u : Infinity);
	return Math.min(exit(ux, origin.x, left, right), exit(uy, origin.y, top, bottom));
}

// The 2D field at a cell: the direction its glyph points (radians) and its stroke weight.
export function field2D(cell, values, phase) {
	const dx = cell.x - values.originX * values.width;
	const dy = cell.y - values.originY * values.height;
	const strength = values.strength / 100;
	const base = radians(values.angle);
	const frequency = (Math.PI * 2) / values.wavelength;
	const wave = Math.sin(Math.hypot(dx, dy) * frequency - phase);
	let rotation;
	let modulation = wave;
	if (values.mode === "swirl") {
		// Directions are axial: the polar angle wraps seamlessly at ±π.
		rotation = base + Math.atan2(dy, dx) + Math.PI / 2 + wave * strength * 0.8;
	} else if (values.mode === "flow") {
		modulation = Math.sin(dx * frequency + dy * frequency * 0.45 - phase);
		rotation = base + strength * (modulation * 1.6 + Math.sin(dy * frequency * 0.5) * 0.5);
	} else {
		rotation = base + strength * (wave * 1.15 + Math.atan2(dy, Math.abs(dx) + 90) * 0.9);
	}
	return { rotation, weight: values.stroke + (values.difference * (modulation + 1)) / 2 };
}

// The 3D swirl at a point centred on the area: the glyph's axes `u` (along it) and `v` (across it)
// and its stroke weight. At z = 0 it is the 2D swirl.
export function field3D(point, values, phase) {
	const { width, height } = values;
	const dx = point.x - (values.originX - 0.5) * width;
	const dy = point.y - (values.originY - 0.5) * height;
	const radial = Math.hypot(dx, dy);
	const wave = Math.sin((Math.hypot(dx, dy, point.z) * Math.PI * 2) / values.wavelength - phase);
	const strength = values.strength / 100;
	const angle = radians(values.angle) + Math.atan2(dy, dx) + Math.PI / 2 + wave * strength * 0.8;
	// Lift the direction out of the XY plane away from the central depth layer.
	const tilt = strength * Math.atan2(point.z, radial + 90) + (values.depth > 0 ? point.z / (values.depth / 2) : 0) * wave * strength * 0.35;
	return {
		u: { x: Math.cos(angle) * Math.cos(tilt), y: Math.sin(angle) * Math.cos(tilt), z: Math.sin(tilt) },
		v: { x: -Math.sin(angle), y: Math.cos(angle), z: 0 },
		weight: values.stroke + (values.difference * (wave + 1)) / 2,
	};
}

// A perspective camera turned by yaw and pitch about the area's centre, looking from `cameraDistance`
// beyond the volume. `project` takes a point centred on the area to the area's points (null when
// behind the camera); `unprojectPlane` casts the area's (x, y) onto the z = 0 plane.
export function camera({ width, height, depth, cameraYaw, cameraPitch, cameraDistance }) {
	const yaw = radians(cameraYaw);
	const pitch = radians(cameraPitch);
	// Every cell stays in front of the camera, even at the closest distance.
	const focal = Math.hypot(width, height, depth) / 2 + cameraDistance;
	const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
	const rotate = (p) => {
		const x = p.x * cy + p.z * sy;
		const z = -p.x * sy + p.z * cy;
		return { x, y: p.y * cp - z * sp, z: p.y * sp + z * cp };
	};
	const unrotate = (p) => {
		const y = p.y * cp + p.z * sp;
		const z = -p.y * sp + p.z * cp;
		return { x: p.x * cy - z * sy, y, z: p.x * sy + z * cy };
	};
	return {
		rotate,
		project(p) {
			const turned = rotate(p);
			const denominator = focal - turned.z;
			if (denominator <= 1) return null;
			const scale = focal / denominator;
			return { x: width / 2 + turned.x * scale, y: height / 2 + turned.y * scale, scale, depth: turned.z };
		},
		unprojectPlane(x, y) {
			const start = unrotate({ x: 0, y: 0, z: focal });
			const direction = unrotate({ x: (x - width / 2) / focal, y: (y - height / 2) / focal, z: -1 });
			if (Math.abs(direction.z) < 1e-8) return null;
			const distance = -start.z / direction.z;
			if (distance <= 0) return null;
			return { x: start.x + direction.x * distance, y: start.y + direction.y * distance, z: 0 };
		},
	};
}

export const offset = (p, frame, u, v = 0) => ({
	x: p.x + frame.u.x * u + frame.v.x * v,
	y: p.y + frame.u.y * u + frame.v.y * v,
	z: p.z + frame.u.z * u + frame.v.z * v,
});

// Where the origin is drawn, in the area's points: projected onto the z = 0 plane in 3D.
export function originPoint(values) {
	const x = values.originX * values.width;
	const y = values.originY * values.height;
	if (values.mode !== "swirl3d") return { x, y };
	return camera(values).project({ x: x - values.width / 2, y: y - values.height / 2, z: 0 }) ?? { x, y };
}

// The origin under the area's point (x, y), as fractions of the area (clamped to it), or null when
// that point looks past the z = 0 plane.
export function originAt(values, x, y) {
	if (values.mode === "swirl3d") {
		const on = camera(values).unprojectPlane(x, y);
		if (!on) return null;
		x = on.x + values.width / 2;
		y = on.y + values.height / 2;
	}
	const clamp = (n) => Math.max(0, Math.min(1, n));
	return { originX: clamp(x / values.width), originY: clamp(y / values.height) };
}

// The camera after an orbit drag of (dx, dy) client pixels from `origin`: 0.35° per pixel, within
// limits, to a hundredth of a degree.
export function orbit(origin, dx, dy) {
	const clamp = (n) => Math.round(Math.max(CAMERA_LIMITS.min, Math.min(CAMERA_LIMITS.max, n)) * 100) / 100;
	return { cameraYaw: clamp(origin.cameraYaw + dx * 0.35), cameraPitch: clamp(origin.cameraPitch - dy * 0.35) };
}
