// Core chromatic paints marks through the shared bounded shader runtime.
import { effectTransform, radians } from "@lp/sdk/shader.js";

// A chromatic aberration: the marks it receives seen through a lens that does not bring every colour
// to the same place, so red and blue slip apart from green and high-contrast edges grow thin red and
// blue fringes. The parameters:
//   amount     how far red and blue slip, in points, at their widest
//   radial     0 slips them along `angle` everywhere, 1 outwards from the origin, growing towards
//              the edges of the area as a lens does; between blends them
//   angle      the direction of a straight slip, in degrees
//   originX/Y  the lens's centre, in the marks' coordinates (the middle of the area when unset)
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0).
// The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./chromatic.svg";

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	amount: { kind: "number", default: 4, min: 0, step: 0.5 },
	radial: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	angle: { kind: "number", default: 0 },
	originX: { kind: "number", default: null, group: "focus" },
	originY: { kind: "number", default: null, group: "focus" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	amount: { kind: "number" },
	radial: { kind: "number" },
	angle: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const uniforms = (inputs, data) => ({
	uAmount: Math.max(0, inputs.amount) * data.resolution,
	uRadial: inputs.radial,
	uAngle: radians(inputs.angle),
	uOriginX: (inputs.originX ?? inputs.width / 2) * data.resolution,
	uOriginY: (inputs.originY ?? inputs.height / 2) * data.resolution,
});

export const transform = effectTransform({ fragment: fragment(), uniforms });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uAmount;
uniform float uRadial;
uniform float uAngle;
uniform float uOriginX;
uniform float uOriginY;

void main() {
	vec2 p = vUv * uResolution;
	vec2 centre = vec2(uOriginX, uOriginY);
	// Outwards from the centre, reaching 1 at the area's farthest corner from it.
	vec2 reach = max(centre, uResolution - centre);
	vec2 outward = (p - centre) / length(reach);
	vec2 slip = mix(vec2(cos(uAngle), sin(uAngle)), outward, uRadial) * uAmount / uResolution;
	vec4 g = texture2D(uTexture, vUv);
	vec4 r = texture2D(uTexture, vUv - slip);
	vec4 b = texture2D(uTexture, vUv + slip);
	float alpha = max(g.a, max(r.a, b.a));
	gl_FragColor = vec4(r.r, g.g, b.b, alpha);
}
`;
}
