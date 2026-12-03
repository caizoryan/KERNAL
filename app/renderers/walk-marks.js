// The one traversal of marks (in points) shared by every renderer: groups, transforms, opacity and clip are
// resolved here once, and a backend (canvas.js, svg.js) only draws. DOM-free.
//
// A backend is { enter(layer), exit(layer), leaf(mark) }. `leaf` draws one circle, rect, line, quad, polygon,
// path, text or image mark; `enter`/`exit` bracket a group or a mark with opacity:
//   layer = { opacity?, matrix?: [a, b, c, d, e, f], clip?: shape marks in the layer's coordinates }
// A mark's `x`/`y` stay on the mark: a leaf draws it where it says.

import { groupMatrix } from "../../sdk/geometry.js";

export { groupMatrix };

const CLIP_SHAPES = new Set(["circle", "rect", "polygon", "quad", "path"]);

function layerOf(mark) {
	const layer = {};
	if (mark.opacity != null) layer.opacity = mark.opacity;
	if (mark.type === "group") {
		layer.matrix = groupMatrix(mark);
		const clip = Array.isArray(mark.clip) ? mark.clip.flat(Infinity).filter((shape) => CLIP_SHAPES.has(shape?.type)) : [];
		if (clip.length) layer.clip = clip;
	}
	return Object.keys(layer).length ? layer : null;
}

export function walkMarks(marks, backend) {
	for (const mark of marks) {
		const layer = layerOf(mark);
		if (layer) backend.enter(layer);
		if (mark.type === "group") walkMarks(mark.marks ?? [], backend);
		else backend.leaf(mark);
		if (layer) backend.exit(layer);
	}
}

// The style fields of a mark, as the backends read them.
export const styleOf = ({ fill, stroke, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule }) => ({ fill, stroke: stroke != null && strokeWeight > 0 ? stroke : null, strokeWeight, lineJoin, lineCap, strokeStyle, fillRule });

// The points of a line, quad (first four) or polygon mark, or [] when it has too few to draw.
export function pointsOf(mark) {
	const points = mark.type === "quad" ? (mark.points ?? []).slice(0, 4) : (mark.points ?? []);
	return points.length >= (mark.type === "line" ? 2 : mark.type === "quad" ? 4 : 3) ? points : [];
}
