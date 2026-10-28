import { bitmapMark } from "../../core/bitmap.js";
import { lensBlurHandle } from "./lens-blur-handle.js";
import { irisScale, irisDrag, originOf } from "./iris.js";

// A lens blur: the marks it receives, rasterised and blurred the way a camera lens does, come out as
// one image mark (ADR 0009). Unlike a gaussian, each point of light spreads into the shape of the
// lens's iris, so bright spots bloom into discs (or polygons, with `blades`). The parameters follow
// Photoshop's Lens Blur:
//   radius      the iris radius, in points
//   blades      the iris shape: 0 is a circle, 3 and up are polygons with that many sides
//   curvature   how far a polygon's sides bow out toward a circle, 0 to 1
//   rotation    turns the iris, in degrees
//   brightness  how much the specular highlights are boosted, 0 to 1
//   threshold   the brightness above which a pixel counts as a highlight, 0 to 1
//   originX/Y   the focal point, in the marks' coordinates (the middle of the area when unset)
//   focus       the distance from the origin at which the blur reaches its full radius; the origin
//               itself is sharp. 0 blurs the whole area alike.
// `width`/`height` are the size of the area blurred, in points, drawn from the marks' (0, 0).
//
// Its `handle` is the iris drawn at the origin: drag it to move the origin, or the dot on its rim to
// set the radius (and, for a polygon, the rotation), or the dot above it to set the focus distance,
// drawn as a ring; see lens-blur-handle.js.
// The GL runtime is the shader's, so off the browser the node outputs no marks.

import * as shader from "../shader/shader.js";

export const id = "lens-blur";
export const icon = "./lens-blur.svg";

const SAMPLES = 128;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	radius: { kind: "number", default: 8, min: 0 },
	blades: { kind: "number", default: 0, min: 0, step: 1 },
	curvature: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	rotation: { kind: "number", default: 0 },
	brightness: { kind: "number", default: 0.3, min: 0, max: 1, step: 0.01 },
	threshold: { kind: "number", default: 0.7, min: 0, max: 1, step: 0.01 },
	originX: { kind: "number", default: null, group: "focus" },
	originY: { kind: "number", default: null, group: "focus" },
	focus: { kind: "number", default: 0, min: 0, group: "focus" },
	resolution: { kind: "number", default: 1, min: 0.1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	width: { kind: "number" },
	height: { kind: "number" },
	radius: { kind: "number" },
	blades: { kind: "number" },
	curvature: { kind: "number" },
	rotation: { kind: "number" },
	brightness: { kind: "number" },
	threshold: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
	focus: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export { irisScale, irisDrag };

export const runtime = shader.runtime;

export const transform = (inputs, data, { resource, invalidate }) => {
	const handle = lensBlurHandle(inputs);
	if (!runtime) return { marks: [], handle };
	const gl = resource("gl", runtime, (created) => created.dispose());
	const last = resource("last", () => ({ outputs: null }));
	const { width, height } = inputs;
	try {
		gl.render({
			redraw: invalidate,
			fragment: fragment(),
			marks: inputs.marks.flat(Infinity),
			width,
			height,
			resolution: data.resolution,
			uniforms: {
				uRadius: Math.max(0, inputs.radius) * data.resolution,
				uBlades: Math.round(inputs.blades),
				uCurvature: inputs.curvature,
				uRotation: (inputs.rotation * Math.PI) / 180,
				uBrightness: inputs.brightness,
				uThreshold: inputs.threshold,
				uOriginX: originOf(inputs).x * data.resolution,
				uOriginY: originOf(inputs).y * data.resolution,
				uFocus: Math.max(0, inputs.focus) * data.resolution,
			},
		});
	} catch (error) {
		if (last.outputs) error.outputs = { ...last.outputs, handle };
		throw error;
	}
	last.outputs = { marks: [bitmapMark(gl.canvas, { x: 0, y: 0, width, height })] };
	return { ...last.outputs, handle };
};

function fragment() {
	return `precision highp float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uRadius;
uniform float uBlades;
uniform float uCurvature;
uniform float uRotation;
uniform float uBrightness;
uniform float uThreshold;
uniform float uOriginX;
uniform float uOriginY;
uniform float uFocus;

const float PI = 3.14159265;
const float GOLDEN = 2.39996323;

// The iris edge's distance from its centre, as a fraction of the radius, towards angle a.
float iris(float a) {
	if (uBlades < 3.0) return 1.0;
	float sector = 2.0 * PI / uBlades;
	float local = mod(a - uRotation, sector) - 0.5 * sector;
	float polygon = cos(PI / uBlades) / cos(local);
	return mix(polygon, 1.0, uCurvature);
}

void main() {
	float spread = uRadius;
	if (uFocus > 0.0) spread *= clamp(distance(vUv * uResolution, vec2(uOriginX, uOriginY)) / uFocus, 0.0, 1.0);
	if (spread < 0.5) {
		gl_FragColor = texture2D(uTexture, vUv);
		return;
	}
	vec4 sum = vec4(0.0);
	float total = 0.0;
	for (int i = 0; i < ${SAMPLES}; i++) {
		float t = (float(i) + 0.5) / ${SAMPLES}.0;
		float a = float(i) * GOLDEN;
		float r = sqrt(t) * spread * iris(a);
		vec4 s = texture2D(uTexture, vUv + vec2(cos(a), sin(a)) * r / uResolution);
		float luma = dot(s.rgb, vec3(0.299, 0.587, 0.114)) / max(s.a, 0.001);
		float w = 1.0 + uBrightness * 8.0 * smoothstep(uThreshold, min(1.0, uThreshold + 0.15), luma);
		sum += s * w;
		total += w;
	}
	gl_FragColor = sum / total;
}
`;
}
