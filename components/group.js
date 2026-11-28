// A group mark: the marks it receives, rotated (degrees) and scaled about their point
// (originX, originY), then moved by (x, y). The transform applies to every child, and to the
// Handles travelling with them, which leave inside its own Handle (a level, ADR 0027, 0028).
// `opacity` (0–1) fades everything in the group together (1, the default, adds nothing).

import { groupMatrix, markBounds, mountBox, mountDots, moveXY, rotatedGroup, scaledGroup, unionBounds } from "../core/handles.js";

export const id = "group";
export const icon = "./icons/group.svg";
export const handles = "level";

export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	rotation: { kind: "number", default: 0, group: "transform" },
	scale: { kind: "number", default: 1, group: "transform" },
	originX: { kind: "number", default: 0, group: "transform" },
	originY: { kind: "number", default: 0, group: "transform" },
	opacity: { kind: "number", default: 1, min: 0, max: 1, step: 0.01, group: "style" },
};

// The input nodes dropped into this node's box are wired into (ADR 0032).
export const container = "marks";

export const inputs = {
	marks: { kind: "marks", collect: true },
	x: { kind: "number" },
	y: { kind: "number" },
	rotation: { kind: "number" },
	scale: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
	opacity: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs) => ({
	handle: {
		...handle(inputs),
		matrix: groupMatrix(inputs),
		bounds: unionBounds(inputs.marks.flat().map(markBounds)),
	},
	marks: [
		{
			type: "group",
			x: inputs.x,
			y: inputs.y,
			rotation: inputs.rotation,
			scale: inputs.scale,
			originX: inputs.originX,
			originY: inputs.originY,
			...(Number.isFinite(inputs.opacity) && inputs.opacity < 1 && { opacity: Math.max(0, inputs.opacity) }),
			marks: inputs.marks.flat() ?? [],
		},
	],
});

// The Handle (ADR 0008; movable, ADR 0012): a box over everything the group draws (its children's x, y, width and
// height, carried through the group's own transform). The box moves the group's `x`/`y`; its
// edges and corners scale the group about its origin. A dot above the box turns `rotation` about
// the box's centre. Wired fields are left alone.
const boxOf = ({ x, y, rotation, scale, originX, originY, marks }) => markBounds({ type: "group", x, y, rotation, scale, originX, originY, marks: marks.flat() });

// The rotate dot sits this many client pixels above the box's top edge, whatever the zoom.
const ROTATE_GAP = 20;

const handle = (inputs) => ({
	hit: ({ x, y }) => {
		const box = boxOf(inputs);
		return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
	},
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const centreOf = (fields) => {
			const box = boxOf(fields);
			return box && { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
		};
		const rotateAt = (fields) => {
			const box = boxOf(fields);
			return box && { x: (box.left + box.right) / 2, y: box.top - ROTATE_GAP / ctx.scale() };
		};
		const root = document.createElement("div");
		root.className = "group-handle";
		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const box = boxOf(current());
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: (grip) => (origin, dx, dy) => scaledGroup({ ...origin, box: boxOf(origin) }, grip, dx, dy, wired()),
			},
		);
		const rotate = mountDots(
			{ ...ctx, current },
			{
				dots: () => {
					const at = rotateAt(current()) ?? { x: 0, y: 0 };
					return [{ key: "rotate", ...at, fields: (origin, dx, dy) => rotatedGroup(origin, centreOf(origin), rotateAt(origin), dx, dy, wired()) }];
				},
			},
		);
		root.append(box, rotate);
		return root;
	},
});
