import { translation } from "../../core/handles.js";
import { loadDisplay } from "../../core/display.js";
import { bitmapMark } from "../../core/bitmap.js";

// A shader: the marks it receives, rasterised and run through a fragment shader, come out as one
// image mark whose pixels are a bitmap (ADR 0009). The pixels stay in a canvas the node owns
// (`context.resource`), so an animated shader redraws without copying or encoding anything.
//
// `fragment` is GLSL ES 1.00 (WebGL 1). The vertex shader is fixed; the fragment shader sees:
//   varying   vec2      vUv          position in the output: (0, 0) top-left, (1, 1) bottom-right
//   uniform   sampler2D uTexture     the input marks drawn at the output size, premultiplied alpha
//   uniform   float     uTime        the `time` input, in seconds (wire a `time` node to animate)
//   uniform   vec2      uResolution  the output size in pixels
// and writes gl_FragColor (premultiplied alpha). `width`/`height` are the output's size in
// points, `resolution` the pixels per point it is computed at, `x`/`y` where the image is placed.
//
// The WebGL runtime is browser-only and loads lazily, so this module imports on the server and in
// tests, where the transform returns no marks.

export const id = "shader";
export const icon = "./shader.svg";

export const runtime = await loadDisplay(() => import("./shader-gl.js"), "createShaderRuntime");

export const schema = {
	fragment: { kind: "string", multiline: true, default: defaultFragment() },
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	resolution: { kind: "number", default: 1, min: 0.1 },
	time: { kind: "number", default: 0 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	time: { kind: "number" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

// The Handles travelling with its marks move with its picture, placed at (x, y) (ADR 0028).
export const handleMatrix = ({ x, y }) => translation(x, y);

export const transform = (inputs, data, { resource, invalidate }) => {
	if (!runtime) return { marks: [] };
	const gl = resource("gl", runtime, (created) => created.dispose());
	const last = resource("last", () => ({ outputs: null }));
	const { x, y, width, height } = inputs;
	try {
		gl.render({ redraw: invalidate, fragment: data.fragment, marks: inputs.marks.flat(Infinity), width, height, resolution: data.resolution, time: inputs.time });
	} catch (error) {
		// A fragment that does not compile (say, half-typed) errors the node but keeps its last image on show.
		if (last.outputs) error.outputs = last.outputs;
		throw error;
	}
	last.outputs = { marks: [bitmapMark(gl.canvas, { x, y, width, height })] };
	return last.outputs;
};

function defaultFragment() {
	return `precision mediump float;
varying vec2 vUv;
uniform sampler2D uTexture;
uniform float uTime;
uniform vec2 uResolution;

void main() {
	vec2 uv = vUv + vec2(sin(vUv.y * 24.0 + uTime * 2.0) * 0.01, 0.0);
	vec4 marks = texture2D(uTexture, uv);
	vec3 backdrop = 0.5 + 0.5 * cos(uTime + vUv.xyx * 3.0 + vec3(0.0, 2.0, 4.0));
	gl_FragColor = vec4(marks.rgb + backdrop * (1.0 - marks.a), 1.0);
}
`;
}
