import { loadDisplay } from "../../core/display.js";

// A Frame: displays the marks it receives on the Board, at width × height points, through
// the renderer chosen in its node data. Exports SVG, and PNG or JPEG at `dpi`. `width` and `height`
// may be wired in from other nodes; unwired, they are node data.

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
};

export const inputs = {
	width: { kind: "number" },
	height: { kind: "number" },
	marks: { kind: "marks", collect: true },
	handle: { kind: "handle", collect: true },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data, { packets } = {}) => {
	// Handles are kept apart from the marks: an unenumerated `handles` on the outputs, so it makes
	// no port, never reaches a downstream edge and never serialises. Each Handle is linked to the
	// node it came from. A Frame with Handles wired in is editable.
	const handles = (packets ?? []).filter((packet) => packet.handle).map((packet) => ({ node: packet.source, handle: packet.handle }));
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
	const outputs = { marks: shown.flat(Infinity) };
	return Object.defineProperty(outputs, "handles", { value: handles });
};
