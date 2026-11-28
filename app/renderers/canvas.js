// Canvas renderer: draws marks (in points) through the Canvas 2D API, and exports them as
// PNG or JPEG at a chosen DPI (one point is 1/72 inch, so DPI/72 pixels per point).

import { heightOf } from "../../core/bitmap.js";
import { colour } from "./colour.js";
import { parseGradient, gradientGeometry } from "../../core/gradient.js";
import { markBounds } from "../../core/handles.js";
import { layoutText } from "./text-layout.js";

const draw = {
	circle(ctx, mark) {
		ctx.beginPath();
		ctx.arc(mark.x, mark.y, mark.radius, 0, 2 * Math.PI);
		paint(ctx, mark, undefined, markBounds(mark));
	},

	rect(ctx, mark) {
		ctx.beginPath();
		ctx.roundRect(mark.x, mark.y, mark.width, mark.height, mark.cornerRadius ?? 0);
		paint(ctx, mark, undefined, markBounds(mark));
	},

	line(ctx, mark) {
		ctx.beginPath();
		mark.points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
		paint(ctx, { ...mark, fill: null }, undefined, markBounds(mark));
	},

	quad(ctx, { points = [], ...style }) {
		if (points.length < 4) return;
		ctx.beginPath();
		points.slice(0, 4).forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
		ctx.closePath();
		paint(ctx, style, undefined, markBounds({ type: "quad", points: points.slice(0, 4) }));
	},

	polygon(ctx, { points = [], ...style }) {
		if (points.length < 3) return;
		ctx.beginPath();
		points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
		ctx.closePath();
		paint(ctx, style, undefined, markBounds({ type: "polygon", points }));
	},

	path(ctx, { d, x = 0, y = 0, ...style }) {
		if (!d) return;
		ctx.translate(x, y);
		paint(ctx, style, new Path2D(d), markBounds({ type: "path", d }));
	},

	text(ctx, mark) {
		// Lines are laid out on baselines, so draw on the baseline too. Each segment has its own font and fill.
		ctx.textBaseline = "alphabetic";
		const { lines } = layoutText(mark, measureWith(ctx));
		const box = lines.length
			? {
					left: Math.min(...lines.map((line) => line.x)),
					right: Math.max(...lines.map((line) => line.x + line.width)),
					top: lines[0].baseline - (mark.fontSize ?? 12),
					bottom: lines.at(-1).baseline,
			  }
			: null;
		for (const { baseline, segments } of lines)
			for (const { text, x, font: segmentFont, fill } of segments) {
				if (!text || fill == null) continue;
				ctx.font = segmentFont;
				ctx.fillStyle = style(ctx, fill, box);
				ctx.fillText(text, x, baseline);
			}
	},

	image(ctx, { src, source, x, y, width, height }, redraw) {
		// A bitmap source is drawn as it is: no copy, no encoding.
		if (source) return source.width && ctx.drawImage(source, x, y, width, heightOf({ source, width, height }));
		const image = loadImage(src, redraw);
		if (!image.complete || !image.naturalWidth) return;
		ctx.drawImage(image, x, y, width, height ?? (width * image.naturalHeight) / image.naturalWidth);
	},

	group(ctx, { x = 0, y = 0, rotation = 0, scale = 1, scaleX = 1, scaleY = 1, originX = 0, originY = 0, matrix, clip, marks = [] }, redraw) {
		ctx.save();
		ctx.translate(x + originX, y + originY);
		ctx.rotate((rotation * Math.PI) / 180);
		ctx.scale(scale * scaleX, scale * scaleY);
		ctx.translate(-originX, -originY);
		if (matrix) ctx.transform(...matrix);
		if (clip) ctx.clip(outline(clip.flat(Infinity)));
		drawAll(ctx, marks, redraw);
		ctx.restore();
	},
};

// A colour as a canvas fill or stroke style: a CSS colour as it is, a gradient laid over `box` (the
// mark's { left, top, right, bottom } in the current coordinates). A gradient with no box paints its
// first stop's colour.
function style(ctx, value, box) {
	const gradient = parseGradient(value);
	if (!gradient) return colour(value);
	if (!box) return gradient.stops[0].colour;
	const g = gradientGeometry(gradient, box);
	const made = gradient.type === "radial" ? ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, g.r) : ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2);
	for (const { colour: stopColour, offset } of gradient.stops) {
		try {
			made.addColorStop(offset, stopColour);
		} catch {} // a stop colour the browser can't read is left out
	}
	return made;
}

// Paints the current path, or `path` (a Path2D) when given. `fillRule` "evenodd" fills by the
// even-odd rule (holes where subpaths overlap); otherwise nonzero, as in SVG.
function paint(ctx, { fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule }, path, box) {
	ctx.lineJoin = lineJoin ?? "miter";
	ctx.lineCap = lineCap ?? "butt";
	ctx.setLineDash(strokeStyle ?? []);
	if (fill != null) {
		ctx.fillStyle = style(ctx, fill, box);
		const rule = fillRule === "evenodd" ? "evenodd" : "nonzero";
		path ? ctx.fill(path, rule) : ctx.fill(rule);
	}
	if (stroke != null && strokeWeight > 0) {
		ctx.strokeStyle = style(ctx, stroke, box);
		ctx.lineWidth = strokeWeight;
		path ? ctx.stroke(path) : ctx.stroke();
	}
}

// The area a group's `clip` marks cover, as one Path2D: circles, rects, polygons, quads and paths.
// Other marks (lines, text, images, groups) add nothing.
function outline(marks) {
	const area = new Path2D();
	for (const mark of marks) {
		if (mark.type === "circle") {
			area.moveTo(mark.x + mark.radius, mark.y);
			area.arc(mark.x, mark.y, mark.radius, 0, 2 * Math.PI);
		} else if (mark.type === "rect") area.roundRect(mark.x, mark.y, mark.width, mark.height, mark.cornerRadius ?? 0);
		else if ((mark.type === "polygon" || mark.type === "quad") && mark.points?.length >= 3) {
			const points = mark.type === "quad" ? mark.points.slice(0, 4) : mark.points;
			points.forEach(({ x, y }, i) => (i === 0 ? area.moveTo(x, y) : area.lineTo(x, y)));
			area.closePath();
		} else if (mark.type === "path" && mark.d) area.addPath(new Path2D(mark.d), new DOMMatrix().translate(mark.x ?? 0, mark.y ?? 0));
	}
	return area;
}

function drawAll(ctx, marks, redraw) {
	for (const mark of marks) {
		ctx.save();
		ctx.globalAlpha *= mark.opacity ?? 1;
		draw[mark.type]?.(ctx, mark, redraw);
		ctx.restore();
	}
}

// Measures text in points with this context's font machinery. The measure is a function
// (text, font) -> width, with `.ascent(font)` -> the em box's top to its baseline, which is where
// canvas puts the baseline when textBaseline is "top". Chrome reports that as a negative
// alphabeticBaseline there, so take its size; fall back to the font's own ascent.
export function measureWith(ctx) {
	const measure = (text, fontString) => {
		ctx.save();
		ctx.font = fontString;
		const { width } = ctx.measureText(text);
		ctx.restore();
		return width;
	};
	measure.ascent = (fontString) => {
		ctx.save();
		ctx.font = fontString;
		ctx.textBaseline = "top";
		const { alphabeticBaseline, fontBoundingBoxAscent } = ctx.measureText("M");
		ctx.restore();
		return Math.abs(alphabeticBaseline) || fontBoundingBoxAscent || 0;
	};
	return measure;
}

// Images load once per src. A drawing that meets one still loading is redrawn when it arrives.
const images = new Map();

// An image is first asked for with CORS, so a canvas it is drawn on stays readable (a shader's input
// is read back as a texture, and a canvas drawn with a cross-origin image without CORS is tainted
// and refuses that). A server that sends no CORS headers fails that request, so the image is asked
// for again without, and shows normally but marked `tainted`.
function loadImage(src, onLoad) {
	if (!images.has(src)) {
		const image = new Image();
		image.crossOrigin = "anonymous";
		image.addEventListener(
			"error",
			() => {
				if (image.crossOrigin === null) return;
				image.crossOrigin = null;
				image.tainted = true;
				image.src = src;
			},
			{ once: true }
		);
		image.src = src;
		images.set(src, image);
	}
	const image = images.get(src);
	if (!image.complete && onLoad) image.addEventListener("load", onLoad, { once: true });
	return image;
}

function imageSources(marks) {
	return marks.flatMap((mark) => (mark.type === "image" && !mark.source ? [mark.src] : mark.type === "group" ? imageSources(mark.marks ?? []) : []));
}

// scale: canvas pixels per point. redraw: called when an image the marks need finishes loading.
export function renderMarks(canvas, marks, { width, height, scale, background = null, redraw }) {
	canvas.width = Math.round(width * scale);
	canvas.height = Math.round(height * scale);
	const ctx = canvas.getContext("2d");
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	ctx.clearRect(0, 0, width, height);
	if (background != null) {
		ctx.fillStyle = colour(background);
		ctx.fillRect(0, 0, width, height);
	}
	drawAll(ctx, marks, redraw);
}

// type: "image/png" or "image/jpeg". JPEG has no transparency, so it gets a white background.
export async function exportRaster(marks, { width, height, dpi, type }) {
	await Promise.all(
		imageSources(marks).map((src) => {
			const image = loadImage(src);
			if (image.complete) return null;
			return new Promise((done) => {
				image.addEventListener("load", done, { once: true });
				image.addEventListener("error", done, { once: true });
			});
		})
	);
	const canvas = document.createElement("canvas");
	const background = type === "image/jpeg" ? "white" : null;
	renderMarks(canvas, marks, { width, height, scale: dpi / 72, background });
	return new Promise((done) => canvas.toBlob(done, type, 0.95));
}
