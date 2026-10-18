import { loadDisplay } from "../../core/display.js";
import { commandsToMarks, marksToCommands } from "../../core/drawing.js";

// A Frame: displays the marks it receives on the Board, at width × height points, through
// the renderer chosen in its node data. Exports SVG, and PNG or JPEG at `dpi`.

export const id = "frame";

export const display = await loadDisplay(() => import("./frame-display.js"), "FrameDisplay");
// Drawing aliases must be chosen per edge so mixed marks and commands keep edge order.
export const packetInputs = true;

export const schema = {
	width: { kind: "number", default: 300, min: 1 },
	height: { kind: "number", default: 300, min: 1 },
	renderer: { kind: "choice", options: ["canvas", "svg"], default: "canvas" },
	dpi: { kind: "number", default: 300, min: 1 },
	index: { kind: "number", default: null, min: 0, step: 1 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	draw: { kind: "drawing", collect: true },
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
	const received = packets?.filter((packet) => !(packet.handle && packet.marks === undefined && packet.draw === undefined)) ?? [...(inputs.draw ?? []).map((draw) => ({ draw })), ...(inputs.marks ?? []).map((marks) => ({ marks }))];
	let draw = received.map((packet) => packet.draw ?? ["Group", { draw: marksToCommands(packet.marks ?? []) }]);
	if (data.index != null) {
		if (draw.length === 1 && Array.isArray(draw[0])) draw = draw[0];
		draw = [draw[data.index]];
	}
	const marks =
		data.index != null
			? commandsToMarks(draw)
			: received.flatMap((packet) => (packet.draw !== undefined ? commandsToMarks([packet.draw]) : packet.marks ?? []));
	const outputs = { marks, ...(draw.length && { draw: ["Group", { draw }] }) };
	return Object.defineProperty(outputs, "handles", { value: handles });
};
