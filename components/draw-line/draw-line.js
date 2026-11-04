import { loadDisplay } from "../../core/display.js";
import { strokesPath } from "./draw-line-geometry.js";

// draw-line: draw a line by hand on the node and get it back as an SVG path `d`, to wire into a
// path's `d` (or anything else that reads one). The pad is `width` × `height` points, so the
// drawing's coordinates are points from its top left corner.
//
// The strokes drawn are kept as they were drawn (`strokes`, hidden), and the `d` is made from them
// on every evaluation (draw-line-geometry.js): thinned to the points that shape the line
// (`tolerance`, points), then joined by a smooth curve (`smoothing` "curves") or straight lines
// ("lines"). So changing either reworks a drawing already made. With `keep` "last" each new
// stroke replaces the drawing; with "all" each one adds a subpath.
//
// `marks` outputs the drawing as a path mark too (`stroke`, `strokeWeight`, no fill), to see it
// or wire it straight into something that takes shapes.
//
// Its Display (draw-line-display.js) is the pad: draw on it, live as you go, one edit per stroke;
// "Clear" removes every stroke.

export const id = "draw-line";
export const icon = "./draw-line.svg";
export const display = await loadDisplay(() => import("./draw-line-display.js"), "DrawLineDisplay");

export const schema = {
	strokes: { kind: "strokes", default: [], hidden: true },
	smoothing: { kind: "choice", options: ["curves", "lines"], default: "curves" },
	tolerance: { kind: "number", default: 3, min: 0, step: 0.5 },
	keep: { kind: "choice", options: ["last", "all"], default: "last" },
	width: { kind: "number", default: 400, min: 10, group: "pad" },
	height: { kind: "number", default: 300, min: 10, group: "pad" },
	stroke: { kind: "colour", default: "black", group: "style" },
	strokeWeight: { kind: "number", default: 2, min: 0, group: "style" },
};

export const inputs = {
	smoothing: { kind: "choice" },
	tolerance: { kind: "number" },
	stroke: { kind: "colour" },
	strokeWeight: { kind: "number" },
};

export const outputs = {
	d: { kind: "string" },
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => {
	const p = { ...data, ...inputs };
	const d = strokesPath(data.strokes ?? [], { smoothing: p.smoothing, tolerance: p.tolerance });
	return {
		d,
		marks: d ? [{ type: "path", d, x: 0, y: 0, fill: null, stroke: p.stroke, strokeWeight: p.strokeWeight, lineCap: "round", lineJoin: "round" }] : [],
	};
};
