import { bitmapMark } from "../../core/bitmap.js";
import { ditherHandle } from "./dither-handle.js";
import { originOf } from "../lens-blur/iris.js";

// A dither: the marks it receives, rasterised and cut down to a few colour levels, with the error
// traded for a pattern, come out as one image mark (ADR 0009). The parameters:
//   pattern     "bayer2", "bayer4", "bayer8" are ordered dither matrices, "noise" a random threshold
//   levels      how many tones each channel keeps, 2 and up (2 is pure black and white per channel)
//   size        the width of one dither cell, in points
//   amount      how far the pattern spreads the threshold, 0 to 1; 0 is plain posterising
//   colour      0 dithers the brightness alone (greyscale), 1 dithers each colour channel on its own
//   seed        a different seed is a different "noise" pattern
//   originX/Y   the clean spot, in the marks' coordinates (the middle of the area when unset)
//   focus       the distance from the origin at which the dither is fully applied; the origin
//               itself is untouched. 0 dithers the whole area alike.
// `width`/`height` are the size of the area dithered, in points, drawn from the marks' (0, 0).
//
// Its `handle` is the same as the grain's: a dot at the origin to move it, the ring of the focus
// distance with a dot to set it, and a dot beside the origin whose distance sets the cell size; see
// dither-handle.js. The GL runtime is the shader's, so off the browser the node outputs no marks.

import * as shader from "../shader/shader.js";

export const id = "dither";
export const icon = "./dither.svg";

export const PATTERNS = ["bayer2", "bayer4", "bayer8", "noise"];

export const schema = {
	pattern: { kind: "choice", options: PATTERNS, default: "bayer4" },
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	levels: { kind: "number", default: 2, min: 2, step: 1 },
	size: { kind: "number", default: 2, min: 0.1 },
	amount: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	colour: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	seed: { kind: "number", default: 0, step: 1 },
	originX: { kind: "number", default: null, group: "focus" },
	originY: { kind: "number", default: null, group: "focus" },
	focus: { kind: "number", default: 0, min: 0, group: "focus" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	levels: { kind: "number" },
	size: { kind: "number" },
	amount: { kind: "number" },
	colour: { kind: "number" },
	seed: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
	focus: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const runtime = shader.runtime;

export const transform = (inputs, data, { resource, invalidate }) => {
	const handle = ditherHandle(inputs);
	if (!runtime) return { marks: [], handle };
	const gl = resource("gl", runtime, (created) => created.dispose());
	const last = resource("last", () => ({ outputs: null }));
	const { width, height } = inputs;
	const origin = originOf(inputs);
	try {
		gl.render({
			redraw: invalidate,
			fragment: fragment(),
			marks: inputs.marks.flat(Infinity),
			width,
			height,
			resolution: data.resolution,
			uniforms: {
				uPattern: patternIndex(data.pattern),
				uLevels: Math.max(2, Math.round(inputs.levels)),
				uSize: Math.max(0.1, inputs.size) * data.resolution,
				uAmount: inputs.amount,
				uColour: inputs.colour,
				uSeed: inputs.seed,
				uOriginX: origin.x * data.resolution,
				uOriginY: origin.y * data.resolution,
				uFocus: Math.max(0, inputs.focus) * data.resolution,
			},
		});
	} catch (error) {
		if (last.outputs) error.outputs = { ...last.outputs, handle };
		throw error;
	}
	last.outputs = { marks: [bitmapMark(gl.canvas, { x: 0, y: 0, width, height })] };
	return { ...last.outputs, handle };
};

// The pattern's threshold in GLSL, shared with the duotone dither: `threshold(cell)` is in (0, 1),
// chosen by the `uPattern` and `uSeed` uniforms it declares.
export const thresholdGlsl = `uniform float uPattern;
uniform float uSeed;

// An ordered-dither threshold in (0, 1) for a cell: the Bayer matrix of 2^order, built by
// interleaving the bits of the cell's x and y from the top down.
float bayer(vec2 cell, float order) {
	vec2 q = floor(mod(cell, exp2(order)));
	float v = 0.0;
	for (int i = 0; i < 3; i++) {
		float k = order - 1.0 - float(i);
		if (k < 0.0) break;
		vec2 b = mod(floor(q / exp2(k)), 2.0);
		v = v * 4.0 + 2.0 * b.x + 3.0 * b.y - 4.0 * b.x * b.y;
	}
	return (v + 0.5) / exp2(2.0 * order);
}

float noise(vec2 cell) {
	vec3 p = fract(vec3(cell.xyx + uSeed * 17.0) * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

float threshold(vec2 cell) {
	if (uPattern < 0.5) return bayer(cell, 1.0);
	if (uPattern < 1.5) return bayer(cell, 2.0);
	if (uPattern < 2.5) return bayer(cell, 3.0);
	return noise(cell);
}
`;

export const patternIndex = (pattern) => Math.max(0, PATTERNS.indexOf(pattern));

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uLevels;
uniform float uSize;
uniform float uAmount;
uniform float uColour;
uniform float uOriginX;
uniform float uOriginY;
uniform float uFocus;

${thresholdGlsl}
void main() {
	vec2 pixel = vUv * uResolution;
	vec2 cell = floor(pixel / uSize);
	// Each cell takes the colour at its centre, so a large cell is one flat block of dither.
	vec4 s = texture2D(uTexture, (cell + 0.5) * uSize / uResolution);
	vec4 original = texture2D(uTexture, vUv);
	float ramp = 1.0;
	if (uFocus > 0.0) ramp = clamp(distance(pixel, vec2(uOriginX, uOriginY)) / uFocus, 0.0, 1.0);
	if (ramp <= 0.0 || s.a <= 0.0) {
		gl_FragColor = original;
		return;
	}
	vec3 rgb = s.rgb / s.a;
	float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
	vec3 tone = mix(vec3(luma), rgb, uColour);
	float t = mix(0.5, threshold(cell), uAmount);
	float steps = uLevels - 1.0;
	vec3 v = tone * steps;
	vec3 quantised = (floor(v) + step(t, fract(v))) / steps;
	// The mark is premultiplied, so the dithered colour is scaled by alpha again.
	vec4 dithered = vec4(quantised * s.a, s.a);
	gl_FragColor = mix(original, dithered, ramp);
}
`;
}
