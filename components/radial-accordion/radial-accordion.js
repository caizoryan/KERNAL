import { loadDisplay } from "../../core/display.js";
import { bitmapMark } from "../../core/bitmap.js";
import { easings } from "../accordion/accordion-geometry.js";
import { foldWedges, layoutFan, panelCount, sheetSize, spread } from "./radial-accordion-geometry.js";

// A radial accordion: a fan. The flat sheet is a sector of a ring `sweep` degrees round (360 a
// whole disc, cut along one radius), from `inner` to `radius` points out from its apex, opening
// upwards, creased along `panels` equal wedges. `fold` runs from 0 (flat) to 1 (closed): the
// creases pleat, alternately rising out of the sheet and sinking behind it, and the fan closes
// round its apex until every wedge stands stacked in one plane (as the accordion's, just short of
// shut). `stagger` and `easing` are the accordion's: the fold travels from the last crease to the
// first.
//
// It collects marks: with `layout` "panels" each wire's marks (or each spread of one collector) go
// on one wedge, in order and repeating, standing upright on it (their top towards the rim) with
// their origin at the top left of the wedge's box (the wedge's chord at the rim wide, `radius`
// tall, the apex bottom middle), clipped to the wedge; with "sheet" they are laid across the flat
// sheet as they come, the apex at (`radius`, `radius`) when `sweep` is 180 or more. `sheet`
// outputs that flat layout, with `panels` (how many wedges) and `spread` (degrees the fan opens).
//
// The scene, camera and style fields are the accordion's, and so is its 3D scene
// (accordion-scene.js): `marks` is one bitmap mark at (x, y), frameWidth × frameHeight points,
// browser-only. Its Display is the accordion's too: drag to orbit, the wheel to zoom, and drag
// either end wedge round the apex to open or close the fan. The maths is in
// radial-accordion-geometry.js.

export const id = "radial-accordion";
export const icon = "./radial-accordion.svg";
export const display = await loadDisplay(() => import("./radial-accordion-display.js"), "RadialAccordionDisplay");
export const runtime = await loadDisplay(() => import("../accordion/accordion-scene.js"), "createAccordionRuntime");
export const packetInputs = true;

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

export const transform = (inputs, data, { packets, resource, invalidate } = {}) => {
	const p = { ...data, ...inputs };
	const received = packets?.filter((packet) => "marks" in packet) ?? (inputs.marks ?? []).map((marks) => ({ marks }));
	const sets =
		received.length === 1 && received[0].marks?.some(Array.isArray)
			? received[0].marks.map((set) => [set].flat(Infinity))
			: received.map((packet) => [packet.marks ?? []].flat(Infinity));
	const sheet = layoutFan(sets, p);
	const folded = foldWedges(p);
	let marks = [];
	if (runtime && resource) {
		// The scene takes the flat sheet's size as its length and height.
		const { width, height } = sheetSize(p);
		const gl = resource("gl", runtime, (created) => created.dispose());
		const canvas = gl.render({ inputs: { ...p, length: width, height }, panels: folded, marks: sheet, redraw: invalidate });
		marks = [bitmapMark(canvas, { x: p.x, y: p.y, width: p.frameWidth, height: p.frameHeight })];
	}
	const outputs = { marks, sheet, panels: panelCount(p), spread: spread(p) };
	return Object.defineProperty(outputs, "folded", { value: folded });
};
