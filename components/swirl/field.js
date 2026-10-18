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

// Cells on a `spacing` grid centred in the area, 18 points clear of each edge. In 3D with depth,
// `layers` copies of the grid spread from -depth/2 to depth/2 on z; otherwise one, at z = 0.
export function cells({ width, height, spacing, mode, depth, layers }) {
	spacing = Math.max(1, spacing);
	const columns = Math.max(1, Math.floor((width - 36) / spacing));
	const rows = Math.max(1, Math.floor((height - 36) / spacing));
	const offsetX = (width - (columns - 1) * spacing) / 2;
	const offsetY = (height - (rows - 1) * spacing) / 2;
	const count = mode === "swirl3d" && depth > 0 ? Math.max(1, Math.round(layers)) : 1;
	const out = [];
	for (let layer = 0; layer < count; layer++) {
		const z = count > 1 ? (layer / (count - 1) - 0.5) * depth : 0;
		for (let row = 0; row < rows; row++)
			for (let col = 0; col < columns; col++) out.push({ x: offsetX + col * spacing, y: offsetY + row * spacing, z, index: out.length });
	}
	return out;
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
