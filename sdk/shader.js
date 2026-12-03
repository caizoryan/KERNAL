// A bounded WebGL effect runtime for Core components. The Viewer supplies its marks painter.

import { parseColour } from "./colour.js";
import { bitmapMark } from "./media.js";

export function textureScale(width, height, requested, limit = 4096) {
	if (!(width > 0 && height > 0) || !Number.isFinite(width * height)) throw new Error("invalid shader size");
	const axis = Math.min(4096, limit);
	return Math.min(requested > 0 ? requested : 1, axis / Math.max(width, height), Math.sqrt(4_000_000 / width / height));
}

// Reuse each node's GL resources across edits. A bad fragment keeps the last rendered bitmap.
export function defineShaderEffect(fragmentOf, uniformsOf = () => ({}), texturesOf = () => ({})) {
	return (inputs, data, { resource, invalidate, resources }) => {
		if (!resources?.paintMarks) return { marks: inputs.marks?.flat(Infinity) ?? [] };
		const fields = { ...data, ...inputs };
		const gl = resource("shader", () => createShaderRuntime(resources.paintMarks), (runtime) => runtime.dispose());
		const last = resource("shader-output", () => ({ marks: [] }));
		const { x, y, width, height, resolution, time, marks = [] } = fields;
		try {
			gl.render({ width, height, resolution, time, marks: marks.flat(Infinity), fragment: fragmentOf(fields), uniforms: (scale) => uniformsOf({ ...fields, resolution: scale }), textures: texturesOf(fields), redraw: invalidate });
		} catch (error) {
			error.outputs = { marks: last.marks };
			throw error;
		}
		last.marks = [bitmapMark(gl.canvas, { x, y, width, height })];
		return { marks: last.marks };
	};
}

const VERTEX = `attribute vec2 aPosition;
varying vec2 vUv;
void main() {
	vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
	gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

let sharedSurface;
function shaderSurface() {
	if (!sharedSurface) {
		const surface = document.createElement("canvas");
		const gl = surface.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true });
		if (!gl) throw new Error("WebGL is not available");
		sharedSurface = { surface, gl, references: 0 };
	}
	sharedSurface.references++;
	return sharedSurface;
}

export function createShaderRuntime(renderMarks) {
	const shared = shaderSurface();
	const { surface, gl } = shared;
	const canvas = document.createElement("canvas");
	const paint = canvas.getContext("2d");
	const createTexture = () => {
		const texture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, texture);
		for (const [parameter, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
			gl.texParameteri(gl.TEXTURE_2D, parameter, value);
		}
		return { texture, raster: document.createElement("canvas") };
	};
	const { texture, raster } = createTexture();
	const samplers = new Map(); // further sampler uniform name → { texture, raster }
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
	const quad = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);

	let program = null;
	let compiled = null; // { fragment, error } for the last source tried
	let uniforms = {};

	function use(fragment) {
		if (compiled?.fragment === fragment) {
			if (compiled.error) throw compiled.error;
			return;
		}
		if (program) gl.deleteProgram(program);
		program = null;
		compiled = { fragment };
		try {
			program = link(gl, vertex, compile(gl, gl.FRAGMENT_SHADER, fragment));
		} catch (error) {
			compiled.error = error;
			throw error;
		}
		uniforms = Object.fromEntries(["uTexture", "uTime", "uResolution"].map((name) => [name, gl.getUniformLocation(program, name)]));
	}

	return {
		canvas,
		// Draws `marks` at width × height points × resolution pixels per point and runs `fragment` over them.
		// `uniforms` sets further float uniforms by name, for a component that wraps its own fragment.
		// `textures` draws further sets of marks the same way, each to the sampler2D uniform it is named by.
		// `redraw` is called when an image the marks need has finished loading (it was drawn without it).
		render({ fragment, marks, width, height, resolution = 1, time = 0, uniforms: extra = {}, textures = {}, redraw }) {
			use(fragment);
			const scale = textureScale(width, height, resolution, gl.getParameter(gl.MAX_TEXTURE_SIZE));
			const pixels = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
			if (surface.width !== pixels[0] || surface.height !== pixels[1]) [surface.width, surface.height] = pixels;
			if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) [canvas.width, canvas.height] = pixels;
			gl.viewport(0, 0, ...pixels);
			gl.useProgram(program);
			const upload = (unit, target, drawn) => {
				renderMarks(target.raster, drawn, { width, height, scale, redraw });
				gl.activeTexture(gl.TEXTURE0 + unit);
				gl.bindTexture(gl.TEXTURE_2D, target.texture);
				try {
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, target.raster);
				} catch (error) {
					if (error.name !== "SecurityError") throw error;
					throw new Error("an input image is from another site that does not allow it to be read (no CORS headers); host it with Access-Control-Allow-Origin, or use a local or data: image");
				}
			};
			// Creating a texture binds it, so every one exists before any is bound to its unit.
			for (const name of Object.keys(textures)) if (!samplers.has(name)) samplers.set(name, createTexture());
			upload(0, { texture, raster }, marks);
			Object.entries(textures).forEach(([name, drawn], i) => {
				upload(i + 1, samplers.get(name), drawn);
				gl.uniform1i(gl.getUniformLocation(program, name), i + 1);
			});
			gl.activeTexture(gl.TEXTURE0);
			const position = gl.getAttribLocation(program, "aPosition");
			gl.bindBuffer(gl.ARRAY_BUFFER, quad);
			gl.enableVertexAttribArray(position);
			gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
			gl.uniform1i(uniforms.uTexture, 0);
			gl.uniform1f(uniforms.uTime, time ?? 0);
			gl.uniform2f(uniforms.uResolution, ...pixels);
			for (const [name, value] of Object.entries(typeof extra === "function" ? extra(scale) : extra)) gl.uniform1f(gl.getUniformLocation(program, name), value);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			gl.disableVertexAttribArray(position);
			paint.clearRect(0, 0, ...pixels);
			paint.drawImage(surface, 0, 0);
		},
		dispose() {
			if (program) gl.deleteProgram(program);
			gl.deleteShader(vertex);
			gl.deleteTexture(texture);
			for (const sampler of samplers.values()) gl.deleteTexture(sampler.texture);
			gl.deleteBuffer(quad);
			if (--shared.references === 0) {
				sharedSurface = undefined;
				gl.getExtension("WEBGL_lose_context")?.loseContext();
			}
		},
	};
}

function compile(gl, type, source) {
	const shader = gl.createShader(type);
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		const log = gl.getShaderInfoLog(shader);
		gl.deleteShader(shader);
		throw new Error(`${type === gl.VERTEX_SHADER ? "vertex" : "fragment"} shader failed to compile: ${log}`);
	}
	return shader;
}

function link(gl, vertex, fragment) {
	const program = gl.createProgram();
	gl.attachShader(program, vertex);
	gl.attachShader(program, fragment);
	gl.linkProgram(program);
	gl.deleteShader(fragment);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		const log = gl.getProgramInfoLog(program);
		gl.deleteProgram(program);
		throw new Error(`shader failed to link: ${log}`);
	}
	return program;
}

// A fixed fragment with named uniforms or additional mark layers.
export function effectTransform({ fragment, uniforms, textures = () => ({}) }) {
	return defineShaderEffect(() => fragment, (fields) => uniforms(fields, fields), (fields) =>
		Object.fromEntries(Object.entries(textures(fields)).map(([name, marks]) => [name, (marks ?? []).flat(Infinity)])),
	);
}

export function colourUniforms(name, colour) {
	const { r, g, b } = parseColour(colour) ?? { r: 255, g: 255, b: 255 };
	return { [`${name}R`]: r / 255, [`${name}G`]: g / 255, [`${name}B`]: b / 255 };
}

export const radians = (degrees) => (degrees ?? 0) * Math.PI / 180;
