// A circular arc with open, chord, and pie closures, and its SVG path output.
import { circleHandle } from "@lp/sdk/handles.js";
import { inputsOf, position, strokeStyle } from "@lp/sdk/schema.js";

export const icon = "./arc.svg";
export const schema = {
	radius: { kind: "number", default: 100, min: 0 },
	start: { kind: "number", default: 180 },
	end: { kind: "number", default: 360 },
	close: { kind: "choice", options: ["open", "chord", "pie"], default: "open", input: false },
	...position(150),
	...strokeStyle(),
	lineCap: { kind: "choice", options: ["butt", "round", "square"], default: "butt", input: false, group: "Style" },
	lineJoin: { kind: "choice", options: ["miter", "round", "bevel"], default: "miter", input: false, group: "Style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" }, d: { kind: "string" } };
export function transform(inputs, data) {
	const fields = { ...data, ...inputs };
	const d = arcPath(fields.radius, fields.start, fields.end, fields.close);
	return { d, marks: d ? [{ ...fields, type: "path", d }] : [] };
}
export const handle = (inputs, data) => circleHandle({ ...data, ...inputs });

const round = (number) => Math.round(number * 1000) / 1000;
function arcPath(radius, start, end, close) {
	const r = Math.abs(radius);
	const from = Math.min(start, end);
	const sweep = Math.min(Math.abs(end - start), 360);
	if (!r || !sweep) return "";
	const at = (degrees) => {
		const angle = degrees * Math.PI / 180;
		return `${round(r * Math.cos(angle))} ${round(r * Math.sin(angle))}`;
	};
	const half = `A${round(r)} ${round(r)} 0 0 1`;
	const curve = `M${at(from)} ${half} ${at(from + sweep / 2)} ${half} ${at(from + sweep)}`;
	if (close === "open") return curve;
	return close === "pie" && sweep < 360 ? `${curve} L0 0 Z` : `${curve} Z`;
}
