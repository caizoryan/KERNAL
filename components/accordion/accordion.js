import { loadDisplay } from "../../core/display.js";
import { bitmapMark } from "../../core/bitmap.js";
import { easings, foldPanels, layoutSheet, panelWidths, reach } from "./accordion-geometry.js";

// An accordion: a sheet `length` points long and `height` tall, folded every `panelWidth` points
// (the last panel takes what is left), shown in 3D. `fold` runs from 0 (flat) to 1 (closed), but
// each panel folds by its own amount: with `stagger` above 0 the fold travels along the sheet from
// the last panel to the first, each panel's share shaped by `easing`, so midway the last panels
// are closed while the first still lie open. Every panel is flat at 0 and at 1 folds to 0.99,
// just short of shut, so the panels never lie in one plane and flicker.
//
// It collects marks and lays them out on the panels: with `layout` "panels", each wire's marks
// (or each spread of a single collector) go on one panel, in order, at that panel's origin and
// clipped to it, repeating from the first once every wire has had a panel (so one wire fills
// every panel, and two alternate); with "sheet", every mark is laid across the flat sheet as it
// comes, so artwork may run over the folds. `sheet` outputs that flat layout, length × height.
//
// `marks` is the scene itself: one bitmap image mark at (x, y), `frameWidth` × `frameHeight`
// points, drawn at `resolution` pixels per point. With no `background`, it is transparent around
// the paper. The scene renders in the browser only (accordion-scene.js); elsewhere `marks` is empty.
//
// The camera looks at the sheet's centre from `yaw` degrees round it (0 faces its front) and
// `pitch` degrees above it, `zoom` times closer than where the flat sheet fits the frame; all
// three can be wired. `shadow` shades the panels by the light (off, they are flat colour) and
// `outline` draws their edges. As the ribbon's, with no `paper` colour the paper is clear, so only
// the marks show on the front; with no `back` colour the back is clear too, the marks showing
// through it untinted.
//
// Its Display (accordion-display.js) shows the same scene with the frame marked on it: drag empty
// space to orbit (editing yaw and pitch), the wheel to zoom (editing zoom), and drag either end of
// the sheet to fold it in or out. The maths is in accordion-geometry.js.

export const id = "accordion";
export const icon = "./accordion.svg";
export const display = await loadDisplay(() => import("./accordion-display.js"), "AccordionDisplay");
export const runtime = await loadDisplay(() => import("./accordion-scene.js"), "createAccordionRuntime");
// Packets are kept per edge so each wire's marks can go on its own panel.
export const packetInputs = true;

export const schema = {
	length: { kind: "number", default: 1200, min: 1 },
	panelWidth: { kind: "number", default: 200, min: 1 },
	height: { kind: "number", default: 280, min: 1 },
	fold: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	stagger: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	easing: { kind: "choice", options: Object.keys(easings), default: "ease-in-out" },
	layout: { kind: "choice", options: ["panels", "sheet"], default: "panels" },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	frameWidth: { kind: "number", default: 600, min: 1, group: "transform" },
	frameHeight: { kind: "number", default: 400, min: 1, group: "transform" },
	resolution: { kind: "number", default: 2, min: 0.1, group: "transform" },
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

// A 3D scene cannot carry flat Handles, so those of what it prints stay behind (ADR 0028).
export const handles = "none";
export const outputs = {
	marks: { kind: "marks" },
	sheet: { kind: "marks" },
	panels: { kind: "number" },
	span: { kind: "number" },
};

export const transform = (inputs, data, { packets, resource, invalidate } = {}) => {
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
	let marks = [];
	if (runtime && resource) {
		const gl = resource("gl", runtime, (created) => created.dispose());
		const canvas = gl.render({ inputs: p, panels: folded, marks: sheet, redraw: invalidate });
		marks = [bitmapMark(canvas, { x: p.x, y: p.y, width: p.frameWidth, height: p.frameHeight })];
	}
	const outputs = { marks, sheet, panels: panelWidths(p.length, p.panelWidth).length, span: reach(p) };
	// The panels in space ride along unenumerated, for the Display: no port, never serialised.
	return Object.defineProperty(outputs, "folded", { value: folded });
};
