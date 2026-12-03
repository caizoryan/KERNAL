// Core ribbon renders a textured three-dimensional scene.
import { OrbitStageDisplay, stableMarks } from "@lp/sdk/three.js";
import { bitmapMark } from "@lp/sdk/media.js";
import { swellSchema } from "@lp/sdk/swell.js";
import { layoutRibbon, meshFromRows, planPolyline, planStrip, tileLength } from "@lp/sdk/ribbon-geometry.js";
import { createRibbonRuntime } from "@lp/sdk/ribbon-scene.js";
export const icon = "./ribbon.svg";
export const schema = {
	width: { kind: "number", default: 90, min: 1 },
	twist: { kind: "number", default: 0, step: 5 },
	...swellSchema(),
	tile: { kind: "number", default: 420, min: 0, group: "print" },
	offset: { kind: "number", default: 0, group: "print" },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	frameWidth: { kind: "number", default: 600, min: 1, group: "transform" },
	frameHeight: { kind: "number", default: 500, min: 1, group: "transform" },
	resolution: { kind: "number", default: 2, min: 0.1, group: "transform" },
	yaw: { kind: "number", default: 0, min: -180, max: 180, group: "camera" },
	pitch: { kind: "number", default: 20, min: -90, max: 90, group: "camera" },
	zoom: { kind: "number", default: 1, min: 0.05, step: 0.05, group: "camera" },
	shadow: { kind: "choice", options: ["yes", "no"], default: "yes", group: "style" },
	paper: { kind: "colour", default: "#f1eee6", group: "style" },
	back: { kind: "colour", default: "#d9d5cc", group: "style" },
	showThrough: { kind: "choice", options: ["yes", "no"], default: "yes", group: "style" },
	background: { kind: "colour", default: "#f4f2ee", group: "style" },
};

export const inputs = {
	...Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }])),
	marks: { kind: "marks", collect: true },
	path: { kind: "marks", collect: true },
};

// A 3D scene cannot carry flat Handles, so those of what it prints stay behind (ADR 0028).
export const handles = "none";
export const outputs = {
	marks: { kind: "marks" },
	sheet: { kind: "marks" },
	length: { kind: "number" },
};

// The fields the mesh depends on: while they (and the plan) are unchanged, so is the mesh.
const SHAPE_FIELDS = ["width", "twist", "vary", "waves", "phase"];

// The ribbon's mesh, in space: the strip stood up along the plan.
export function ribbonMesh(p) {
	const { rows, length } = planStrip(planPolyline([p.path ?? []].flat(Infinity)), p);
	return meshFromRows(rows, length);
}

export const transform = (inputs, data, { resource, resources, invalidate } = {}) => {
	const p = { ...data, ...inputs };
	// Rebuilt only when its shape changes, so sliding `offset` along stays cheap.
	const memo = resource ? resource("mesh", () => ({})) : {};
	const key = JSON.stringify([SHAPE_FIELDS.map((field) => p[field]), p.path ?? null]);
	if (memo.key !== key) Object.assign(memo, { key, mesh: ribbonMesh(p) });
	const { mesh } = memo;
	const tileMarks = stableMarks(resource ? resource("texture-marks", () => ({})) : {}, [inputs.marks ?? []].flat(Infinity));
	const sheet = layoutRibbon(tileMarks, p, mesh.length);
	let marks = [];
	if (resources?.paintMarks && resource) {
		const gl = resource("gl", () => createRibbonRuntime(resources.paintMarks), (created) => created.dispose());
		const canvas = gl.render({ inputs: p, mesh, marks: tileMarks, redraw: invalidate });
		marks = [bitmapMark(canvas, { x: p.x, y: p.y, width: p.frameWidth, height: p.frameHeight })];
	}
	const outputs = { marks, sheet, length: mesh.length };
	// For the Display, unenumerated (no port, never serialised): one tile's marks and the mesh.
	return Object.defineProperties(outputs, {
		tile: { value: { marks: tileMarks, length: tileLength(p, mesh.length) } },
		mesh: { value: mesh },
	});
};

export const displayHeight = 200;
export const display = (base) => OrbitStageDisplay(base);
