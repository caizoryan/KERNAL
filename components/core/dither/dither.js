// Core dither paints marks through the shared bounded shader runtime.
import { PATTERNS, patternIndex, thresholdGlsl } from "@lp/sdk/dither.js";
import { effectTransform } from "@lp/sdk/shader.js";
import { originOf } from "@lp/sdk/focus.js";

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
// Its `handle` passes on the Handles wired into it (ADR 0027). The GL runtime is the shader's, so
// off the browser the node outputs no marks.


export const icon = "./dither.svg";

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
};


export const transform = effectTransform({ fragment: fragment(), uniforms(inputs, data) {
	const origin = originOf(inputs);
	return {
		uPattern: patternIndex(data.pattern),
		uLevels: Math.max(2, Math.round(inputs.levels)),
		uSize: Math.max(0.1, inputs.size) * data.resolution,
		uAmount: inputs.amount,
		uColour: inputs.colour,
		uSeed: inputs.seed,
		uOriginX: origin.x * data.resolution,
		uOriginY: origin.y * data.resolution,
		uFocus: Math.max(0, inputs.focus) * data.resolution,
	};
} });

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
