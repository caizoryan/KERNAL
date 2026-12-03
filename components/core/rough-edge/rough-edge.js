// Core rough-edge paints marks through the shared bounded shader runtime.
import { effectTransform } from "@lp/sdk/shader.js";

// A rough edge: the marks it receives, rasterised, come out as solid shapes whose corners are
// rounded and whose outlines are bitten and frayed, like ink pressed through a coarse screen or
// paper cut with a dull blade. Each shape's opacity is blurred over a disc and cut back at its
// middle, which rounds convex and concave corners alike; the cut is read through a field of
// noise, which roughens the line. The parameters:
//   round       the corner radius, roughly, in points (0 keeps corners sharp)
//   roughness   how far the outline wanders, in points
//   grain       the size of the smallest bumps along the outline, in points
//   detail      how much of the roughness is fine bumps rather than broad wobble, 0 to 1
//   seed        a different seed is a different outline
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0).
// The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./rough-edge.svg";

const SAMPLES = 96;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	round: { kind: "number", default: 12, min: 0 },
	roughness: { kind: "number", default: 2.5, min: 0, step: 0.1 },
	grain: { kind: "number", default: 1.5, min: 0.2, step: 0.1 },
	detail: { kind: "number", default: 0.6, min: 0, max: 1, step: 0.01 },
	seed: { kind: "number", default: 0, step: 1 },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	round: { kind: "number" },
	roughness: { kind: "number" },
	grain: { kind: "number" },
	detail: { kind: "number" },
	seed: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const uniforms = (inputs, data) => ({
	uRound: Math.max(0, inputs.round) * data.resolution,
	uRoughness: Math.max(0, inputs.roughness) * data.resolution,
	uGrain: Math.max(0.2, inputs.grain) * data.resolution,
	uDetail: inputs.detail,
	uSeed: inputs.seed,
});

export const transform = effectTransform({ fragment: fragment(), uniforms });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uRound;
uniform float uRoughness;
uniform float uGrain;
uniform float uDetail;
uniform float uSeed;

const float GOLDEN = 2.39996323;

float hash(vec2 p) {
	vec3 q = fract(vec3(p.xyx + uSeed * 17.0) * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}

// Smooth value noise, -1 to 1.
float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x);
	float b = mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x);
	return mix(a, b, u.y) * 2.0 - 1.0;
}

// Four octaves from broad wobble (4 grains wide) down to single grains; detail weights the fine ones.
float fbm(vec2 p) {
	float total = 0.0;
	float norm = 0.0;
	float scale = 0.25;
	float weight = 1.0;
	for (int i = 0; i < 4; i++) {
		total += noise(p * scale + float(i) * 19.7) * weight;
		norm += weight;
		scale *= 2.0;
		weight *= mix(0.35, 1.2, uDetail);
	}
	return total / norm;
}

// The marks' colour and coverage averaged over a disc of radius uRound around a pixel.
vec4 covered(vec2 pixel) {
	if (uRound < 0.5) return texture2D(uTexture, pixel / uResolution);
	vec4 sum = vec4(0.0);
	for (int i = 0; i < ${SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${SAMPLES}.0;
		float a = float(i) * GOLDEN;
		sum += texture2D(uTexture, (pixel + vec2(cos(a), sin(a)) * sqrt(t) * uRound) / uResolution);
	}
	return sum / ${SAMPLES}.0;
}

void main() {
	vec2 pixel = vUv * uResolution;
	vec2 at = pixel / uGrain;
	vec2 wander = vec2(fbm(at), fbm(at + vec2(41.3, 17.9))) * uRoughness;
	vec4 s = covered(pixel + wander);
	// A blurred straight edge rises from 0 to 1 over about the corner radius; cut it within a pixel.
	float band = clamp(0.7 / max(uRound, 1.0), 0.02, 0.5);
	float alpha = smoothstep(0.5 - band, 0.5 + band, s.a);
	// Colour comes from the marks as drawn where they cover the pixel, so neighbouring colours stay
	// crisp; the blurred colour only fills what the rounding adds (inner corners, gaps closed).
	vec4 own = texture2D(uTexture, (pixel + wander) / uResolution);
	vec3 blurred = s.a > 0.0 ? s.rgb / s.a : vec3(0.0);
	vec3 colour = mix(blurred, own.a > 0.0 ? own.rgb / own.a : blurred, smoothstep(0.0, 0.5, own.a));
	gl_FragColor = vec4(colour * alpha, alpha);
}
`;
}
