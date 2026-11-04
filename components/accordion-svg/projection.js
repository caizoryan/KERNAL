// accordion-svg's 3D maths, pure and DOM-free: a perspective camera aimed by yaw, pitch and zoom
// (the same camera as accordion's three.js scene), the panels projected into the frame, and the
// scene as plain 2D marks drawn back to front.
//
// Space is accordion-geometry.js's: x along the sheet, y up, z the zigzag's depth, centred on the
// origin. The frame is frameWidth × frameHeight points, y down.
//
// A panel's marks can't be projected exactly by a 2D transform (perspective isn't affine), so each
// panel is cut into `slices` vertical strips and each strip into two triangles. A triangle's affine
// transform is fixed by its three corners, so every corner lands exactly where it projects and
// neighbouring triangles agree along their shared edges: the picture bends a little inside a
// triangle (less with more slices) but never breaks apart. (Fitting a whole strip through three of
// its four corners left the fourth off, so strips stepped apart towards their bottoms.)

import { markBounds } from "../../core/handles.js";

export const FOV = 35;
const DEG = Math.PI / 180;
const NEAR = 1;
// Where the light comes from, as in accordion's scene.
const SUN = normalize({ x: -0.6, y: 0.8, z: 1 });
const OUTLINE = "#9a948a";

function normalize({ x, y, z }) {
	const length = Math.hypot(x, y, z) || 1;
	return { x: x / length, y: y / length, z: z / length };
}
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

// No background: transparent around the paper.
export const isNone = (value) => value == null || value === "" || value === "none" || value === "transparent";

// How far the camera sits at zoom 1: far enough that the flat sheet fits the frame across and up.
export function fitDistance({ length, height }, aspect) {
	const tan = Math.tan((FOV / 2) * DEG);
	return 1.15 * Math.max(length / 2 / (tan * aspect), height / 2 / tan);
}

// The camera for the node's fields: where it stands, its axes, and the frame it projects into.
export function camera({ yaw = 20, pitch = 15, zoom = 1, length, height, frameWidth, frameHeight }) {
	const aspect = frameWidth / frameHeight;
	const distance = fitDistance({ length, height }, aspect) / Math.max(zoom || 1, 1e-3);
	const p = Math.max(-89.9, Math.min(89.9, pitch)) * DEG;
	const y = yaw * DEG;
	const position = { x: distance * Math.cos(p) * Math.sin(y), y: distance * Math.sin(p), z: distance * Math.cos(p) * Math.cos(y) };
	// Looking at the origin: `back` points from the origin to the camera, as a camera's z axis does.
	const back = normalize(position);
	const right = normalize(cross({ x: 0, y: 1, z: 0 }, back));
	const up = cross(back, right);
	return { position, back, right, up, focal: 1 / Math.tan((FOV / 2) * DEG), aspect, width: frameWidth, height: frameHeight };
}

// A point in space onto the frame: { x, y } in points, and `depth`, its distance in front of the
// camera (null when it is behind the near plane).
export function project(cam, point) {
	const relative = sub(point, cam.position);
	const depth = -dot(relative, cam.back);
	if (depth < NEAR) return null;
	const nx = (dot(relative, cam.right) / depth) * (cam.focal / cam.aspect);
	const ny = (dot(relative, cam.up) / depth) * cam.focal;
	return { x: (cam.width / 2) * (1 + nx), y: (cam.height / 2) * (1 - ny), depth };
}

// The point in space on a panel at (u, v) on the flat sheet: u along the sheet, v down from its top.
export function onPanel(panel, height, u, v) {
	const along = panel.width ? (u - panel.start) / panel.width : 0;
	return {
		x: panel.from.x + along * (panel.to.x - panel.from.x),
		y: height / 2 - v,
		z: panel.from.z + along * (panel.to.z - panel.from.z),
	};
}

// Each panel as seen: its projected corners (top-left, top-right, bottom-right, bottom-left on the
// flat sheet), its depth, whether its front faces the camera and how much light that side catches.
// Far panels come first, so drawing in order paints the near ones over them. A panel partly
// behind the camera is left out.
export function faces(cam, panels, height) {
	const seen = [];
	for (const panel of panels) {
		const end = panel.start + panel.width;
		const corners = [
			[panel.start, 0],
			[end, 0],
			[end, height],
			[panel.start, height],
		].map(([u, v]) => project(cam, onPanel(panel, height, u, v)));
		if (corners.some((corner) => !corner)) continue;
		// The front's normal: along the panel × up, so a flat sheet faces +z.
		const along = { x: panel.to.x - panel.from.x, y: 0, z: panel.to.z - panel.from.z };
		const normal = normalize({ x: -along.z, y: 0, z: along.x });
		const centre = onPanel(panel, height, panel.start + panel.width / 2, height / 2);
		const front = dot(normal, sub(cam.position, centre)) > 0;
		const facing = front ? normal : { x: -normal.x, y: 0, z: -normal.z };
		const depth = corners.reduce((sum, corner) => sum + corner.depth, 0) / 4;
		seen.push({ panel, corners, depth, front, light: Math.max(0, dot(facing, SUN)) });
	}
	return seen.sort((a, b) => b.depth - a.depth);
}

// The affine transform [a, b, c, d, e, f] taking the three points `from` (on the flat sheet) to
// the three points `to` (in the frame), or null when `from` has no area.
export function triangleMatrix(from, to) {
	const [s0, s1, s2] = from;
	const [p0, p1, p2] = to;
	const [ux, uy, vx, vy] = [s1.x - s0.x, s1.y - s0.y, s2.x - s0.x, s2.y - s0.y];
	const det = ux * vy - vx * uy;
	if (!det) return null;
	// The inverse of the sheet's edge vectors, then the frame's edge vectors through it.
	const [ia, ib, ic, id] = [vy / det, -uy / det, -vx / det, ux / det];
	const [qx, qy, rx, ry] = [p1.x - p0.x, p1.y - p0.y, p2.x - p0.x, p2.y - p0.y];
	const a = qx * ia + rx * ib;
	const b = qy * ia + ry * ib;
	const c = qx * ic + rx * id;
	const d = qy * ic + ry * id;
	return [a, b, c, d, p0.x - a * s0.x - c * s0.y, p0.y - b * s0.x - d * s0.y];
}

// The triangle pushed out from its centre by `pad`, so neighbours overlap a hair and no
// antialiased seam shows between them.
function grown(points, pad) {
	const cx = (points[0].x + points[1].x + points[2].x) / 3;
	const cy = (points[0].y + points[1].y + points[2].y) / 3;
	return points.map(({ x, y }) => {
		const length = Math.hypot(x - cx, y - cy) || 1;
		return { x: x + ((x - cx) / length) * pad, y: y + ((y - cy) / length) * pad };
	});
}

// The strip of a panel between u0 and u1 on the sheet as two triangles, each { sheet, frame,
// matrix, clip }: its corners on the sheet and in the frame, the transform between them, and the
// clip (on the sheet) grown by half a frame point so neighbours overlap a hair.
export function stripTriangles(cam, panel, height, u0, u1) {
	// Top-left, top-right, bottom-right, bottom-left.
	const sheetCorners = [{ x: u0, y: 0 }, { x: u1, y: 0 }, { x: u1, y: height }, { x: u0, y: height }];
	const frameCorners = sheetCorners.map(({ x, y }) => project(cam, onPanel(panel, height, x, y)));
	if (frameCorners.some((corner) => !corner)) return [];
	// Frame points per sheet unit along the strip's top and right edges; the smaller sets the pad.
	const stretch = [[0, 1], [1, 2]].map(([i, j]) => Math.hypot(frameCorners[j].x - frameCorners[i].x, frameCorners[j].y - frameCorners[i].y) / Math.hypot(sheetCorners[j].x - sheetCorners[i].x, sheetCorners[j].y - sheetCorners[i].y));
	const pad = 0.5 / Math.max(1e-6, Math.min(...stretch));
	const triangles = [];
	for (const triangle of [[0, 1, 2], [0, 2, 3]]) {
		const sheet = triangle.map((i) => sheetCorners[i]);
		const frame = triangle.map((i) => frameCorners[i]);
		const matrix = triangleMatrix(sheet, frame);
		if (matrix) triangles.push({ sheet, frame, matrix, clip: grown(sheet, pad) });
	}
	return triangles;
}

const polygon = (corners, style) => ({ type: "polygon", points: corners.map(({ x, y }) => ({ x, y })), ...style });

// The whole scene as marks in the frame's points: the background (unless none), then each panel
// back to front, its side's colour, the marks on its front in strips, its shading and outline.
export function sceneMarks({ inputs, panels, sheet }) {
	const { height, frameWidth, frameHeight, paper = "white", back = "#e8e4dc", background, shadow, outline, slices = 16 } = inputs;
	const cam = camera(inputs);
	const strips = Math.max(1, Math.round(slices));
	const boxes = sheet.map((mark) => ({ mark, box: markBounds(mark) }));
	const marks = isNone(background) ? [] : [{ type: "rect", x: 0, y: 0, width: frameWidth, height: frameHeight, fill: background }];
	for (const face of faces(cam, panels, height)) {
		const { panel, corners, front, light } = face;
		marks.push(polygon(corners, { fill: front ? paper : back }));
		if (front) {
			const step = panel.width / strips;
			for (let k = 0; k < strips; k++) {
				const u0 = panel.start + k * step;
				const u1 = u0 + step;
				// Only the marks that reach this strip; a mark without a box (text measured late) always.
				const inside = boxes.filter(({ box }) => !box || (box.right >= u0 && box.left <= u1)).map(({ mark }) => mark);
				if (!inside.length) continue;
				for (const { matrix, clip } of stripTriangles(cam, panel, height, u0, u1)) {
					marks.push({ type: "group", matrix, clip: [{ type: "polygon", points: clip }], marks: inside });
				}
			}
		}
		if (shadow !== "no") {
			// Darker the less light the side catches, as the scene's lambert shading.
			const darkness = 0.32 * (1 - light);
			if (darkness > 0.005) marks.push(polygon(corners, { fill: "black", opacity: Math.round(darkness * 1000) / 1000 }));
		}
		if (outline !== "no") marks.push(polygon(corners, { fill: null, stroke: OUTLINE, strokeWeight: 1, lineJoin: "round" }));
	}
	return marks;
}
