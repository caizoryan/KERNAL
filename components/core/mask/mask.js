// A luminance or alpha mask rasterizes its two Mark inputs through the shared WebGL runtime.
import { defineShaderEffect } from "@lp/sdk/shader.js";
import { effectCanvas, inputsOf } from "@lp/sdk/schema.js";

export const icon = "./mask.svg";
export const schema = {
	width: effectCanvas.width,
	height: effectCanvas.height,
	resolution: effectCanvas.resolution,
	mode: { kind: "choice", options: ["luminance", "alpha"], default: "luminance", input: false },
	invert: { kind: "boolean", default: false, input: false },
};
export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true }, mask: { kind: "marks", collect: true } });
export const outputs = { marks: { kind: "marks" } };
export const handles = "none";

const FRAGMENT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform sampler2D uMask;
uniform float uAlpha;
uniform float uInvert;

void main() {
	vec4 mask = texture2D(uMask, vUv);
	float keep = mix(dot(mask.rgb, vec3(0.299, 0.587, 0.114)), mask.a, uAlpha);
	gl_FragColor = texture2D(uTexture, vUv) * clamp(mix(keep, 1.0 - keep, uInvert), 0.0, 1.0);
}
`;

export const transform = defineShaderEffect(
	() => FRAGMENT,
	({ mode, invert }) => ({ uAlpha: Number(mode === "alpha"), uInvert: Number(Boolean(invert)) }),
	({ mask }) => ({ uMask: (mask ?? []).flat(Infinity) }),
);
