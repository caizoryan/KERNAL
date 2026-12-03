// Core wraptype renders a textured three-dimensional scene.
import { OrbitStageDisplay } from "@lp/sdk/three.js";
import { bitmapMark } from "@lp/sdk/media.js";
import { fontOf } from "@lp/sdk/wraptype-font.js";
import { createWraptypeRuntime } from "@lp/sdk/wraptype-scene.js";
export const icon = "./wraptype.svg";
export const schema = {
	text: { kind: "string", default: "NURTURE", group: "typography" },
	fontFamily: { kind: "string", default: "Impact", control: "font", group: "typography" },
	weight: { kind: "number", default: 400, min: 100, max: 900, step: 100, group: "typography" },
	fontStyle: { kind: "choice", options: ["normal", "italic"], default: "normal", group: "typography" },
	size: { kind: "number", default: 0.8, min: 0.3, max: 1.4, step: 0.01, group: "typography" },
	stretch: { kind: "number", default: 1.3, min: 0.6, max: 2.2, step: 0.01, group: "typography" },
	spacing: { kind: "number", default: 0.02, min: -0.1, max: 0.4, step: 0.01, group: "typography" },
	arc: { kind: "number", default: 150, min: 40, max: 300, step: 1 },
	depth: { kind: "number", default: 0.35, min: 0, max: 1.2, step: 0.01 },
	pitch: { kind: "number", default: -32, min: -80, max: 80, group: "camera" },
	turn: { kind: "number", default: -12, min: -90, max: 90, group: "camera" },
	roll: { kind: "number", default: -10, min: -45, max: 45, group: "camera" },
	fov: { kind: "number", default: 45, min: 15, max: 90, group: "camera" },
	distance: { kind: "number", default: 9, min: 4, max: 20, step: 0.1, group: "camera" },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	frameWidth: { kind: "number", default: 800, min: 1, group: "transform" },
	frameHeight: { kind: "number", default: 500, min: 1, group: "transform" },
	resolution: { kind: "number", default: 2, min: 0.1, group: "transform" },
	fill: { kind: "colour", default: "#000000", group: "style" },
	edge: { kind: "colour", default: "#3a3a3a", group: "style" },
	background: { kind: "colour", default: "none", group: "style" },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));

export const outputs = {
	marks: { kind: "marks" },
};

// Whether the font is ready to draw with; if not, asks for it once and re-evaluates on arrival.
const requested = new Set();
function fontReady(p, invalidate) {
	if (typeof document === "undefined" || !document.fonts) return true;
	const face = fontOf(p, 100);
	if (document.fonts.check(face)) return true;
	if (!requested.has(face)) {
		requested.add(face);
		document.fonts
			.load(face)
			.catch(() => {})
			.then(() => invalidate?.());
	}
	return false;
}

export const transform = (inputs, data, { resource, resources, invalidate } = {}) => {
	const p = { ...data, ...inputs };
	if (!resource || typeof document === "undefined") return { marks: [] };
	const gl = resource("gl", () => createWraptypeRuntime(), (created) => created.dispose());
	const canvas = gl.render(p, fontReady(p, invalidate));
	return { marks: [bitmapMark(canvas, { x: p.x, y: p.y, width: p.frameWidth, height: p.frameHeight })] };
};

export const displayHeight = 200;
export const display = (base) => OrbitStageDisplay(base, ["turn", "pitch"]);
