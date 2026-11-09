import { loadDisplay } from "../../core/display.js";
import { bitmapMark } from "../../core/bitmap.js";
import { swellSchema } from "../../core/swell.js";
import { layoutRibbon, meshFromRows, planPolyline, planStrip, ribbonLength, ribbonStrip, tileLength } from "./ribbon-geometry.js";

// A ribbon: a strip `width` points wide, shown in 3D, with marks printed along it. Its `shape`:
//
// "coil": wound about an upright axis, `radius` from it, climbing `rise` points each of its
// `turns`; `tilt` leans the coil in the picture.
//
// "plan": standing upright along the first shape wired into `path` (a path, polygon, rect or
// circle; curves are cut into pieces), read as a plan seen from above: its x runs across, its y
// towards the viewer, and the strip stands `width` tall on it. So from in front (yaw 0), slightly
// above (pitch), a line drawn left to right shows the printed side and where it curls back the
// ribbon shows its back. A corner in the plan is a crease up the strip.
//
// Both take `twist`: degrees the strip turns about its length over the whole ribbon.
//
// Both take `vary`, `waves` and `phase` too: the width swells and shrinks along the ribbon, with
// `vary` above 0 narrower at the ends and full `width` in the middle (negative: the other way),
// `waves` humps along it, slid by `phase` (a fraction of a hump). The print narrows with it. The
// flat `sheet` stays `width` across.
//
// It collects marks and prints them along the ribbon, a copy every `tile` points (0: once, along
// the whole of it), each at the copy's origin with y running across the width, slid `offset`
// points along (wire a time into it to run the marks along). `sheet` outputs that flat layout,
// `length` × `width`, and `length` how long the ribbon is.
//
// `marks` is the scene itself: one bitmap image mark at (x, y), `frameWidth` × `frameHeight`
// points, drawn at `resolution` pixels per point. With no `background` it is transparent around the
// ribbon. The scene renders in the browser only (ribbon-scene.js); elsewhere `marks` is empty.
//
// The camera looks at the ribbon's centre from `yaw` degrees round it and `pitch` degrees above,
// `zoom` times closer than where the whole ribbon fits the frame. `shadow` shades the ribbon by
// the light (off, it is flat colour); `paper` is its printed side and `back` its other, where the
// marks show through as on thin paper, mirrored and tinted by it (`showThrough` "no": plain back).
// With no `paper` colour the paper is clear, so only the marks show on the front; with no `back`
// colour the back is clear too, the marks showing through untinted.
//
// Its Display (ribbon-display.js) shows the same scene with the frame marked on it: drag to orbit
// (editing yaw and pitch) and the wheel to zoom. The maths is in ribbon-geometry.js.

export const id = "ribbon";
export const icon = "./ribbon.svg";
export const display = await loadDisplay(() => import("./ribbon-display.js"), "RibbonDisplay");
export const runtime = await loadDisplay(() => import("./ribbon-scene.js"), "createRibbonRuntime");

export const schema = {
	shape: { kind: "choice", options: ["coil", "plan"], default: "coil" },
	width: { kind: "number", default: 90, min: 1 },
	twist: { kind: "number", default: 0, step: 5 },
	...swellSchema(),
	radius: { kind: "number", default: 220, min: 0, group: "coil" },
	rise: { kind: "number", default: 240, group: "coil" },
	turns: { kind: "number", default: 2.5, min: 0, step: 0.1, group: "coil" },
	tilt: { kind: "number", default: -35, min: -180, max: 180, group: "coil" },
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

export const outputs = {
	marks: { kind: "marks" },
	sheet: { kind: "marks" },
	length: { kind: "number" },
};

// The fields each shape's mesh depends on: while they (and the plan) are unchanged, so is the mesh.
const SHAPE_FIELDS = {
	coil: ["width", "twist", "vary", "waves", "phase", "radius", "rise", "turns"],
	plan: ["width", "twist", "vary", "waves", "phase"],
};

// The ribbon's mesh, in space: a coil about the y axis, or the strip stood up along the plan.
export function ribbonMesh(p) {
	if (p.shape === "plan") {
		const { rows, length } = planStrip(planPolyline([p.path ?? []].flat(Infinity)), p);
		return meshFromRows(rows, length);
	}
	return meshFromRows(ribbonStrip(p), ribbonLength(p));
}

export const transform = (inputs, data, { resource, invalidate } = {}) => {
	const p = { ...data, ...inputs };
	// Rebuilt only when its shape changes, so sliding `offset` along stays cheap.
	const memo = resource ? resource("mesh", () => ({})) : {};
	const key = JSON.stringify([p.shape, SHAPE_FIELDS[p.shape]?.map((field) => p[field]), p.shape === "plan" ? p.path : null]);
	if (memo.key !== key) Object.assign(memo, { key, mesh: ribbonMesh(p) });
	const { mesh } = memo;
	const tileMarks = [inputs.marks ?? []].flat(Infinity);
	const sheet = layoutRibbon(tileMarks, p, mesh.length);
	let marks = [];
	if (runtime && resource) {
		const gl = resource("gl", runtime, (created) => created.dispose());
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
