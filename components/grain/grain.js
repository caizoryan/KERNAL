import { bitmapMark } from "../../core/bitmap.js";
import { grainHandle } from "./grain-handle.js";
import { originOf } from "../lens-blur/iris.js";

// Film grain: the marks it receives, rasterised and roughened with noise, come out as one image mark
// (ADR 0009). The parameters:
//   amount      how strong the grain is, 0 to 1
//   size        the width of one grain, in points
//   softness    0 is hard-edged speckle, 1 blends neighbouring grains smoothly
//   colour      0 is monochrome grain, 1 shifts each colour channel on its own
//   midtones    0 grains everything alike, 1 leaves pure shadows and highlights clean, as film does
//   seed        a different seed is a different grain
//   scanlines   how dark faint horizontal lines across the area are, 0 to 1
//   lineSpacing the distance between scanlines, in points
//   originX/Y   the clean spot, in the marks' coordinates (the middle of the area when unset)
//   focus       the distance from the origin at which the grain reaches its full amount; the origin
//               itself is clean. 0 grains the whole area alike.
// `width`/`height` are the size of the area grained, in points, drawn from the marks' (0, 0).
//
// Its `handle` is a dot at the origin to move it, the ring of the focus distance with a dot to set it,
// and a dot beside the origin whose distance sets the grain size; see grain-handle.js.
// The GL runtime is the shader's, so off the browser the node outputs no marks.

import * as shader from "../shader/shader.js";

export const id = "grain";
export const icon = "./grain.svg";

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	amount: { kind: "number", default: 0.3, min: 0, max: 1, step: 0.01 },
	size: { kind: "number", default: 1.5, min: 0.1 },
	softness: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	colour: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	midtones: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01 },
	seed: { kind: "number", default: 0, step: 1 },
	scanlines: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	lineSpacing: { kind: "number", default: 4, min: 0.5, step: 0.5, group: "style" },
	originX: { kind: "number", default: null, group: "focus" },
	originY: { kind: "number", default: null, group: "focus" },
	focus: { kind: "number", default: 0, min: 0, group: "focus" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	amount: { kind: "number" },
	size: { kind: "number" },
	softness: { kind: "number" },
	colour: { kind: "number" },
	midtones: { kind: "number" },
	seed: { kind: "number" },
	scanlines: { kind: "number" },
	lineSpacing: { kind: "number" },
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
	const handle = grainHandle(inputs);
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
				uAmount: inputs.amount,
				uSize: Math.max(0.1, inputs.size) * data.resolution,
				uSoftness: inputs.softness,
				uColour: inputs.colour,
				uMidtones: inputs.midtones,
				uSeed: inputs.seed,
				uScanlines: inputs.scanlines,
				uLineSpacing: Math.max(0.5, inputs.lineSpacing) * data.resolution,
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

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uAmount;
uniform float uSize;
uniform float uSoftness;
uniform float uColour;
uniform float uMidtones;
uniform float uSeed;
uniform float uScanlines;
uniform float uLineSpacing;
uniform float uOriginX;
uniform float uOriginY;
uniform float uFocus;

// A hash of a grain cell to [0, 1), one value per channel.
vec3 hash(vec2 cell) {
	vec3 p = fract(vec3(cell.xyx + uSeed * 17.0) * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yzx + 33.33);
	return fract((p.xxy + p.yzz) * p.zyx);
}

// Grain at a pixel: each cell is one grain; softness blends the four nearest.
vec3 grain(vec2 pixel) {
	vec2 at = pixel / uSize;
	vec2 cell = floor(at);
	vec2 f = fract(at);
	vec2 s = mix(vec2(0.0), f * f * (3.0 - 2.0 * f), uSoftness);
	vec3 a = mix(hash(cell), hash(cell + vec2(1.0, 0.0)), s.x);
	vec3 b = mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), s.x);
	return mix(a, b, s.y) * 2.0 - 1.0;
}

void main() {
	vec4 s = texture2D(uTexture, vUv);
	float amount = uAmount;
	vec2 pixel = vUv * uResolution;
	if (uFocus > 0.0) amount *= clamp(distance(pixel, vec2(uOriginX, uOriginY)) / uFocus, 0.0, 1.0);
	// Scanlines darken a soft band across each line, scaled by alpha like the grain.
	s.rgb *= 1.0 - uScanlines * 0.5 * (1.0 + cos(pixel.y / uLineSpacing * 6.2831853)) * 0.5;
	if (amount <= 0.0 || s.a <= 0.0) {
		gl_FragColor = s;
		return;
	}
	vec3 g = grain(pixel);
	vec3 noise = mix(vec3(g.r), g, uColour);
	float luma = dot(s.rgb, vec3(0.299, 0.587, 0.114)) / s.a;
	float weight = mix(1.0, 4.0 * luma * (1.0 - luma), uMidtones);
	// The mark is premultiplied, so the grain is scaled by alpha and stays within it.
	vec3 rgb = s.rgb + noise * amount * weight * s.a * 0.5;
	gl_FragColor = vec4(clamp(rgb, 0.0, s.a), s.a);
}
`;
}
