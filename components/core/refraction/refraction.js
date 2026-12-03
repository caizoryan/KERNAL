// Core refraction paints marks through the shared bounded shader runtime.
import { effectTransform, radians } from "@lp/sdk/shader.js";

// A refraction: the marks it receives seen through a prism. Light is smeared along a direction and
// split into its spectrum as it goes, so edges grow rainbow fringes and colour streaks across the
// area; a ripple can bend the light on the way. The parameters:
//   angle       the direction the light is smeared in, in degrees (0 is to the right)
//   length      how far it is smeared, in points
//   dispersion  how far apart the spectrum spreads across it, in points (0: no rainbow)
//   spectrum    how strongly the colours are separated, 0 (white light) to 1 (pure hues)
//   falloff     how quickly the smear fades along its length, 0 (evenly) and up
//   ripple      how far a wave bends the light sideways, in points
//   frequency   the wave's frequency, in waves per 1000 points
//   radial      0 smears along `angle`, 1 smears outwards from the origin, between blends them
//   originX/Y   the origin of a radial smear, in the marks' coordinates (the middle when unset)
//   mix         how much of the refracted light replaces the marks, 0 to 1
// Wire a `time` node to move the ripple. `width`/`height` are the size of the area, in points,
// drawn from the marks' (0, 0). The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./refraction.svg";

const SAMPLES = 64;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	angle: { kind: "number", default: -20 },
	length: { kind: "number", default: 60, min: 0 },
	dispersion: { kind: "number", default: 24, min: 0 },
	spectrum: { kind: "number", default: 0.8, min: 0, max: 1, step: 0.01 },
	falloff: { kind: "number", default: 1, min: 0, step: 0.05 },
	ripple: { kind: "number", default: 0, min: 0 },
	frequency: { kind: "number", default: 4, min: 0, step: 0.1 },
	radial: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	originX: { kind: "number", default: null, group: "focus" },
	originY: { kind: "number", default: null, group: "focus" },
	mix: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	resolution: { kind: "number", default: 0.5, min: 0.1 },
	time: { kind: "number", default: 0 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	angle: { kind: "number" },
	length: { kind: "number" },
	dispersion: { kind: "number" },
	spectrum: { kind: "number" },
	falloff: { kind: "number" },
	ripple: { kind: "number" },
	frequency: { kind: "number" },
	radial: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
	mix: { kind: "number" },
	time: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const uniforms = (inputs, data) => ({
	uAngle: radians(inputs.angle),
	uLength: Math.max(0, inputs.length) * data.resolution,
	uDispersion: Math.max(0, inputs.dispersion) * data.resolution,
	uSpectrum: inputs.spectrum,
	uFalloff: Math.max(0, inputs.falloff),
	uRipple: Math.max(0, inputs.ripple) * data.resolution,
	uFrequency: inputs.frequency / 1000 / data.resolution,
	uRadial: inputs.radial,
	uOriginX: (inputs.originX ?? inputs.width / 2) * data.resolution,
	uOriginY: (inputs.originY ?? inputs.height / 2) * data.resolution,
	uMix: inputs.mix,
});

export const transform = effectTransform({ fragment: fragment(), uniforms });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uTime;
uniform float uAngle;
uniform float uLength;
uniform float uDispersion;
uniform float uSpectrum;
uniform float uFalloff;
uniform float uRipple;
uniform float uFrequency;
uniform float uRadial;
uniform float uOriginX;
uniform float uOriginY;
uniform float uMix;

// The colour of light at position w along the spectrum, 0 (red) to 1 (violet), each channel
// integrating to about the same over the spectrum so white light stays white.
vec3 spectral(float w) {
	vec3 c = clamp(vec3(
		1.0 - abs(w - 0.15) * 3.4 + max(0.0, 0.25 - abs(w - 0.95) * 2.0),
		1.0 - abs(w - 0.45) * 3.4,
		1.0 - abs(w - 0.8) * 3.4
	), 0.0, 1.0);
	return c;
}

void main() {
	vec2 p = vUv * uResolution;
	vec2 linear = vec2(cos(uAngle), sin(uAngle));
	vec2 outward = p - vec2(uOriginX, uOriginY);
	outward = length(outward) > 0.001 ? normalize(outward) : linear;
	vec2 dir = normalize(mix(linear, outward, uRadial) + vec2(1e-5));
	vec2 side = vec2(-dir.y, dir.x);
	float bend = uRipple * sin(dot(p, side) * uFrequency * 6.2831853 + uTime * 1.5);

	vec3 sum = vec3(0.0);
	vec3 total = vec3(0.0);
	float alpha = 0.0;
	float alphaTotal = 0.0;
	for (int i = 0; i < ${SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${SAMPLES}.0;
		float w = fract(float(i) * 0.6180340);
		vec2 offset = dir * (t * uLength + (w - 0.5) * uDispersion) + side * bend * t;
		vec4 s = texture2D(uTexture, vUv - offset / uResolution);
		float fade = exp(-uFalloff * 3.0 * t);
		vec3 hue = mix(vec3(1.0), spectral(w), uSpectrum) * fade;
		sum += s.rgb * hue;
		total += hue;
		alpha += s.a * fade;
		alphaTotal += fade;
	}
	vec4 refracted = vec4(sum / total, alpha / alphaTotal);
	refracted.rgb = min(refracted.rgb, vec3(refracted.a));
	gl_FragColor = mix(texture2D(uTexture, vUv), refracted, uMix);
}
`;
}
