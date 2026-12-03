// Core glow paints marks through the shared bounded shader runtime.
import { effectTransform, colourUniforms } from "@lp/sdk/shader.js";

// A glow: the bright parts of the marks it receives spread out as light and are added back over
// them, the way light blooms through a lens or a sheet of frosted glass. The parameters:
//   radius      how far the light spreads, in points
//   threshold   the brightness, 0 to 1, above which a pixel gives off light (0: all of it)
//   softness    how gradually light starts past the threshold, 0 to 1
//   intensity   how much light is added back, 0 and up
//   saturation  how much the glow's colour is pushed (1 keeps it, 0 is grey, above 1 richer)
//   tint        a colour the glow is turned towards, by `tintAmount` 0 to 1
//   blend       "screen" lays the light over softly, "add" burns it in
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0).
// The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./glow.svg";

const SAMPLES = 96;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	radius: { kind: "number", default: 40, min: 0 },
	threshold: { kind: "number", default: 0.4, min: 0, max: 1, step: 0.01 },
	softness: { kind: "number", default: 0.3, min: 0, max: 1, step: 0.01 },
	intensity: { kind: "number", default: 1, min: 0, step: 0.05 },
	saturation: { kind: "number", default: 1.2, min: 0, step: 0.05 },
	tint: { kind: "colour", default: "#ffffff", group: "style" },
	tintAmount: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	blend: { kind: "choice", options: ["screen", "add"], default: "screen" },
	resolution: { kind: "number", default: 0.5, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	radius: { kind: "number" },
	threshold: { kind: "number" },
	softness: { kind: "number" },
	intensity: { kind: "number" },
	saturation: { kind: "number" },
	tint: { kind: "colour" },
	tintAmount: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const uniforms = (inputs, data) => ({
	uRadius: Math.max(0, inputs.radius) * data.resolution,
	uThreshold: inputs.threshold,
	uSoftness: Math.max(0.001, inputs.softness),
	uIntensity: inputs.intensity,
	uSaturation: inputs.saturation,
	uTintAmount: inputs.tintAmount,
	uAdd: data.blend === "add" ? 1 : 0,
	...colourUniforms("uTint", inputs.tint),
});

export const transform = effectTransform({ fragment: fragment(), uniforms });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uRadius;
uniform float uThreshold;
uniform float uSoftness;
uniform float uIntensity;
uniform float uSaturation;
uniform float uTintAmount;
uniform float uAdd;
uniform float uTintR;
uniform float uTintG;
uniform float uTintB;

const float GOLDEN = 2.39996323;

vec3 bright(vec4 s) {
	vec3 c = s.rgb;
	float luma = dot(c, vec3(0.299, 0.587, 0.114));
	return c * smoothstep(uThreshold, uThreshold + uSoftness, max(max(c.r, c.g), c.b) * 0.6 + luma * 0.4);
}

void main() {
	vec4 base = texture2D(uTexture, vUv);
	vec3 light = vec3(0.0);
	float total = 0.0;
	for (int i = 0; i < ${SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${SAMPLES}.0;
		float a = float(i) * GOLDEN;
		float r = sqrt(t) * uRadius;
		float w = exp(-3.0 * t);
		light += bright(texture2D(uTexture, vUv + vec2(cos(a), sin(a)) * r / uResolution)) * w;
		total += w;
	}
	light /= total;
	float grey = dot(light, vec3(0.299, 0.587, 0.114));
	light = max(mix(vec3(grey), light, uSaturation), 0.0);
	light = mix(light, grey * vec3(uTintR, uTintG, uTintB) * 1.5, uTintAmount) * uIntensity;
	vec3 lit = uAdd > 0.5 ? base.rgb + light : 1.0 - (1.0 - base.rgb) * (1.0 - clamp(light, 0.0, 1.0));
	gl_FragColor = vec4(lit, max(base.a, clamp(grey * uIntensity, 0.0, 1.0)));
}
`;
}
