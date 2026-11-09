// An image mark: the image at src, top-left at (x, y), width points wide; its height
// follows the image's aspect ratio.

import { markAspect } from "../core/image-size.js";
import { mountBox, moveXY, resizedImage } from "../core/handles.js";

export const id = "image";
export const icon = "./icons/image.svg";

export const schema = {
	src: { kind: "string", default: "" },
	x: { kind: "number", default: 50, group: "transform" },
	y: { kind: "number", default: 50, group: "transform" },
	width: { kind: "number", default: 100, min: 0, group: "transform" },
};

export const inputs = {
	src: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

export const transform = (inputs, data) => ({
	handle: handle(inputs),
	marks: [
		{ type: "image", x: inputs.x, y: inputs.y, width: inputs.width, src: inputs.src, ...("image" in data ? { image: data.image } : {}) },
	],
});

// The Handle (ADR 0008; movable, ADR 0012): a box over the image that moves `x`/`y` and, from its edges and corners,
// resizes `width` (the height follows the image's aspect ratio, a square until the image loads).
// Wired fields are left alone.
const heightOf = ({ src, width }) => width * (markAspect({ src }) ?? 1);

const handle = (inputs) => ({
	hit: ({ x, y }) => x >= inputs.x && x <= inputs.x + inputs.width && y >= inputs.y && y <= inputs.y + heightOf(inputs),
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		let layout;
		// The box is laid out again when the image arrives and its real height becomes known.
		const track = (run) => (ctx.track(run), (layout = run));
		return mountBox(
			{ ...ctx, current, track },
			{
				bounds: () => {
					const { x, y, width, src } = current();
					const height = width * (markAspect({ src }, () => layout?.()) ?? 1);
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: (grip) => (origin, dx, dy) => resizedImage(origin, markAspect(origin) ?? 1, grip, dx, dy, wired()),
			},
		);
	},
});
