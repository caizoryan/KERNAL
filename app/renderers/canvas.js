// Canvas 2D backend for walkMarks: draws marks (in points) with `ctx`, and exports them as a raster at a chosen DPI
// (one point is 1/72 inch, so DPI/72 pixels per point).

import { walkMarks, styleOf, pointsOf } from "./walk-marks.js";
import { layoutPlainText, fontOf } from "./plain-text.js";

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

function paint(ctx, mark, path) {
	const { fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule } = styleOf(mark);
	ctx.lineJoin = lineJoin ?? "miter";
	ctx.lineCap = lineCap ?? "butt";
	ctx.setLineDash(strokeStyle ?? []);
	if (fill != null) {
		ctx.fillStyle = fill;
		path ? ctx.fill(path, fillRule === "evenodd" ? "evenodd" : "nonzero") : ctx.fill(fillRule === "evenodd" ? "evenodd" : "nonzero");
	}
	if (stroke != null) {
		ctx.strokeStyle = stroke;
		ctx.lineWidth = strokeWeight;
		path ? ctx.stroke(path) : ctx.stroke();
	}
}

// Images load once per src; a drawing that meets one still loading is redrawn (`redraw`) when it arrives.
const images = new Map();
function imageFor(src, redraw) {
	if (!images.has(src)) Object.assign((images.set(src, new Image()), images.get(src)), { crossOrigin: "anonymous", src });
	const image = images.get(src);
	if (!image.complete && redraw) image.addEventListener("load", redraw, { once: true });
	return image;
}

// drawMarks(ctx, marks, { measure?, layout?, redraw? }): `measure(text, font)` defaults to ctx.measureText.
export function drawMarks(ctx, marks, { layout = layoutPlainText, redraw } = {}) {
	const measure = (text, font) => {
		ctx.save();
		ctx.font = font;
		const { width } = ctx.measureText(text);
		ctx.restore();
		return width;
	};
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
				ctx.textBaseline = "alphabetic";
				ctx.font = fontOf(mark);
				ctx.fillStyle = mark.fill ?? "transparent";
				for (const line of layout(mark, measure)) ctx.fillText(line.text, line.x, line.baseline);
			} else if (mark.type === "image") {
				const image = imageFor(mark.src, redraw);
				if (image.complete && image.naturalWidth) ctx.drawImage(image, mark.x, mark.y, mark.width, mark.height ?? (mark.width * image.naturalHeight) / image.naturalWidth);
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
		ctx.fillStyle = background;
		ctx.fillRect(0, 0, width, height);
	}
	drawMarks(ctx, marks, options);
}

// type: "image/png" or "image/jpeg" (no transparency, so white behind it). Resolves a Blob.
export function exportRaster(marks, { width, height, dpi, type }) {
	const canvas = document.createElement("canvas");
	renderMarks(canvas, marks, { width, height, scale: dpi / 72, background: type === "image/jpeg" ? "white" : null });
	return new Promise((done) => canvas.toBlob(done, type, 0.95));
}
