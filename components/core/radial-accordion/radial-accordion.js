// Core radial-accordion lays artwork on a folded sheet and renders it in space.
import { OrbitStageDisplay, stableMarks } from "@lp/sdk/three.js";
import { bitmapMark } from "@lp/sdk/media.js";
import { createSheetRuntime } from "@lp/sdk/three.js";
import { easings } from "@lp/sdk/accordion-geometry.js";
import { foldForSpread, foldWedges, layoutFan, panelCount, sheetSize, spread } from "@lp/sdk/radial-accordion-geometry.js";
export const icon = "./radial-accordion.svg";
export const schema = {
	radius: { kind: "number", default: 300, min: 1 },
	inner: { kind: "number", default: 40, min: 0 },
	sweep: { kind: "number", default: 180, min: 1, max: 360 },
	panels: { kind: "number", default: 12, min: 1, step: 1 },
	fold: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	stagger: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	easing: { kind: "choice", options: Object.keys(easings), default: "ease-in-out" },
	layout: { kind: "choice", options: ["panels", "sheet"], default: "panels" },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	frameWidth: { kind: "number", default: 600, min: 1, group: "transform" },
	frameHeight: { kind: "number", default: 400, min: 1, group: "transform" },
	resolution: { kind: "number", default: 2, min: 0.1, group: "transform" },
	yaw: { kind: "number", default: 0, min: -180, max: 180, group: "camera" },
	pitch: { kind: "number", default: 25, min: -90, max: 90, group: "camera" },
	zoom: { kind: "number", default: 1, min: 0.05, step: 0.05, group: "camera" },
	shadow: { kind: "choice", options: ["yes", "no"], default: "yes", group: "style" },
	outline: { kind: "choice", options: ["yes", "no"], default: "yes", group: "style" },
	paper: { kind: "colour", default: "white", group: "style" },
	back: { kind: "colour", default: "#e8e4dc", group: "style" },
	background: { kind: "colour", default: "#f4f2ee", group: "style" },
};

export const inputs = {
	...Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }])),
	marks: { kind: "marks", collect: true },
};

// A 3D scene cannot carry flat Handles (ADR 0028).
export const handles = "none";
export const outputs = {
	marks: { kind: "marks" },
	sheet: { kind: "marks" },
	panels: { kind: "number" },
	spread: { kind: "number" },
};

export const transform = (inputs, data, { resource, resources, invalidate } = {}) => {
	const p = { ...data, ...inputs };
	const received = inputs.marks ?? [];
	const sets = received.map((marks) => [marks].flat(Infinity));
	const sheet = stableMarks(resource ? resource("texture-marks", () => ({})) : {}, layoutFan(sets, p));
	const folded = foldWedges(p);
	let marks = [];
	if (resources?.paintMarks && resource) {
		// The scene takes the flat sheet's size as its length and height.
		const { width, height } = sheetSize(p);
		const gl = resource("gl", () => createSheetRuntime(resources.paintMarks), (created) => created.dispose());
		const canvas = gl.render({ inputs: { ...p, length: width, height }, panels: folded, marks: sheet, redraw: invalidate });
		marks = [bitmapMark(canvas, { x: p.x, y: p.y, width: p.frameWidth, height: p.frameHeight })];
	}
	const outputs = { marks, sheet, panels: panelCount(p), spread: spread(p) };
	return Object.defineProperty(outputs, "folded", { value: folded });
};

export const displayHeight = 200;
export const display = (base) => OrbitStageDisplay(base, ["yaw", "pitch"], (p, side, dx) => foldForSpread(p, Math.max(0, spread(p) + side * dx * p.sweep * 2)));
