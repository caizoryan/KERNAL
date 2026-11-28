// A gradient made from two or three colours, offered to other nodes as a colour: wire it into any
// colour input (a rect's fill, a text's fill, a line's stroke) and the mark is painted with it
// across its box (core/gradient.js).
//   type    linear or radial (a circle at the box's centre)
//   angle   a linear gradient's direction in degrees: 0 runs bottom to top, 90 left to right
//   from    the first colour; via, when set, sits viaAt percent along (halfway by default); to is the last
// It outputs "linear-gradient(<angle>deg, from, [via [viaAt%],] to)" or "radial-gradient(from, [via [viaAt%],] to)"
// (the position is left out at 50, where CSS would put via anyway). Its Display edits it on the node
// (gradient-display.js): the angle on a dial, the stops on a bar, each stop's colour in a picker.
// With only one of from and to set it outputs that colour; with neither, nothing.

import { loadDisplay } from "../../core/display.js";
import { colour } from "../../app/renderers/colour.js";

export const id = "gradient";
export const icon = "./gradient.svg";
export const display = await loadDisplay(() => import("./gradient-display.js"), "GradientDisplay");

export const schema = {
	type: { kind: "choice", options: ["linear", "radial"], default: "linear" },
	angle: { kind: "number", default: 90, min: 0, max: 360 },
	from: { kind: "colour", default: "#264653" },
	via: { kind: "colour", default: null },
	viaAt: { kind: "number", default: 50, min: 0, max: 100 },
	to: { kind: "colour", default: "#e9c46a" },
};

export const inputs = {
	type: { kind: "choice" },
	angle: { kind: "number" },
	from: { kind: "colour" },
	via: { kind: "colour" },
	viaAt: { kind: "number" },
	to: { kind: "colour" },
};

export const outputs = { gradient: { kind: "colour" } };

const present = (value) => value != null && value !== "";

export const transform = ({ type, angle, from, via, viaAt, to }) => {
	const ends = [from, to].filter(present);
	if (ends.length === 0) return {};
	if (ends.length === 1) return { gradient: colour(ends[0]) };
	const at = present(viaAt) && Number.isFinite(Number(viaAt)) ? Math.min(100, Math.max(0, Number(viaAt))) : 50;
	const middle = present(via) ? (at === 50 ? colour(via) : `${colour(via)} ${at}%`) : null;
	const stops = [colour(from), middle, colour(to)].filter(present).join(", ");
	if (type === "radial") return { gradient: `radial-gradient(${stops})` };
	const degrees = Number.isFinite(Number(angle)) ? Number(angle) : 90;
	return { gradient: `linear-gradient(${degrees}deg, ${stops})` };
};
