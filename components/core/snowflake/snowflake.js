import { IDENTITY, markBounds } from "@lp/sdk/geometry.js";
import { mountBox, moveXY } from "@lp/sdk/handles.js";
import { fold, toD } from "./snowflake-geometry.js";

// A paper snowflake. The paper is folded into a narrow wedge, a shape is cut from it, and it is
// unfolded: what is left, mirrored and turned round the centre, is the snowflake.
//
// The folded paper is a wedge `radius` points long, its apex at the snowflake's centre, its fold
// (the spine of an arm) pointing straight up and its other edge 180 / `arms` degrees round
// clockwise (30° for six arms), so the paper lies right of the spine. `edge` "arc" rounds its far
// end (a sector of a disc), "straight" cuts it square across the spine, `radius` up (six arms
// unfold a hexagon, its sides' middles on the arms).
//
// The shapes wired into `cut` (paths, polygons, rects, circles, an svg's marks, as union reads
// them) are the cut. They are laid on the wedge in its own coordinates: the apex is the point
// (cutX, cutY) of the shapes, up is up, and they are scaled by `cutScale` about it. So with the
// defaults a path drawn round (0, -60) cuts a notch 60 points up the spine; set cutX, cutY to
// where you drew the shape to cut it as it stands. Only what falls on the wedge counts, so draw
// half a branch, its middle on the spine (x = cutX), as the tutorial's step 6 does.
//
// `mode` "cut" takes the shapes out of the paper (scissors); "keep" keeps only the paper inside
// them. `mirror` "yes" unfolds like paper: the wedge is reflected across its fold and the pair
// turned `arms` times round the centre, so every arm is mirror-symmetric; "no" just turns the
// wedge 2 × `arms` times, a pinwheel. `open` (0–1) animates the unfolding as a flat fan: at 0
// the paper is still folded (every layer stacked on the wedge), and as it rises the copies swing
// out either side to their arms while each mirrored copy turns over the spine like a page; 1 is the snowflake.
// `unfold` "repeat" animates it as a radial repeat instead: every copy stands where it ends up,
// and `open` shows them one after another clockwise from the wedge (the wedge alone at 0).
// The unfolded paper is turned `rotation` degrees about
// (x, y), where its centre stands.
//
// `marks` is the snowflake, one path mark whose holes are wound opposite its outlines (as
// union's), so it fills with its holes open. `shadow` "yes" adds a second path mark over it, in
// `shadowColour` (a translucent dark by default), on one side of every fold (the facet clockwise
// of each arm's spine), so the paper looks creased. `wedge` is the folded paper after the cut, placed
// where its first copy lies in the snowflake. Curves are flattened to pieces at most `precision`
// long. The Display shows the folded wedge with the cut over it, beside the unfolded snowflake.

export const id = "snowflake";
export const icon = "./snowflake.svg";
export { fold, toD };
import { SnowflakeDisplay } from "./snowflake-display.js";
export const display = SnowflakeDisplay;

export const schema = {
	arms: { kind: "number", default: 6, min: 1, step: 1 },
	radius: { kind: "number", default: 100, min: 1 },
	mode: { kind: "choice", options: ["cut", "keep"], default: "cut" },
	mirror: { kind: "choice", options: ["yes", "no"], default: "yes" },
	edge: { kind: "choice", options: ["arc", "straight"], default: "arc" },
	open: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	unfold: { kind: "choice", options: ["fan", "repeat"], default: "fan" },
	precision: { kind: "number", default: 1, min: 0.05 },
	x: { kind: "number", default: 300, group: "transform" },
	y: { kind: "number", default: 300, group: "transform" },
	rotation: { kind: "number", default: 0, group: "transform" },
	cutX: { kind: "number", default: 0, group: "transform" },
	cutY: { kind: "number", default: 0, group: "transform" },
	cutScale: { kind: "number", default: 1, step: 0.05, group: "transform" },
	fill: { kind: "colour", default: "black", group: "style" },
	stroke: { kind: "colour", default: null, group: "style" },
	strokeWeight: { kind: "number", default: 1, min: 0, group: "style" },
	shadow: { kind: "choice", options: ["no", "yes"], default: "no", group: "style" },
	shadowColour: { kind: "colour", default: "#00000026", group: "style" },
};

export const inputs = {
	cut: { kind: "marks", collect: true },
	...Object.fromEntries(Object.entries(schema).filter(([, field]) => field.kind !== "choice").map(([key, field]) => [key, { kind: field.kind }])),
};

export const outputs = {
	marks: { kind: "marks" },
	wedge: { kind: "marks" },
};

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const folded = fold(inputs.cut, p);
	const style = { fill: p.fill, stroke: p.stroke, strokeWeight: p.strokeWeight };
	const place = placement(p);
	const placed = (geometry) => toD(geometry.map((polygon) => polygon.map((ring) => ring.map(place))));
	const mark = { type: "path", d: placed(folded.flake), ...style };
	const wedge = { type: "path", d: placed(folded.piece), ...style };
	const marks = [mark];
	// The creases: one side of every fold darkened, over the paper.
	if (p.shadow === "yes") marks.push({ type: "path", d: placed(folded.shade), fill: p.shadowColour, stroke: null, strokeWeight: 0 });
	const result = { marks, wedge: [wedge] };
	// For the Display (not an output): the folded paper, the cut and the snowflake in the wedge's own coordinates.
	return Object.defineProperty(result, "folded", { value: folded });
}

// From the wedge's coordinates to the Frame's: turned `rotation` degrees, the apex at (x, y).
function placement({ x = 0, y = 0, rotation = 0 }) {
	const angle = (rotation * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
	return ([px, py]) => [x + px * cos - py * sin, y + px * sin + py * cos];
}

const inside = (box, { x, y }) => !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

// The Handle: a box round the paper's full reach that moves the centre.
const makeHandle = (mark) => ({
	hit: (at) => inside(markBounds(mark), at),
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x = 0, y = 0, radius = 0 } = current();
					return { left: x - radius, top: y - radius, width: 2 * radius, height: 2 * radius };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: () => () => ({}),
			},
		);
	},
});

export const handle = (_inputs, _data, outputs) => ({ ...makeHandle(outputs.marks[0]), matrix: IDENTITY, bounds: markBounds(outputs.marks[0]) });

export const displayHeight = 115;
