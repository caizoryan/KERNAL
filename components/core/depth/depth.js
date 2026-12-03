// Core depth paints marks through the shared bounded shader runtime.
import { effectTransform, colourUniforms, radians } from "@lp/sdk/shader.js";

// A depth: the marks it receives given distance, as a camera with a shallow focus and a little
// atmosphere sees them. Each pixel has a depth, 0 (near) to 1 (far): from a `depth` map wired in
// (its brightness, white far), or else a gradient across the area at `angle`, from `near` to
// `far`. Pixels away from the `focus` depth blur, and far pixels fade into a haze. The parameters:
//   radius      the blur at its widest, in points
//   focus       the depth that is sharp, 0 to 1
//   range       how far either side of the focus stays sharp, 0 to 1
//   angle       the direction the depth gradient runs from near to far, in degrees (90: downwards)
//   near/far    where across the area the gradient starts and ends, 0 to 1
//   haze        how much far pixels fade into `hazeColour`, 0 to 1
//   darken      how much near pixels fall into shadow, 0 to 1
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0); a depth map
// is drawn over the same area. The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./depth.svg";

const SAMPLES = 96;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	radius: { kind: "number", default: 30, min: 0 },
	focus: { kind: "number", default: 0.5, min: 0, max: 1, step: 0.01, group: "focus" },
	range: { kind: "number", default: 0.1, min: 0, max: 1, step: 0.01, group: "focus" },
	angle: { kind: "number", default: 90 },
	near: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	far: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	haze: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	hazeColour: { kind: "colour", default: "#1a1030", group: "style" },
	darken: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	resolution: { kind: "number", default: 0.5, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	depth: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	radius: { kind: "number" },
	focus: { kind: "number" },
	range: { kind: "number" },
	angle: { kind: "number" },
	near: { kind: "number" },
	far: { kind: "number" },
	haze: { kind: "number" },
	hazeColour: { kind: "colour" },
	darken: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

const hasDepthMap = (inputs) => (inputs.depth ?? []).flat(Infinity).length > 0;

export const uniforms = (inputs, data) => ({
	uRadius: Math.max(0, inputs.radius) * data.resolution,
	uFocus: inputs.focus,
	uRange: Math.max(0, inputs.range),
	uAngle: radians(inputs.angle),
	uNear: inputs.near,
	uFar: inputs.far,
	uHaze: inputs.haze,
	uDarken: inputs.darken,
	uMapped: hasDepthMap(inputs) ? 1 : 0,
	...colourUniforms("uHaze", inputs.hazeColour),
});

export const transform = effectTransform({ fragment: fragment(), uniforms, textures: (inputs) => ({ uDepth: inputs.depth }) });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform sampler2D uDepth;
uniform vec2 uResolution;
uniform float uRadius;
uniform float uFocus;
uniform float uRange;
uniform float uAngle;
uniform float uNear;
uniform float uFar;
uniform float uHaze;
uniform float uDarken;
uniform float uMapped;
uniform float uHazeR;
uniform float uHazeG;
uniform float uHazeB;

const float GOLDEN = 2.39996323;

float depthAt(vec2 uv) {
	if (uMapped > 0.5) return dot(texture2D(uDepth, uv).rgb, vec3(0.299, 0.587, 0.114));
	vec2 dir = vec2(cos(uAngle), sin(uAngle));
	// Where uv falls along dir across the unit square, 0 to 1.
	float lo = min(0.0, dir.x) + min(0.0, dir.y);
	float hi = max(0.0, dir.x) + max(0.0, dir.y);
	float along = (dot(uv, dir) - lo) / max(hi - lo, 0.0001);
	return clamp((along - uNear) / max(uFar - uNear, 0.0001), 0.0, 1.0);
}

float blurOf(float d) {
	return smoothstep(uRange, uRange + 0.25, abs(d - uFocus)) * uRadius;
}

void main() {
	float d = depthAt(vUv);
	float spread = blurOf(d);
	vec4 colour = texture2D(uTexture, vUv);
	if (spread >= 0.5) {
		vec4 sum = vec4(0.0);
		float total = 0.0;
		for (int i = 0; i < ${SAMPLES}; i++) {
			float t = (float(i) + 0.5) / ${SAMPLES}.0;
			float a = float(i) * GOLDEN;
			vec2 uv = vUv + vec2(cos(a), sin(a)) * sqrt(t) * spread / uResolution;
			// A sharper sample in front of the focus does not bleed into a blurred one behind it.
			float w = clamp(blurOf(depthAt(uv)) / max(spread, 0.001) + 0.25, 0.0, 1.0);
			sum += texture2D(uTexture, uv) * w;
			total += w;
		}
		colour = sum / max(total, 0.0001);
	}
	vec3 haze = vec3(uHazeR, uHazeG, uHazeB) * colour.a;
	colour.rgb = mix(colour.rgb, haze, uHaze * smoothstep(0.3, 1.0, d));
	colour.rgb *= 1.0 - uDarken * (1.0 - smoothstep(0.0, 0.6, d));
	gl_FragColor = colour;
}
`;
}
