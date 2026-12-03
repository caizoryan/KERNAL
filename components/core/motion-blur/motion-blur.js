// Core motion-blur paints marks through the shared bounded shader runtime.
import { effectTransform, radians } from "@lp/sdk/shader.js";

// A motion blur: the marks it receives smeared along a direction, as a camera sees things that move
// while its shutter is open. The parameters:
//   angle      the direction of the movement, in degrees (0 is to the right)
//   distance   how far things move while the shutter is open, in points
//   align      "centre" smears both ways, "trail" leaves a trail behind the movement
//   falloff    how quickly a trail fades along its length, 0 (evenly) and up
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0).
// The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./motion-blur.svg";

const SAMPLES = 64;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	angle: { kind: "number", default: 0 },
	distance: { kind: "number", default: 60, min: 0 },
	align: { kind: "choice", options: ["centre", "trail"], default: "centre" },
	falloff: { kind: "number", default: 0, min: 0, step: 0.05 },
	resolution: { kind: "number", default: 0.5, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	angle: { kind: "number" },
	distance: { kind: "number" },
	falloff: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const uniforms = (inputs, data) => ({
	uAngle: radians(inputs.angle),
	uDistance: Math.max(0, inputs.distance) * data.resolution,
	uTrail: data.align === "trail" ? 1 : 0,
	uFalloff: Math.max(0, inputs.falloff),
});

export const transform = effectTransform({ fragment: fragment(), uniforms });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uAngle;
uniform float uDistance;
uniform float uTrail;
uniform float uFalloff;

void main() {
	if (uDistance < 0.5) {
		gl_FragColor = texture2D(uTexture, vUv);
		return;
	}
	vec2 travel = vec2(cos(uAngle), sin(uAngle)) * uDistance / uResolution;
	// Each pixel starts its samples a little along, so the steps between them read as grain, not copies.
	float jitter = fract(sin(dot(vUv * uResolution, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
	vec4 sum = vec4(0.0);
	float total = 0.0;
	for (int i = 0; i < ${SAMPLES}; i++) {
		float t = (float(i) + 0.5 + jitter) / ${SAMPLES}.0;
		// Along the movement: -0.5 to 0.5 centred, or 0 (where it is now) to 1 (where it was) for a trail.
		float along = mix(t - 0.5, t, uTrail);
		float w = exp(-uFalloff * 3.0 * mix(abs(along) * 2.0, along, uTrail));
		vec2 uv = vUv - travel * along;
		// Past the area's edge there is nothing, rather than its edge pixel stretched on forever.
		vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
		sum += texture2D(uTexture, uv) * w * inside.x * inside.y;
		total += w;
	}
	gl_FragColor = sum / total;
}
`;
}
