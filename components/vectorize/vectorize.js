// Vectorize: the first image among the `marks` wired in (an image node, a ribbon, a dither…) traced into
// filled vector shapes, one per colour, standing where the bitmap stood. See trace.js for how: the
// pixels are grouped into at most `colours` colours and each traced by marching squares, its edges
// placed between pixels by their opacity, then simplified to within `tolerance` pixels. `detail`
// (0.1 to 1) is the share of the bitmap's pixels read across: lower is faster and coarser.
//
// Tracing a large bitmap takes a moment, so with `auto` "no" it runs only when the Vectorize button
// on its Display is pressed (which steps the hidden `run`), and once when the node first evaluates;
// in between it keeps the last tracing, and its Display says when the bitmap has changed since.
// With `auto` "yes" it traces again whenever the bitmap or a setting changes.
//   marks  the shapes, as path marks
//   svg    the same as a standalone SVG document, the bitmap's size in points; the Display
//          downloads it
// Off the browser there are no pixels to read, so it outputs nothing.

import { loadDisplay } from "../../core/display.js";
import { loopsToPath, traceLayers } from "./trace.js";

export const id = "vectorize";
export const icon = "./vectorize.svg";
export const display = await loadDisplay(() => import("./vectorize-display.js"), "VectorizeDisplay");

export const schema = {
	colours: { kind: "number", default: 4, min: 1, max: 16, step: 1 },
	tolerance: { kind: "number", default: 0.5, min: 0, step: 0.05 },
	detail: { kind: "number", default: 1, min: 0.1, max: 1, step: 0.05 },
	minArea: { kind: "number", default: 4, min: 0 },
	auto: { kind: "choice", options: ["no", "yes"], default: "no" },
	run: { kind: "number", default: 0, hidden: true },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	colours: { kind: "number" },
	tolerance: { kind: "number" },
	detail: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	svg: { kind: "string" },
};

const browser = typeof document !== "undefined";
const EMPTY = { marks: [], svg: "" };

export const transform = (inputs, data, { resource, invalidate } = {}) => {
	const mark = [inputs.marks ?? []].flat(Infinity).find((m) => m?.type === "image" && (m.source || m.src));
	if (!browser || !resource || !mark) return withInfo(EMPTY, { traced: false, stale: false, waiting: !mark });
	// A picture at a `src` (an image node) loads once, then the node is evaluated again.
	let image = mark;
	if (!mark.source) {
		const loaded = resource("loader", createLoader).load(mark.src, invalidate);
		if (loaded.failure) throw loaded.failure;
		if (!loaded.picture) return withInfo(EMPTY, { traced: false, stale: false, loading: true });
		image = { ...mark, source: loaded.picture, version: `src:${mark.src}` };
	}
	const settings = {
		colours: Math.min(16, Math.max(1, Math.round(Number(inputs.colours) || 1))),
		tolerance: Math.max(0, Number(inputs.tolerance) || 0),
		detail: Math.min(1, Math.max(0.1, Number(inputs.detail) || 1)),
		minArea: Math.max(0, Number(data.minArea) || 0),
	};
	const wanted = JSON.stringify(settings);
	const memo = resource("tracing", () => ({}));
	const key = data.auto === "yes" ? `auto:${image.version}:${wanted}` : `run:${data.run ?? 0}`;
	if (memo.key !== key) {
		const started = performance.now();
		const reader = resource("reader", createReader);
		Object.assign(memo, { key, version: image.version, settings: wanted, outputs: vectorize(image, settings, reader) });
		memo.ms = Math.round(performance.now() - started);
	}
	const stale = memo.version !== image.version || memo.settings !== wanted;
	return withInfo(memo.outputs, { traced: true, stale, ms: memo.ms, ...memo.outputs.counts });
};

// Loads the picture at a `src`, keeping the last one; `invalidate` evaluates the node again once it
// has come (or failed). A picture from another site is read only when that site allows it (CORS).
function createLoader() {
	let src = null;
	let state = {};
	return {
		load(next, invalidate) {
			if (next === src) return state;
			src = next;
			state = {};
			const picture = new Image();
			picture.crossOrigin = "anonymous";
			picture.onload = () => {
				if (src !== next) return;
				state = { picture };
				invalidate?.();
			};
			picture.onerror = () => {
				if (src !== next) return;
				state = { failure: new Error(`couldn't load the image at ${next} (or its site doesn't allow reading its pixels)`) };
				invalidate?.();
			};
			picture.src = next;
			return state;
		},
	};
}

// For the Display, unenumerated (no port, never serialised): how the last tracing went.
const withInfo = (outputs, info) =>
	Object.defineProperty({ marks: outputs.marks, svg: outputs.svg }, "info", {
		value: info,
	});

function vectorize(image, { detail, ...options }, reader) {
	const { pixels, width, height } = reader(image.source, detail);
	const layers = traceLayers(pixels, width, height, options);
	const w = image.width;
	const h = image.height ?? image.width * (image.source.height / image.source.width || 1);
	const scale = w / width;
	const shapes = layers.map(({ colour, loops }) => ({
		colour,
		d: loopsToPath(loops, scale),
		loops: loops.length,
		points: loops.reduce((n, loop) => n + loop.length, 0),
	}));
	const marks = shapes.map(({ colour, d }) => ({
		type: "path",
		d,
		x: image.x,
		y: image.y,
		fill: colour,
		stroke: null,
		strokeWeight: 0,
		fillRule: "evenodd",
	}));
	const n = (v) => +v.toFixed(2);
	const svg = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}">`,
		...shapes.map(({ colour, d }) => `<path fill="${colour}" fill-rule="evenodd" d="${d}"/>`),
		"</svg>",
	].join("\n");
	const counts = {
		layers: shapes.length,
		paths: shapes.reduce((n, s) => n + s.loops, 0),
		points: shapes.reduce((n, s) => n + s.points, 0),
		pixels: `${width} × ${height}`,
	};
	return { marks, svg, counts };
}

// Reads a bitmap's pixels, `detail` of them across, into one reused canvas.
function createReader() {
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d", { willReadFrequently: true });
	return (source, detail) => {
		canvas.width = Math.max(1, Math.round(source.width * detail));
		canvas.height = Math.max(1, Math.round(source.height * detail));
		context.clearRect(0, 0, canvas.width, canvas.height);
		context.drawImage(source, 0, 0, canvas.width, canvas.height);
		return {
			pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
			width: canvas.width,
			height: canvas.height,
		};
	};
}
