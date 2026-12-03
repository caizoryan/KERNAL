// Canvas 2D backend for walkMarks: draws marks (in points) with `ctx`, and exports them as a raster at a chosen DPI
// (one point is 1/72 inch, so DPI/72 pixels per point).

import { colourCSS } from "../../sdk/colour.js";
import { gradientGeometry, parseGradient } from "../../sdk/gradient.js";
import { markBounds } from "../../sdk/geometry.js";
import { imageFor } from "../../sdk/media.js";
import { walkMarks, styleOf, pointsOf } from "./walk-marks.js";
import { layoutText, measureWith, paintTextLines } from "../../sdk/text-layout.js";

const trace = (path, points, close) => {
	points.forEach(({ x, y }, i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
	if (close) path.closePath();
};

// Adds a circle, rect, line, quad or polygon mark's outline to `path` (a context's current path or a Path2D). False when it has none.
function outline(path, mark) {
	switch (mark.type) {
		case "circle":
			path.moveTo(mark.x + mark.radius, mark.y);
			path.arc(mark.x, mark.y, mark.radius, 0, 2 * Math.PI);
			return true;
		case "rect":
			path.roundRect(mark.x, mark.y, mark.width, mark.height, mark.cornerRadius ?? 0);
			return true;
		case "line":
		case "quad":
		case "polygon": {
			const points = pointsOf(mark);
			if (points.length) trace(path, points, mark.type !== "line");
			return points.length > 0;
		}
		default:
			return false;
	}
}

function colourAt(ctx, value, box) {
	const gradient = parseGradient(value);
	if (!gradient) return colourCSS(value);
	if (!box) return colourCSS(gradient.stops[0].colour);
	const g = gradientGeometry(gradient, box);
	const paint = gradient.type === "radial"
		? ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, g.r)
		: ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2);
	for (const { colour, offset } of gradient.stops) {
		try { paint.addColorStop(offset, colourCSS(colour)); } catch { /* Ignore a stop the browser cannot paint. */ }
	}
	return paint;
}

function paint(ctx, mark, path) {
	const { fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule } = styleOf(mark);
	ctx.lineJoin = lineJoin ?? "miter";
	ctx.lineCap = lineCap ?? "butt";
	ctx.setLineDash(strokeStyle ?? []);
	if (fill != null) {
		ctx.fillStyle = colourAt(ctx, fill, parseGradient(fill) ? markBounds(path ? { ...mark, x: 0, y: 0 } : mark) : null);
		path ? ctx.fill(path, fillRule === "evenodd" ? "evenodd" : "nonzero") : ctx.fill(fillRule === "evenodd" ? "evenodd" : "nonzero");
	}
	if (stroke != null) {
		ctx.strokeStyle = colourAt(ctx, stroke, parseGradient(stroke) ? markBounds(path ? { ...mark, x: 0, y: 0 } : mark) : null);
		ctx.lineWidth = strokeWeight;
		path ? ctx.stroke(path) : ctx.stroke();
	}
}

// drawMarks(ctx, marks, { measure?, layout?, redraw? }): `measure(text, font)` defaults to ctx.measureText.
export function drawMarks(ctx, marks, { redraw } = {}) {
	const measure = measureWith(ctx);
	const backend = {
		enter({ opacity, matrix, clip }) {
			ctx.save();
			if (opacity != null) ctx.globalAlpha *= opacity;
			if (matrix) ctx.transform(...matrix);
			if (clip) ctx.clip(clipArea(clip));
		},
		exit: () => ctx.restore(),
		leaf(mark) {
			ctx.save();
			if (mark.type === "text") {
				paintTextLines(ctx, layoutText(mark, measure).lines, (value) => colourAt(ctx, value, parseGradient(value) ? markBounds(mark) : null));
			} else if (mark.type === "image") {
				const image = mark.source ?? (mark.src && imageFor(mark.src, redraw));
				const width = image?.naturalWidth ?? image?.videoWidth ?? image?.width;
				const height = image?.naturalHeight ?? image?.videoHeight ?? image?.height;
				if (width && height) ctx.drawImage(image, mark.x, mark.y, mark.width, mark.height ?? (mark.width * height) / width);
			} else if (mark.type === "path") {
				if (mark.d) {
					ctx.translate(mark.x ?? 0, mark.y ?? 0);
					paint(ctx, mark, new Path2D(mark.d));
				}
			} else {
				ctx.beginPath();
				if (outline(ctx, mark)) paint(ctx, mark.type === "line" ? { ...mark, fill: null } : mark);
			}
			ctx.restore();
		},
	};
	walkMarks(marks, backend);
}

// The area a group's clip shapes cover, as one Path2D.
function clipArea(shapes) {
	const area = new Path2D();
	for (const shape of shapes) {
		if (shape.type === "path") shape.d && area.addPath(new Path2D(shape.d), new DOMMatrix().translate(shape.x ?? 0, shape.y ?? 0));
		else outline(area, shape);
	}
	return area;
}

// Draws marks onto `canvas` sized `width` x `height` points at `scale` canvas pixels per point.
export function renderMarks(canvas, marks, { width, height, scale, background = null, ...options }) {
	canvas.width = Math.round(width * scale);
	canvas.height = Math.round(height * scale);
	const ctx = canvas.getContext("2d");
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	ctx.clearRect(0, 0, width, height);
	if (background != null) {
		ctx.fillStyle = colourAt(ctx, background, { left: 0, top: 0, right: width, bottom: height });
		ctx.fillRect(0, 0, width, height);
	}
	drawMarks(ctx, marks, options);
}

function imageSources(marks = []) {
	return marks.flatMap((mark) => {
		if (!mark) return [];
		if (mark.type === "image" && !mark.source && mark.src) return [mark.src];
		if (mark.type === "group") return imageSources(mark.marks);
		return [];
	});
}

// type: "image/png" or "image/jpeg" (no transparency, so white behind it). Resolves a Blob after external images load.
export async function exportRaster(marks, { width, height, dpi, type }) {
	await Promise.all(imageSources(marks).map((src) => new Promise((done) => {
		const img = imageFor(src);
		if (!img || img.complete) return done();
		img.addEventListener("load", done, { once: true });
		img.addEventListener("error", done, { once: true });
	})));
	const canvas = document.createElement("canvas");
	renderMarks(canvas, marks, { width, height, scale: dpi / 72, background: type === "image/jpeg" ? "white" : null });
	return new Promise((done) => canvas.toBlob(done, type, 0.95));
}
