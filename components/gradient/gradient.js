// A gradient made from two or more colours, offered to other nodes as a colour: wire it into any
// colour input (a rect's fill, a text's fill, a line's stroke) and the mark is painted with it
// across its box (core/gradient.js).
//   type    linear or radial (a circle at the box's centre)
//   angle   a linear gradient's direction in degrees: 0 runs bottom to top, 90 left to right
//   from    the first colour; via, when set, sits viaAt percent along (halfway by default); to is the last
//   stops   more middle stops, each { colour, at } (at a percentage along, 50 when missing); with via
//           they are set in order of position (via first among equals)
// It outputs "linear-gradient(<angle>deg, from, [<middle> <at>%, ...] to)" or "radial-gradient(from, ..., to)"
// (a lone middle stop's position is left out at 50, where CSS would put it anyway). Its Display edits it on the node
// (gradient-display.js): the angle on a dial, the stops on a bar, each stop's colour in a picker.
// With only one of from and to set it outputs that colour; with neither, nothing.

import { loadDisplay } from "../../core/display.js";
import { colour } from "../../app/renderers/colour.js";
import { middleStops } from "./gradient-stops.js";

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
	stops: { kind: "array", default: [] },
};

export const inputs = {
	type: { kind: "choice" },
	angle: { kind: "number" },
	from: { kind: "colour" },
	via: { kind: "colour" },
	viaAt: { kind: "number" },
	to: { kind: "colour" },
	stops: { kind: "array" },
};

export const outputs = { gradient: { kind: "colour" } };

const present = (value) => value != null && value !== "";

export { middleStops };

export const transform = ({ type, angle, from, via, viaAt, to, stops }) => {
	const ends = [from, to].filter(present);
	if (ends.length === 0) return {};
	if (ends.length === 1) return { gradient: colour(ends[0]) };
	const middle = middleStops({ via, viaAt, stops });
	const placed = middle.map((stop) => (middle.length === 1 && stop.at === 50 ? colour(stop.colour) : `${colour(stop.colour)} ${stop.at}%`));
	const list = [colour(from), ...placed, colour(to)].join(", ");
	if (type === "radial") return { gradient: `radial-gradient(${list})` };
	const degrees = Number.isFinite(Number(angle)) ? Number(angle) : 90;
	return { gradient: `linear-gradient(${degrees}deg, ${list})` };
};
