import { CONTENTS, MODES, SHAPE, camera, cells, field2D, field3D, offset } from "@lp/sdk/swirl-field.js";
import { lineGlyph } from "@lp/sdk/line-glyph.js";
import { swirlHandle } from "@lp/sdk/swirl-handle.js";
import { interpolatePalette, paletteColour } from "@lp/sdk/palette-colour.js";

// A swirl: a grid of glyphs, each turned by a wave spreading from an origin. A port of
// wilson-tool/swirl; its maths is in field.js.
//
//   mode        how the wave turns the glyphs: "ripple", "swirl", "flow", or "swirl3d", a
//               volume of `layers` grids `depth` deep, seen through a camera (yaw, pitch, distance)
//   content     the built-in glyph: "lines" `length` long, "words" (`text`, split on spaces,
//               cycled through the cells left to right, top to bottom), or "shape", a slanted bar
//               `length` tall and `shapeWidth` % as wide as its own proportions
//   marks       when wired, these are the glyph instead: each cell gets a copy, turned about the
//               marks' (0, 0) and stretched across by `shapeWidth` %. Their own strokes are kept.
//   stroke, difference  a built-in glyph's stroke weight swings from `stroke` to `stroke + difference` with the wave
//   angle       turns every glyph, in degrees
//   strength    how far the wave turns them, %
//   wavelength  in points
//   speed       how fast the wave moves with `time` (wire a `time` node to animate)
//   originX/Y   where the wave starts, as fractions of the area (0 to 1)
//   spacingDiff how the spacing changes with distance from the spacing origin: above 0 it grows the
//               farther out a glyph is, below 0 it is widest near the origin, 0 is an even grid
//               (-3 to 3; each step doubles the effect)
//   spacingOriginX/Y  where the spacing spreads from, as fractions of the area; unset, the wave's origin
// `width`/`height` are the area, drawn from (0, 0), with `background` behind and the glyphs in `colour`.
//
// In 3D, lines and shapes are projected exactly; words and wired marks get the nearest rotation and
// scale for their place in the volume (no skew). Its `handle` drags the origin, and in 3D, dragging
// anywhere else in the area orbits the camera; see swirl-handle.js.

export const id = "swirl";
export const icon = "./swirl.svg";

export const schema = {
	mode: { kind: "choice", options: MODES, default: "ripple" },
	content: { kind: "choice", options: CONTENTS, default: "lines" },
	text: { kind: "string", default: "TEST", group: "typography" },
	fontSize: { kind: "number", default: 14, min: 1, group: "typography" },
	fontFamily: { kind: "string", default: "Cera, sans-serif", control: "font", group: "typography" },
	width: { kind: "number", default: 500, min: 1, group: "transform" },
	height: { kind: "number", default: 500, min: 1, group: "transform" },
	stroke: { kind: "number", default: 1.4, min: 0, step: 0.1, group: "style" },
	difference: { kind: "number", default: 1.2, min: 0, step: 0.1, group: "field" },
	length: { kind: "number", default: 22, min: 0, group: "field" },
	shapeWidth: { kind: "number", default: 100, min: 0, step: 5, group: "field" },
	spacing: { kind: "number", default: 34, min: 1, group: "field" },
	spacingDiff: { kind: "number", default: 0, min: -3, max: 3, step: 0.05, group: "field" },
	spacingOriginX: { kind: "number", default: null, min: 0, max: 1, step: 0.01, group: "field" },
	spacingOriginY: { kind: "number", default: null, min: 0, max: 1, step: 0.01, group: "field" },
	angle: { kind: "number", default: -25, group: "field" },
	strength: { kind: "number", default: 65, min: 0, max: 100, group: "field" },
	wavelength: { kind: "number", default: 340, min: 1, group: "field" },
	speed: { kind: "number", default: 0.35, min: 0, step: 0.05, group: "field" },
	originX: { kind: "number", default: 0.57, min: 0, max: 1, step: 0.01, group: "field" },
	originY: { kind: "number", default: 0.52, min: 0, max: 1, step: 0.01, group: "field" },
	depth: { kind: "number", default: 240, min: 0, group: "camera" },
	layers: { kind: "number", default: 5, min: 1, step: 1, group: "camera" },
	cameraYaw: { kind: "number", default: -25, min: -75, max: 175, group: "camera" },
	cameraPitch: { kind: "number", default: 25, min: -75, max: 175, group: "camera" },
	cameraDistance: { kind: "number", default: 900, min: 0, group: "camera" },
	colour: { kind: "colour", default: "white", group: "style" },
	colourOrder: { kind: "choice", options: ["ordered", "ordered-interpolate", "random", "x", "y", "x-interpolate", "y-interpolate"], default: "ordered", group: "style" },
	colourSpacing: { kind: "number", default: 34, min: 1, step: 1, group: "style" },
	background: { kind: "colour", default: "black", group: "style" },
	showBackground: { kind: "choice", options: ["yes", "no"], default: "yes", group: "style" },
	time: { kind: "number", default: 0, group: "field" },
};

const NUMBERS = Object.keys(schema).filter((key) => schema[key].kind === "number");

export const inputs = {
	marks: { kind: "marks", collect: true },
	...Object.fromEntries(NUMBERS.map((key) => [key, { kind: "number" }])),
	text: { kind: "string" },
	colour: { kind: "colour", collect: true },
	background: { kind: "colour" },
};

// Its marks are its own grid of glyphs, so the Handles of what it stamps stay behind (ADR 0028).
export const handles = "none";
export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => {
	const palette = [inputs.colour ?? []].flat(Infinity).filter((value) => value != null);
	if (!palette.length && data.colour != null) palette.push(data.colour);
	const values = { ...data, ...inputs, colour: palette[0] ?? null, palette, mode: data.mode, content: data.content, fontFamily: data.fontFamily, colourOrder: data.colourOrder };
	const glyph = glyphFor(values, [inputs.marks ?? []].flat(Infinity));
	const phase = values.time * values.speed * 2;
	const drawn = values.mode === "swirl3d" ? draw3D(values, glyph, phase) : draw2D(values, glyph, phase);
	const backdrop = data.showBackground === "no" || values.background == null ? [] : [{ type: "rect", x: 0, y: 0, width: values.width, height: values.height, fill: values.background, stroke: null }];
	return { marks: [...backdrop, ...drawn] };
};

// What each cell draws, given where it is and how the field turns it. `flat` takes the 2D rotation
// (radians); `projected` the cell's 3D point, frame and camera, giving null when it is out of view.
function glyphFor(values, stamp) {
	const { colour, length, shapeWidth } = values;
	// Assign colours by cell index, not render order, so random colours stay put during animation
	// and 3D depth sorting. Unset slots do not interrupt the palette.
	const { palette } = values;
	const cellColour = (cell) => {
		const order = values.colourOrder;
		const axis = order === "x" || order === "x-interpolate" ? "x" : order === "y" || order === "y-interpolate" ? "y" : null;
		if (order === "ordered-interpolate") return interpolatePalette(palette, cell.index / Math.max(1, values.colourSpacing)) ?? colour;
		if (!axis) return paletteColour(palette, cell.index, order) ?? colour;
		const position = cell[axis] / Math.max(1, values.colourSpacing);
		return (order.endsWith("-interpolate") ? interpolatePalette(palette, position) : paletteColour(palette, Math.floor(position))) ?? colour;
	};
	if (stamp.length) {
		const group = (x, y, rotation, scaleX, scaleY) => ({ type: "group", x, y, rotation: degrees(rotation), scale: 1, scaleX, scaleY, marks: stamp });
		return {
			flat: (cell, { rotation }) => group(cell.x, cell.y, rotation, shapeWidth / 100, 1),
			projected: (point, frame, view) => affine(point, frame, view, (x, y, rotation, scaleX, scaleY) => group(x, y, rotation, (scaleX * shapeWidth) / 100, scaleY)),
		};
	}
	if (values.content === "words") {
		const words = String(values.text ?? "").split(/\s+/).filter(Boolean);
		const word = (cell, x, y, rotation, scaleX = 1, scaleY = 1) => ({
			type: "group",
			x,
			y,
			rotation: degrees(rotation),
			scale: 1,
			scaleX,
			scaleY,
			marks: words.length
				? [{ type: "text", text: words[cell.index % words.length], x: 0, y: -values.fontSize / 2, align: "center", fontSize: values.fontSize, fontFamily: values.fontFamily, fontWeight: 400, fill: colour }]
				: [],
		});
		return {
			flat: (cell, { rotation }) => word(cell, cell.x, cell.y, rotation),
			projected: (point, frame, view, cell) => affine(point, frame, view, (...placed) => word(cell, ...placed)),
		};
	}
	if (values.content === "shape") {
		const scale = length / SHAPE.height;
		const across = (x) => (x - SHAPE.width / 2) * scale * (shapeWidth / 100);
		const along = (y) => (y - SHAPE.height / 2) * scale;
		const polygon = (points, strokeWeight, cell) => ({ type: "polygon", points, fill: cellColour(cell), stroke: cellColour(cell), strokeWeight, lineJoin: "round" });
		return {
			flat: (cell, { rotation, weight }) => {
				const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
				return polygon(
					SHAPE.vertices.map(([vx, vy]) => {
						const [px, py] = [across(vx), along(vy)];
						return { x: cell.x + px * cos - py * sin, y: cell.y + px * sin + py * cos };
					}),
					weight,
					cell,
				);
			},
			projected: (point, frame, view, cell, center) => {
				const points = SHAPE.vertices.map(([vx, vy]) => view.project(offset(point, frame, across(vx), along(vy))));
				return points.every(Boolean) ? polygon(points.map(({ x, y }) => ({ x, y })), frame.weight * center.scale, cell) : null;
			},
		};
	}
	return {
		flat: (cell, { rotation, weight }) => lineGlyph({ ...cell, rotation, length, colour: cellColour(cell), strokeWeight: weight }),
		projected: (point, frame, view, cell, center) => {
			const start = view.project(offset(point, frame, -length / 2));
			const end = view.project(offset(point, frame, length / 2));
			return start && end ? { type: "line", points: [{ x: start.x, y: start.y }, { x: end.x, y: end.y }], stroke: cellColour(cell), strokeWeight: frame.weight * center.scale, lineCap: "round" } : null;
		},
	};
}

function draw2D(values, glyph, phase) {
	return cells(values).map((cell) => glyph.flat(cell, field2D(cell, values, phase)));
}

// Back to front, so nearer glyphs cover farther ones.
function draw3D(values, glyph, phase) {
	const view = camera(values);
	const centred = (cell) => ({ x: cell.x - values.width / 2, y: cell.y - values.height / 2, z: cell.z });
	return cells(values)
		.map((cell) => ({ cell, point: centred(cell), depth: view.rotate(centred(cell)).z }))
		.sort((a, b) => a.depth - b.depth)
		.flatMap(({ cell, point }) => {
			const center = view.project(point);
			if (!center) return [];
			const drawn = glyph.projected(point, field3D(point, values, phase), view, cell, center);
			return drawn ? [drawn] : [];
		});
}

// A glyph's local axes, projected at its point, as the nearest rotation and per-axis scale (the
// original used an affine matrix; group marks have no skew, so its shear is dropped).
function affine(point, frame, view, place) {
	const center = view.project(point);
	const u = view.project(offset(point, frame, 1));
	const v = view.project(offset(point, frame, 0, 1));
	if (!center || !u || !v) return null;
	const [a, b, c, d] = [u.x - center.x, u.y - center.y, v.x - center.x, v.y - center.y];
	const rotation = Math.atan2(b, a);
	return place(center.x, center.y, rotation, Math.hypot(a, b), d * Math.cos(rotation) - c * Math.sin(rotation));
}

const degrees = (rotation) => (rotation * 180) / Math.PI;

export const handle = (inputs, data) => swirlHandle({ ...data, ...inputs });
