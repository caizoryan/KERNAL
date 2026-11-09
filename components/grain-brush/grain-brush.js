import { loadDisplay } from "../../core/display.js";
import { bitmapMark } from "../../core/bitmap.js";
import { strokesPath } from "../draw-line/draw-line-geometry.js";
import * as shader from "../shader/shader.js";

// A grain brush: draw by hand on the node and the strokes come out painted with a soft brush whose
// edge breaks up into grain, solid in the middle and scattering into specks as it fades, like
// spray paint or a stippled print. Wire its marks into a mask's `mask` to cut something out with it.
//
// The strokes are drawn and kept as draw-line's are (`strokes`, hidden; `smoothing`, `tolerance`,
// `keep`, and its pad as the Display), or a `d` wired in is painted instead. Each stroke is drawn
// `size` points wide, its edge is blurred over `softness` points, and every grain (`grain` points
// across) is kept where the blurred brush is denser than the grain's own random level, so the fade
// is made of specks rather than a smooth gradient. `density` pushes that fade out (above 0.5) or
// in (below), `seed` picks other specks, and `colour` is the paint (white reads as "show" in a
// luminance mask). The pad is `width` × `height` points, and so is the image it outputs, from (0, 0).
//
// `d` outputs the drawing's path, as draw-line does. The paint is a bitmap made by the shader's GL
// runtime (ADR 0009), so off the browser `marks` is empty.

export const id = "grain-brush";
export const icon = "./grain-brush.svg";
export const display = await loadDisplay(() => import("../draw-line/draw-line-display.js"), "DrawLineDisplay");

const SAMPLES = 64;

export const schema = {
	strokes: { kind: "strokes", default: [], hidden: true },
	smoothing: { kind: "choice", options: ["curves", "lines"], default: "curves" },
	tolerance: { kind: "number", default: 3, min: 0, step: 0.5 },
	keep: { kind: "choice", options: ["last", "all"], default: "all" },
	size: { kind: "number", default: 60, min: 1 },
	softness: { kind: "number", default: 24, min: 0 },
	grain: { kind: "number", default: 1.5, min: 0.2, step: 0.1 },
	density: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	seed: { kind: "number", default: 0, step: 1 },
	colour: { kind: "colour", default: "#ffffff", group: "style" },
	width: { kind: "number", default: 400, min: 10, group: "pad" },
	height: { kind: "number", default: 300, min: 10, group: "pad" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	d: { kind: "string" },
	smoothing: { kind: "choice" },
	tolerance: { kind: "number" },
	size: { kind: "number" },
	softness: { kind: "number" },
	grain: { kind: "number" },
	density: { kind: "number" },
	seed: { kind: "number" },
	colour: { kind: "colour" },
};

export const outputs = {
	marks: { kind: "marks" },
	d: { kind: "string" },
};

export const runtime = shader.runtime;

// The drawing's path: a wired `d`, else the strokes made into one.
export const brushPath = (inputs, data) => inputs.d || strokesPath(data.strokes ?? [], { smoothing: inputs.smoothing, tolerance: inputs.tolerance });

export const uniforms = (inputs, data) => ({
	uSoftness: Math.max(0, inputs.softness) * data.resolution,
	uGrain: Math.max(0.2, inputs.grain) * data.resolution,
	uDensity: inputs.density,
	uSeed: inputs.seed,
});

export const transform = (inputs, data, { resource, invalidate }) => {
	const d = brushPath(inputs, data);
	if (!runtime || !d) return { marks: [], d };
	const gl = resource("gl", runtime, (created) => created.dispose());
	const { width, height } = data;
	const stroke = { type: "path", d, x: 0, y: 0, fill: null, stroke: inputs.colour, strokeWeight: Math.max(1, inputs.size), lineCap: "round", lineJoin: "round" };
	gl.render({ redraw: invalidate, fragment: FRAGMENT, marks: [stroke], width, height, resolution: data.resolution, uniforms: uniforms(inputs, data) });
	return { marks: [bitmapMark(gl.canvas, { x: 0, y: 0, width, height })], d };
};

const FRAGMENT = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uSoftness;
uniform float uGrain;
uniform float uDensity;
uniform float uSeed;

const float GOLDEN = 2.39996323;

// A grain's random level, 0 to 1.
float hash(vec2 cell) {
	vec3 p = fract(vec3(cell.xyx + uSeed * 17.0) * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

// The brush averaged over a disc of radius uSoftness: its colour (premultiplied) and coverage.
vec4 brush(vec2 pixel) {
	if (uSoftness < 0.5) return texture2D(uTexture, vUv);
	vec4 sum = vec4(0.0);
	for (int i = 0; i < ${SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${SAMPLES}.0;
		float a = float(i) * GOLDEN;
		sum += texture2D(uTexture, (pixel + vec2(cos(a), sin(a)) * sqrt(t) * uSoftness) / uResolution);
	}
	return sum / ${SAMPLES}.0;
}

void main() {
	vec2 pixel = vUv * uResolution;
	vec4 s = brush(pixel);
	if (s.a <= 0.0) {
		gl_FragColor = vec4(0.0);
		return;
	}
	// density 0.5 leaves the fade as blurred; above it the specks reach further out, below they thin.
	float level = clamp(s.a + (uDensity - 0.5) * 0.8, 0.0, 1.0);
	float kept = step(hash(floor(pixel / uGrain)), level);
	gl_FragColor = vec4(s.rgb / s.a, 1.0) * kept;
}
`;
