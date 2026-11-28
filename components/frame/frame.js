import { loadDisplay } from "../../core/display.js";
import { IDENTITY, mountBox, resizedRect } from "../../core/handles.js";

// A Frame: displays the marks it receives on the Board, at width × height points, through
// the renderer chosen in its node data. Exports SVG, and PNG or JPEG at `dpi`. `width` and `height`
// may be wired in from other nodes; unwired, they are node data. The Handles travelling with its
// marks (ADR 0028) are shown and edited in it unless `handles` is "off", and leave with its marks
// inside its own Handle, as a group's do (a level, ADR 0027).

export const id = "frame";
export const icon = "./frame.svg";

export const display = await loadDisplay(() => import("./frame-display.js"), "FrameDisplay");
// Packets are kept per edge so `index` can pick one received set of marks.
export const packetInputs = true;

export const schema = {
	width: { kind: "number", default: 300, min: 1, group: "transform" },
	height: { kind: "number", default: 300, min: 1, group: "transform" },
	renderer: { kind: "choice", options: ["canvas", "svg"], default: "canvas" },
	dpi: { kind: "number", default: 300, min: 1 },
	index: { kind: "number", default: null, min: 0, step: 1 },
	handles: { kind: "choice", options: ["on", "off"], default: "on" },
};

export const handles = "level";

// The input nodes dropped into this node's box are wired into (ADR 0032).
export const container = "marks";

export const inputs = {
	width: { kind: "number" },
	height: { kind: "number" },
	marks: { kind: "marks", collect: true },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data, { packets } = {}) => {
	const received = packets?.filter((packet) => "marks" in packet) ?? (inputs.marks ?? []).map((marks) => ({ marks }));
	// Each received packet is one set of marks, a list of marks (or of lists, when a collector
	// gathered several Frames' marks) kept flat in edge order.
	let shown = received.map((packet) => (packet.marks ?? []).flat(Infinity));
	if (data.index != null) {
		// A single packet holding a list of mark lists (a collector's spreads) is picked within;
		// otherwise the Nth received packet is shown.
		const spreads = received.length === 1 && received[0].marks?.some(Array.isArray) ? received[0].marks : shown;
		shown = [spreads[data.index] ?? []];
	}
	// Its own Handle: marked as a Frame's, so the Handles evaluation places in it (`children`) are
	// shown here (see framePlacements). Its marks leave unmoved, so they keep their points.
	const page = { left: 0, top: 0, right: inputs.width, bottom: inputs.height };
	const handle = { ...pageHandle(inputs), frame: true, editable: data.handles !== "off", matrix: IDENTITY, bounds: page };
	return { marks: shown.flat(Infinity), handle };
};

// The Frame's own Handle (ADR 0008): a box over its page, hit anywhere on it, so a Frame wired into
// another is picked and entered like a group. It never moves (a Frame has no position in its
// marks); its east and south sides resize `width` and `height`, never below 1. Wired fields are left alone.
const pageHandle = ({ width, height }) => ({
	hit: ({ x, y }) => x >= 0 && x <= width && y >= 0 && y <= height,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		return mountBox(
			{ ...ctx, current },
			{
				bounds: () => {
					const { width, height } = current();
					return { left: 0, top: 0, width, height };
				},
				resize: (grip) => (origin, dx, dy) => pageResized(origin, grip, dx, dy, wired()),
			},
		);
	},
});

// The page has no `x`/`y`, so the west and north sides hold still.
export function pageResized({ width, height }, grip, dx, dy, wired) {
	const out = resizedRect({ x: 0, y: 0, width, height }, grip, dx, dy, [...wired, "x", "y"]);
	return Object.fromEntries(Object.entries(out).map(([key, value]) => [key, Math.max(1, value)]));
}
