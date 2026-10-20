import { bitmapMark } from "../core/bitmap.js";
import * as shader from "./shader/shader.js";

// A mask: the marks it receives, rasterised and cut out by a black-and-white `mask`, come out as
// one image mark (ADR 0009). Where the mask is white the marks show, where it is black (or empty)
// they are gone, and greys show them partly. The parameters:
//   mode     "luminance" reads the mask's brightness, "alpha" only its opacity (any colour shows)
//   invert   "yes" swaps what is shown and what is cut
// `width`/`height` are the size of the area masked, in points, drawn from the marks' (0, 0); the
// mask is drawn over the same area. The GL runtime is the shader's, so off the browser the node
// outputs no marks.

export const id = "mask";
export const icon = "./icons/mask.svg";

export const schema = {
	width: { kind: "number", default: 300, min: 1 },
	height: { kind: "number", default: 300, min: 1 },
	mode: { kind: "choice", options: ["luminance", "alpha"], default: "luminance" },
	invert: { kind: "choice", options: ["no", "yes"], default: "no" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	mask: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const runtime = shader.runtime;

export const transform = (inputs, data, { resource, invalidate }) => {
	if (!runtime) return { marks: [] };
	const gl = resource("gl", runtime, (created) => created.dispose());
	const { width, height } = inputs;
	gl.render({
		redraw: invalidate,
		fragment: FRAGMENT,
		marks: (inputs.marks ?? []).flat(Infinity),
		textures: { uMask: (inputs.mask ?? []).flat(Infinity) },
		width,
		height,
		resolution: data.resolution,
		uniforms: { uAlpha: data.mode === "alpha" ? 1 : 0, uInvert: data.invert === "yes" ? 1 : 0 },
	});
	return { marks: [bitmapMark(gl.canvas, { x: 0, y: 0, width, height })] };
};

// Both textures are premultiplied, so the mask's rgb already falls to black where it is transparent.
const FRAGMENT = `precision mediump float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform sampler2D uMask;
uniform float uAlpha;
uniform float uInvert;

void main() {
	vec4 m = texture2D(uMask, vUv);
	float keep = mix(dot(m.rgb, vec3(0.299, 0.587, 0.114)), m.a, uAlpha);
	keep = mix(keep, 1.0 - keep, uInvert);
	gl_FragColor = texture2D(uTexture, vUv) * clamp(keep, 0.0, 1.0);
}
`;
