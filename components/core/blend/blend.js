// Core blend paints marks through the shared bounded shader runtime.
import { effectTransform } from "@lp/sdk/shader.js";

// A blend: the marks wired into `layer` laid over the marks it receives in a blend mode, the way
// a layer sits over the one below it in an image editor. The modes are the standard (CSS and
// Photoshop) ones:
//   normal, multiply, screen, overlay, darken, lighten, color-dodge, color-burn, hard-light,
//   soft-light, difference, exclusion, add
// `opacity` fades the layer, 0 to 1. Where either is transparent the other shows as it is.
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0); the layer is
// drawn over the same area. The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./blend.svg";

export const MODES = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "add"];

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	mode: { kind: "choice", options: MODES, default: "multiply" },
	opacity: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	resolution: { kind: "number", default: 0.5, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	layer: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	opacity: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const uniforms = (inputs, data) => ({
	uMode: Math.max(0, MODES.indexOf(data.mode)),
	uOpacity: inputs.opacity,
});

export const transform = effectTransform({ fragment: fragment(), uniforms, textures: (inputs) => ({ uLayer: inputs.layer }) });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform sampler2D uLayer;
uniform float uMode;
uniform float uOpacity;

float dodge(float b, float s) { return b <= 0.0 ? 0.0 : (s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s))); }
float burn(float b, float s) { return b >= 1.0 ? 1.0 : (s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s)); }
float hard(float b, float s) { return s <= 0.5 ? b * 2.0 * s : 1.0 - (1.0 - b) * (1.0 - (2.0 * s - 1.0)); }
float soft(float b, float s) {
	float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
	return s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * (d - b);
}

// The mode's colour for backdrop b and source s, both unpremultiplied.
vec3 mixed(vec3 b, vec3 s) {
	if (uMode < 0.5) return s;
	if (uMode < 1.5) return b * s;
	if (uMode < 2.5) return b + s - b * s;
	if (uMode < 3.5) return vec3(hard(s.r, b.r), hard(s.g, b.g), hard(s.b, b.b));
	if (uMode < 4.5) return min(b, s);
	if (uMode < 5.5) return max(b, s);
	if (uMode < 6.5) return vec3(dodge(b.r, s.r), dodge(b.g, s.g), dodge(b.b, s.b));
	if (uMode < 7.5) return vec3(burn(b.r, s.r), burn(b.g, s.g), burn(b.b, s.b));
	if (uMode < 8.5) return vec3(hard(b.r, s.r), hard(b.g, s.g), hard(b.b, s.b));
	if (uMode < 9.5) return vec3(soft(b.r, s.r), soft(b.g, s.g), soft(b.b, s.b));
	if (uMode < 10.5) return abs(b - s);
	if (uMode < 11.5) return b + s - 2.0 * b * s;
	return min(b + s, 1.0);
}

void main() {
	vec4 backdrop = texture2D(uTexture, vUv);
	vec4 source = texture2D(uLayer, vUv) * uOpacity;
	vec3 b = backdrop.rgb / max(backdrop.a, 0.0001);
	vec3 s = source.rgb / max(source.a, 0.0001);
	// Separable compositing (W3C Compositing and Blending), premultiplied.
	vec3 rgb = source.rgb * (1.0 - backdrop.a) + backdrop.rgb * (1.0 - source.a) + source.a * backdrop.a * clamp(mixed(b, s), 0.0, 1.0);
	gl_FragColor = vec4(rgb, source.a + backdrop.a * (1.0 - source.a));
}
`;
}
