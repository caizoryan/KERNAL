// Core map translates between two ranges, including reversed ranges, with an inverse Value Handle.

import { inverseMap, mapRange } from "@lp/sdk/lens.js";
import { inputsOf } from "@lp/sdk/schema.js";

export const icon = "./map.svg";
export const schema = {
	value: { kind: "number", default: 0 },
	fromMin: { kind: "number", default: 0 },
	fromMax: { kind: "number", default: 1 },
	toMin: { kind: "number", default: 0 },
	toMax: { kind: "number", default: 100 },
	clamp: { kind: "choice", options: ["no", "yes"], default: "no", input: false },
};
export const inputs = inputsOf(schema);
export const outputs = { value: { kind: "number" } };
export function transform(inputs, data) {
	const { value, fromMin, fromMax, toMin, toMax } = { ...data, ...inputs };
	return { value: mapRange(value, fromMin, fromMax, toMin, toMax, data.clamp === "yes") };
}
export const editOutput = inverseMap;
