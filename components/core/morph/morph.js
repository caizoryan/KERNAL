import { IDENTITY, markBounds, unionBounds } from "@lp/sdk/geometry.js";
import { mountBox } from "@lp/sdk/handles.js";
import { createMorph } from "./morph-geometry.js";

// Collects the shapes wired into it (paths, polygons and groups, such as an svg node's drawing;
// everything else is ignored) and blends between them by `t`. Each collected shape is a keyframe:
// between i and i + 1, t blends shape i into the next, and t = count is shape 0 again, so the
// loop is seamless (t wraps). Shapes are flattened to paths, group transforms baked in; parts pair
// up by index, an unpaired part growing from or shrinking to its own centre as it fades. The blend
// keeps each shape's own colours, strokes and opacity, blended too.

export const id = "morph";
export const icon = "./morph.svg";

export const schema = {
	t: { kind: "number", default: 0, min: 0 },
};

// The input nodes dropped into this node's box are wired into (ADR 0032).
export const container = "marks";

export const inputs = {
	marks: { kind: "marks", collect: true },
	t: { kind: "number" },
};

// A level (ADR 0027): click the morph, double-click into the shapes it blends, which stand where they are.
export const handles = "level";
export const outputs = { marks: { kind: "marks" }, count: { kind: "number" } };

// The last input read, so animating `t` does not flatten and align the shapes again.
let last = { marks: null, morph: null };
const morphOf = (marks) => {
	if (last.marks !== marks || !last.morph) last = { marks, morph: createMorph(marks) };
	return last.morph;
};

export function transform(inputs) {
	const morph = morphOf(inputs.marks);
	const marks = morph.at(inputs.t ?? 0);
	return {
		marks,
		count: morph.count,
	};
}

const inside = (box, { x, y }) => !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

// The Handle (ADR 0008): a box over the blended shape, for picking the morph in a Frame. The shape
// stands where its keyframes are and has no size of its own, so the box neither moves nor resizes.
const makeHandle = (marks) => ({
	hit: (at) => inside(unionBounds(marks.map(markBounds)), at),
	mount(ctx) {
		const { inputs: current } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { marks: collected, t } = current();
					const box = unionBounds(morphOf(collected).at(t ?? 0).map(markBounds));
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				resize: () => () => ({}),
			},
		);
	},
});

export const handle = (inputs, _data, outputs) => ({ ...makeHandle(outputs.marks), matrix: IDENTITY, bounds: unionBounds((inputs.marks ?? []).flat(Infinity).map(markBounds)) });
