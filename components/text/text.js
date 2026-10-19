import { loadDisplay } from "../../core/display.js";
import { mountBox, movedFields, resizedRect } from "../../core/handles.js";
// A text mark: text wrapped inside the box at (x, y), width × height points.
// The first line's top sits at y; lines are `leading` points apart.

export const id = "text";

export const schema = {
	text: { kind: "string", default: "text" },
	x: { kind: "number", default: 50 },
	y: { kind: "number", default: 50 },
	width: { kind: "number", default: 100, min: 0 },
	height: { kind: "number", default: 100, min: 0 },
	fontSize: { kind: "number", default: 12, min: 0 },
	leading: { kind: "number", default: null, min: 0 },
	fontFamily: { kind: "string", default: "sans-serif" },
	fill: { kind: "colour", default: "black" },
	weight: { kind: "number", default: null, min: 100, max: 900, step: 100 },
	align: { kind: "choice", options: ["left", "center", "right"], default: "left" },
};

export const inputs = {
	fontFamily: { kind: "string" },
	fill: { kind: "colour" },
	text: { kind: "string" },
	x: { kind: "number" },
	y: { kind: "number" },
	width: { kind: "number" },
	height: { kind: "number" },
	fontSize: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
	handle: { kind: "handle" },
};

const graphicTransform = (inputs, data) => {
	if ("boundingBox" in data || "fontWeight" in data)
		return {
			marks: [
				{
					type: "text",
					...inputs,
					boundingBox: data.boundingBox ?? 0,
					fontWeight: data.fontWeight ?? 300,
					fontFamily: inputs.fontFamily,
					fill: inputs.fill,
				},
			],
		};
	return {
		marks: [
			{
				type: "text",
				x: inputs.x,
				y: inputs.y,
				width: inputs.width,
				height: inputs.height,
				text: String(inputs.text ?? ""),
				fontSize: inputs.fontSize,
				leading: data.leading ?? inputs.fontSize,
				fontFamily: inputs.fontFamily,
				fill: inputs.fill,
				...(data.weight != null && { fontWeight: data.weight }),
				...(data.align && data.align !== "left" && { align: data.align }),
			},
		],
	};
};

export const transform = (inputs, data) => {
	const output = graphicTransform(inputs, data);
	return { ...output, handle: handle(inputs) };
};

// The Handle (ADR 0008): a box over the text's frame that moves `x`/`y` and, from its edges and
// corners, resizes `width`/`height`. Wired fields are left alone.
const handle = (inputs) => ({
	hit: ({ x, y }) => x >= inputs.x && x <= inputs.x + inputs.width && y >= inputs.y && y <= inputs.y + inputs.height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { x, y, width, height } = current();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => movedFields(origin, dx, dy, wired(), ["x", "y"]),
				resize: (grip) => (origin, dx, dy) => resizedRect(origin, grip, dx, dy, wired()),
			},
		);
	},
});

export const display = await loadDisplay(() => import("./text-display.js"), "TextPreviewDisplay");
