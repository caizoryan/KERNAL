// The shader's WebGL runtime, one per node (kept by the node's resource slot): a canvas with a GL
// context, the full-screen quad, the compiled program and the texture the input marks are
// uploaded to, plus one texture for each further set of marks a component samples (a mask's). Browser-only; shader.js loads it lazily.

import { renderMarks } from "../../app/renderers/canvas.js";

const VERTEX = `attribute vec2 aPosition;
varying vec2 vUv;
void main() {
	vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
	gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

export function createShaderRuntime() {
	const canvas = document.createElement("canvas");
	const gl = canvas.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true });
	if (!gl) throw new Error("WebGL is not available");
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
			const pixels = [Math.max(1, Math.round(width * resolution)), Math.max(1, Math.round(height * resolution))];
			if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) [canvas.width, canvas.height] = pixels;
			gl.viewport(0, 0, ...pixels);
			gl.useProgram(program);
			const upload = (unit, target, drawn) => {
				renderMarks(target.raster, drawn, { width, height, scale: pixels[0] / width, redraw });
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
			for (const [name, value] of Object.entries(extra)) gl.uniform1f(gl.getUniformLocation(program, name), value);
			gl.clearColor(0, 0, 0, 0);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		},
		dispose() {
			if (program) gl.deleteProgram(program);
			gl.deleteShader(vertex);
			gl.deleteTexture(texture);
			for (const sampler of samplers.values()) gl.deleteTexture(sampler.texture);
			gl.deleteBuffer(quad);
			gl.getExtension("WEBGL_lose_context")?.loseContext();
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
