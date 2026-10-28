// A group mark: the marks it receives, rotated (degrees) and scaled about their point
// (originX, originY), then moved by (x, y). The transform applies to every child.

import { markBounds, mountBox, movedFields, scaledGroup } from "../core/handles.js";

export const id = "group";
export const icon = "./icons/group.svg";

export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	rotation: { kind: "number", default: 0, group: "transform" },
	scale: { kind: "number", default: 1, group: "transform" },
	originX: { kind: "number", default: 0, group: "transform" },
	originY: { kind: "number", default: 0, group: "transform" },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	x: { kind: "number" },
	y: { kind: "number" },
	rotation: { kind: "number" },
	scale: { kind: "number" },
	originX: { kind: "number" },
	originY: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs) => ({
	handle: handle(inputs),
	marks: [
		{
			type: "group",
			x: inputs.x,
			y: inputs.y,
			rotation: inputs.rotation,
			scale: inputs.scale,
			originX: inputs.originX,
			originY: inputs.originY,
			marks: inputs.marks.flat() ?? [],
		},
	],
});

// The Handle (ADR 0008): a box over everything the group draws (its children's x, y, width and
// height, carried through the group's own transform). The box moves the group's `x`/`y`; its
// edges and corners scale the group about its origin. Wired fields are left alone.
const boxOf = ({ x, y, rotation, scale, originX, originY, marks }) => markBounds({ type: "group", x, y, rotation, scale, originX, originY, marks: marks.flat() });

const handle = (inputs) => ({
	hit: ({ x, y }) => {
		const box = boxOf(inputs);
		return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
	},
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const box = boxOf(current());
					return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
				},
				move: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x", "y"]),
				resize: (grip) => (origin, dx, dy) => scaledGroup({ ...origin, box: boxOf(origin) }, grip, dx, dy, wired()),
			},
		);
	},
});
