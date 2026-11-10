import { bitmapMark } from "../../core/bitmap.js";
import { parseColour } from "../../core/colour.js";
import { PATTERNS, patternIndex, thresholdGlsl } from "../dither/dither.js";
import { ditherHandle } from "../dither/dither-handle.js";
import { originOf } from "../lens-blur/iris.js";

// A duotone dither: the marks it receives, rasterised and reduced to two colours, come out as one
// image mark (ADR 0009). Each cell is `shadow` or `highlight`, chosen by comparing its brightness
// with the pattern's threshold, so tones become a density of dots. It is the dither component with
// the colours given rather than found. The parameters:
//   shadow, highlight  the two colours, for the darkest and the lightest tones
//   pattern     "bayer2", "bayer4", "bayer8" are ordered dither matrices, "noise" a random threshold
//   size        the width of one dither cell, in points
//   amount      how far the pattern spreads the threshold, 0 to 1; 0 is a hard cut at middle grey
//   bias        shifts the cut toward the shadow (below 0) or the highlight (above 0), -1 to 1
//   seed        a different seed is a different "noise" pattern
//   originX/Y, focus  the clean spot and the distance at which the dither is fully applied, as in dither
// `width`/`height` are the size of the area dithered, in points, drawn from the marks' (0, 0).
//
// Its `handle` is the dither's; see dither-handle.js. The GL runtime is the shader's, so off the
// browser the node outputs no marks.

import * as shader from "../shader/shader.js";

export const id = "duotone-dither";
export const icon = "./duotone-dither.svg";

export const schema = {
	pattern: { kind: "choice", options: PATTERNS, default: "bayer4" },
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	shadow: { kind: "colour", default: "black" },
	highlight: { kind: "colour", default: "white" },
	size: { kind: "number", default: 2, min: 0.1 },
	amount: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	bias: { kind: "number", default: 0, min: -1, max: 1, step: 0.01 },
	seed: { kind: "number", default: 0, step: 1 },
	originX: { kind: "number", default: null, group: "focus" },
	originY: { kind: "number", default: null, group: "focus" },
	focus: { kind: "number", default: 0, min: 0, group: "focus" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	shadow: { kind: "colour" },
	highlight: { kind: "colour" },
	width: { kind: "number" },
	height: { kind: "number" },
	size: { kind: "number" },
	amount: { kind: "number" },
	bias: { kind: "number" },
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
	const [shadow, highlight] = [rgbOf(inputs.shadow, 0), rgbOf(inputs.highlight, 1)];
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
				uSize: Math.max(0.1, inputs.size) * data.resolution,
				uAmount: inputs.amount,
				uBias: inputs.bias,
				uSeed: inputs.seed,
				uShadowR: shadow[0],
				uShadowG: shadow[1],
				uShadowB: shadow[2],
				uHighlightR: highlight[0],
				uHighlightG: highlight[1],
				uHighlightB: highlight[2],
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

// A colour as [r, g, b] in 0 to 1. Hex and rgb()/hsl() are read directly; a name ("white") is
// resolved by the browser, through a canvas. An unset or unreadable colour is `fallback` (0 black, 1 white).
export function rgbOf(colour, fallback) {
	const parsed = parseColour(colour);
	if (parsed) return [parsed.r / 255, parsed.g / 255, parsed.b / 255];
	const context = typeof colour === "string" ? parserContext() : null;
	if (context) {
		// Reset to the sentinel every time so a previous colour never survives an invalid name.
		context.fillStyle = "#808080";
		context.fillStyle = colour;
		const resolved = parseColour(context.fillStyle);
		if (resolved && !(context.fillStyle === "#808080" && colour.trim().toLowerCase() !== "gray")) return [resolved.r / 255, resolved.g / 255, resolved.b / 255];
	}
	return [fallback, fallback, fallback];
}

// One lazily created 2D context per document, reused for every named colour. Headless (no document)
// is null, and so is a canvas that cannot give a 2D context (remembered, so it is not retried every call).
let parser = { document: null, context: null };
function parserContext() {
	if (typeof document === "undefined") return null;
	if (parser.document !== document) {
		let context = null;
		try {
			context = document.createElement("canvas").getContext("2d", { willReadFrequently: true }) || null;
		} catch {}
		parser = { document, context };
	}
	return parser.context;
}

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uSize;
uniform float uAmount;
uniform float uBias;
uniform float uShadowR;
uniform float uShadowG;
uniform float uShadowB;
uniform float uHighlightR;
uniform float uHighlightG;
uniform float uHighlightB;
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
	float luma = dot(s.rgb / s.a, vec3(0.299, 0.587, 0.114));
	float t = mix(0.5, threshold(cell), uAmount);
	float bit = step(t, clamp(luma + uBias * 0.5, 0.0, 1.0));
	vec3 rgb = mix(vec3(uShadowR, uShadowG, uShadowB), vec3(uHighlightR, uHighlightG, uHighlightB), bit);
	// The mark is premultiplied, so the colour is scaled by alpha again.
	gl_FragColor = mix(original, vec4(rgb * s.a, s.a), ramp);
}
`;
}
