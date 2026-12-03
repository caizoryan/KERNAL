// Core glass paints marks through the shared bounded shader runtime.
import { effectTransform, colourUniforms, radians } from "@lp/sdk/shader.js";

// A glass: panes of glass laid over the marks it receives. Wire the panes' shapes into `shape`
// (any marks; their opacity is the glass) or leave it empty for one pane over the whole area.
// Through a pane the marks are frosted, bent at its bevelled edges into rainbow fringes, and
// tinted; its rim catches the light. The parameters:
//   frost        how much the glass blurs what is behind it, in points
//   refraction   how far the bevel bends the light, in points
//   bevel        how wide the bevel is, in points
//   dispersion   how far the bevel splits the light into colours, in points
//   ribs         the spacing of fluted ribs across the glass, in points (0: flat glass)
//   ribAngle     the direction the ribs run across, in degrees
//   ribDepth     how far each rib bends the light, in points
//   tint         the glass's colour, laid on by `tintAmount` 0 to 1
//   brightness   how much light the glass lets through (1 all of it)
//   sheen        how much brighter the glass grows towards the light, across the area, 0 and up
//   edge         how brightly the rim catches the light, 0 and up, in `edgeColour`
//   lightAngle   where the light comes from, in degrees, for the rim and the shadow
//   shadow       how much the bevel away from the light darkens, and the shadow the pane casts
//                past those edges, 0 to 1
//   halo         how much the edge colour spills out past a pane's edges, most past those facing
//                the light, 0 and up
//   opacity      how much the glass replaces what is behind it, 0 to 1
// `width`/`height` are the size of the area, in points, drawn from the marks' (0, 0); the shapes
// are drawn over the same area. The GL runtime is the shader's, so off the browser the node outputs no marks.

export const icon = "./glass.svg";

const BEVEL_SAMPLES = 64;
const FROST_SAMPLES = 32;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	frost: { kind: "number", default: 20, min: 0 },
	refraction: { kind: "number", default: 30 },
	bevel: { kind: "number", default: 40, min: 1 },
	dispersion: { kind: "number", default: 12, min: 0 },
	ribs: { kind: "number", default: 0, min: 0 },
	ribAngle: { kind: "number", default: 0 },
	ribDepth: { kind: "number", default: 10 },
	tint: { kind: "colour", default: "#ffffff", group: "style" },
	tintAmount: { kind: "number", default: 0, min: 0, max: 1, step: 0.01, group: "style" },
	brightness: { kind: "number", default: 1, min: 0, step: 0.05, group: "style" },
	sheen: { kind: "number", default: 0, min: 0, step: 0.05, group: "style" },
	edge: { kind: "number", default: 0.6, min: 0, step: 0.05, group: "style" },
	edgeColour: { kind: "colour", default: "#ffffff", group: "style" },
	lightAngle: { kind: "number", default: -45 },
	shadow: { kind: "number", default: 0.4, min: 0, max: 1, step: 0.01 },
	halo: { kind: "number", default: 0, min: 0, step: 0.05, group: "style" },
	opacity: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	resolution: { kind: "number", default: 0.5, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	shape: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	frost: { kind: "number" },
	refraction: { kind: "number" },
	bevel: { kind: "number" },
	dispersion: { kind: "number" },
	ribs: { kind: "number" },
	ribAngle: { kind: "number" },
	ribDepth: { kind: "number" },
	tint: { kind: "colour" },
	tintAmount: { kind: "number" },
	brightness: { kind: "number" },
	sheen: { kind: "number" },
	edge: { kind: "number" },
	edgeColour: { kind: "colour" },
	lightAngle: { kind: "number" },
	shadow: { kind: "number" },
	halo: { kind: "number" },
	opacity: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

const hasShape = (inputs) => (inputs.shape ?? []).flat(Infinity).length > 0;

export const uniforms = (inputs, data) => ({
	uFrost: Math.max(0, inputs.frost) * data.resolution,
	uRefraction: inputs.refraction * data.resolution,
	uBevel: Math.max(1, inputs.bevel) * data.resolution,
	uDispersion: Math.max(0, inputs.dispersion) * data.resolution,
	uRibs: Math.max(0, inputs.ribs) * data.resolution,
	uRibAngle: radians(inputs.ribAngle),
	uRibDepth: inputs.ribDepth * data.resolution,
	uTintAmount: inputs.tintAmount,
	uBrightness: inputs.brightness,
	uSheen: Math.max(0, inputs.sheen),
	uEdge: inputs.edge,
	uLightAngle: radians(inputs.lightAngle),
	uShadow: inputs.shadow,
	uHalo: Math.max(0, inputs.halo),
	uOpacity: inputs.opacity,
	uShaped: hasShape(inputs) ? 1 : 0,
	...colourUniforms("uTint", inputs.tint),
	...colourUniforms("uEdge", inputs.edgeColour),
});

export const transform = effectTransform({ fragment: fragment(), uniforms, textures: (inputs) => ({ uShape: inputs.shape }) });

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform sampler2D uShape;
uniform vec2 uResolution;
uniform float uFrost;
uniform float uRefraction;
uniform float uBevel;
uniform float uDispersion;
uniform float uRibs;
uniform float uRibAngle;
uniform float uRibDepth;
uniform float uTintAmount;
uniform float uBrightness;
uniform float uSheen;
uniform float uEdge;
uniform float uLightAngle;
uniform float uShadow;
uniform float uOpacity;
uniform float uHalo;
uniform float uShaped;
uniform float uTintR;
uniform float uTintG;
uniform float uTintB;
uniform float uEdgeR;
uniform float uEdgeG;
uniform float uEdgeB;

const float GOLDEN = 2.39996323;

float pane(vec2 uv) {
	if (uShaped > 0.5) return texture2D(uShape, uv).a;
	vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
	return inside.x * inside.y;
}

void main() {
	vec4 behind = texture2D(uTexture, vUv);
	float here = pane(vUv);
	if (here < 0.002 && uHalo <= 0.0 && uShadow <= 0.0) {
		gl_FragColor = behind;
		return;
	}
	vec2 p = vUv * uResolution;
	// Each pixel turns its frost pattern a little, so the steps between samples read as grain, not bands.
	float turn = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) * 0.4;

	// The bevel: how much of the pane is around this pixel, and which way its inside lies. Its
	// pattern stays still: the bevel bends the light, so noise here would scatter it into sand.
	float cover = 0.0;
	vec2 inward = vec2(0.0);
	for (int i = 0; i < ${BEVEL_SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${BEVEL_SAMPLES}.0;
		float a = float(i) * GOLDEN;
		vec2 d = vec2(cos(a), sin(a)) * sqrt(t);
		float s = pane(vUv + d * uBevel / uResolution);
		cover += s;
		inward += d * s;
	}
	cover /= ${BEVEL_SAMPLES}.0;
	inward /= ${BEVEL_SAMPLES}.0;
	vec2 normal = length(inward) > 0.0001 ? normalize(inward) : vec2(0.0);
	vec2 light = vec2(cos(uLightAngle), sin(uLightAngle));
	float facing = dot(-normal, light);
	vec3 edgeColour = vec3(uEdgeR, uEdgeG, uEdgeB);

	// Outside a pane, its halo: light spilling past the edges that face the light, and a shadow
	// falling past the others.
	float near = pow(clamp(cover * 2.0, 0.0, 1.0), 2.0) * (1.0 - here);
	float spill = clamp(uHalo * near * (0.3 + 0.7 * clamp(facing * 0.5 + 0.5, 0.0, 1.0)), 0.0, 1.0);
	float shade = clamp(uShadow * near * clamp(-facing, 0.0, 1.0), 0.0, 1.0);
	vec4 outside = vec4(mix(behind.rgb * (1.0 - shade), edgeColour * max(behind.a, spill), spill), max(behind.a, spill));
	if (here < 0.002) {
		gl_FragColor = outside;
		return;
	}
	float rim = 1.0 - smoothstep(0.35, 1.0, cover);

	// The light bends towards the inside at the bevel, and across the ribs.
	vec2 offset = -normal * rim * rim * uRefraction;
	if (uRibs > 0.0) {
		vec2 across = vec2(cos(uRibAngle), sin(uRibAngle));
		float phase = dot(p, across) / uRibs * 6.2831853;
		offset += across * sin(phase) * uRibDepth;
	}
	vec2 split = (length(offset) > 0.0001 ? normalize(offset) : normal) * uDispersion * (0.3 + rim);

	vec3 seen = vec3(0.0);
	for (int i = 0; i < ${FROST_SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${FROST_SAMPLES}.0;
		float a = float(i) * GOLDEN + turn;
		vec2 at = p + offset + vec2(cos(a), sin(a)) * sqrt(t) * uFrost;
		seen.r += texture2D(uTexture, (at - split) / uResolution).r;
		seen.g += texture2D(uTexture, at / uResolution).g;
		seen.b += texture2D(uTexture, (at + split) / uResolution).b;
	}
	seen /= ${FROST_SAMPLES}.0;

	vec3 tint = vec3(uTintR, uTintG, uTintB);
	vec3 glass = mix(seen, seen * tint * 1.6 + tint * 0.08, uTintAmount) * uBrightness;
	glass *= max(0.0, 1.0 + uSheen * dot(vUv - 0.5, light) * 1.4);
	glass *= 1.0 - uShadow * rim * clamp(-facing, 0.0, 1.0);
	glass += edgeColour * uEdge * pow(rim, 3.0) * (0.35 + 0.65 * clamp(facing, 0.0, 1.0));

	float amount = clamp(here * uOpacity, 0.0, 1.0);
	float alpha = max(outside.a, amount);
	gl_FragColor = vec4(mix(outside.rgb, min(glass, vec3(1.0)) * alpha, amount), alpha);
}
`;
}
