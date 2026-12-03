// Core shader runs a fragment program over the input marks at a bounded texture size.

import { translation } from "@lp/sdk/geometry.js";
import { effectCanvas, inputsOf } from "@lp/sdk/schema.js";
import { defineShaderEffect } from "@lp/sdk/shader.js";

export const icon = "./shader.svg";
export const schema = {
	...effectCanvas,
	fragment: { kind: "string", multiline: true, input: false, default: `precision mediump float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform float uTime;
void main() {
	vec2 uv = vUv + vec2(sin(vUv.y * 24.0 + uTime * 2.0) * 0.01, 0.0);
	gl_FragColor = texture2D(uTexture, uv);
}` },
	time: { kind: "number", default: 0 },
};
export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });
export const outputs = { marks: { kind: "marks" } };
export const transform = defineShaderEffect(({ fragment }) => fragment);
export const handleMatrix = (inputs, data) => {
	const { x, y } = { ...data, ...inputs };
	return translation(x, y);
};
