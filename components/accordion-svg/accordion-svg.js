import { loadDisplay } from "../../core/display.js";
import { renderSVG } from "../../app/renderers/svg.js";
import { foldPanels, layoutSheet, panelWidths, span } from "../accordion/accordion-geometry.js";
import { sceneMarks } from "./projection.js";

// accordion-svg: the accordion drawn with no WebGL, only 3D maths and 2D marks, so it renders the
// same in the browser, on the server and in an SVG file. Its fields are accordion's: a sheet
// `length` × `height` folded every `panelWidth`, `fold` from 0 (flat) to 1 (closed), the collected
// marks laid one wire per panel (cycling) or across the `sheet`, and a camera at `yaw`, `pitch` and
// `zoom` looking into a frame `frameWidth` × `frameHeight` points at (x, y).
//
// `marks` is the scene as vector marks: the panels back to front, each its side's colour, the
// marks on its front, a shade for the light it catches (`shadow`) and its edges (`outline`); with
// no `background`, nothing around the paper. Perspective isn't a 2D transform, so each panel's
// marks are mapped in `slices` vertical strips (projection.js); more slices, less bending error.
// `svg` is the same scene as an SVG document; `sheet` the flat layout.
//
// Its Display (accordion-svg-display.js) shows the svg: drag empty space to orbit (yaw, pitch),
// the wheel to zoom, and drag either end panel to fold it in or out.

export const id = "accordion-svg";
export const icon = "../accordion/accordion.svg";
export const display = await loadDisplay(() => import("./accordion-svg-display.js"), "AccordionSvgDisplay");
// Packets are kept per edge so each wire's marks can go on its own panel.
export const packetInputs = true;

export const schema = {
	length: { kind: "number", default: 1200, min: 1 },
	panelWidth: { kind: "number", default: 200, min: 1 },
	height: { kind: "number", default: 280, min: 1 },
	fold: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	layout: { kind: "choice", options: ["panels", "sheet"], default: "panels" },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	frameWidth: { kind: "number", default: 600, min: 1, group: "transform" },
	frameHeight: { kind: "number", default: 400, min: 1, group: "transform" },
	slices: { kind: "number", default: 16, min: 1, step: 1 },
	yaw: { kind: "number", default: 20, min: -180, max: 180, group: "camera" },
	pitch: { kind: "number", default: 15, min: -90, max: 90, group: "camera" },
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

export const outputs = {
	marks: { kind: "marks" },
	svg: { kind: "string" },
	sheet: { kind: "marks" },
	panels: { kind: "number" },
	span: { kind: "number" },
};

export const transform = (inputs, data, { packets } = {}) => {
	const p = { ...data, ...inputs };
	const received = packets?.filter((packet) => "marks" in packet) ?? (inputs.marks ?? []).map((marks) => ({ marks }));
	// One packet holding lists of marks (a collector's spreads) gives one set per spread; otherwise
	// each wire is one set.
	const sets =
		received.length === 1 && received[0].marks?.some(Array.isArray)
			? received[0].marks.map((set) => [set].flat(Infinity))
			: received.map((packet) => [packet.marks ?? []].flat(Infinity));
	const sheet = layoutSheet(sets, p);
	const folded = foldPanels(p);
	const scene = sceneMarks({ inputs: p, panels: folded, sheet });
	const frame = [{ type: "rect", x: 0, y: 0, width: p.frameWidth, height: p.frameHeight }];
	return {
		marks: [{ type: "group", x: p.x, y: p.y, clip: frame, marks: scene }],
		svg: renderSVG(scene, { width: p.frameWidth, height: p.frameHeight }),
		sheet,
		panels: panelWidths(p.length, p.panelWidth).length,
		span: span(p.length, p.fold),
	};
};
