// The transform shared by the effects that wrap the shader runtime (glow, refraction, depth,
// glass): the marks they receive, rasterised over `width` × `height` points from the marks' (0, 0)
// and run through their own fragment, come out as one bitmap image mark (ADR 0009).
//   fragment   the effect's GLSL ES 1.00 source
//   uniforms   (inputs, data) → { uName: number }, the effect's float uniforms
//   textures   (inputs) → { uName: marks }, further marks drawn to sampler2D uniforms
// A fragment that fails keeps the node's last image on show. Off the browser it outputs no marks.

import { bitmapMark } from "../../core/bitmap.js";
import { parseColour } from "../../core/colour.js";
import { runtime } from "./shader.js";

export function effectTransform({ fragment, uniforms, textures = () => ({}) }) {
	return (inputs, data, { resource, invalidate }) => {
		if (!runtime) return { marks: [] };
		const gl = resource("gl", runtime, (created) => created.dispose());
		const last = resource("last", () => ({ outputs: null }));
		const { width, height } = inputs;
		try {
			gl.render({
				redraw: invalidate,
				fragment,
				marks: (inputs.marks ?? []).flat(Infinity),
				textures: Object.fromEntries(Object.entries(textures(inputs)).map(([name, marks]) => [name, (marks ?? []).flat(Infinity)])),
				width,
				height,
				resolution: data.resolution,
				time: inputs.time ?? 0,
				uniforms: uniforms(inputs, data),
			});
		} catch (error) {
			if (last.outputs) error.outputs = last.outputs;
			throw error;
		}
		last.outputs = { marks: [bitmapMark(gl.canvas, { x: 0, y: 0, width, height })] };
		return last.outputs;
	};
}

// A colour as three 0–1 float uniforms named `${name}R`, `${name}G`, `${name}B`; white when it does not parse.
export function colourUniforms(name, colour) {
	const { r, g, b } = parseColour(colour) ?? { r: 255, g: 255, b: 255 };
	return { [`${name}R`]: r / 255, [`${name}G`]: g / 255, [`${name}B`]: b / 255 };
}

export const radians = (degrees) => ((degrees ?? 0) * Math.PI) / 180;
