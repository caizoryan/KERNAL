// Divides: the numbers wired into `value`, in edge order, the first divided by each of the rest, then
// by the `amount` typed on the node, as `value`. With nothing wired in, it outputs the amount alone.
// Dividing by zero errors the node rather than passing Infinity on.

import { loadDisplay } from "../../core/display.js";

export const id = "divide";
export const icon = "./divide.svg";
export const display = await loadDisplay(() => import("../add/arithmetic-display.js"), "DivideDisplay");

export const schema = { amount: { kind: "number", default: 1 } };
export const inputs = { value: { kind: "number", collect: true }, amount: { kind: "number" } };
export const outputs = { value: { kind: "number" } };

export const transform = (inputs) => {
	if (!inputs.value.length) return { value: inputs.amount };
	const [first, ...divisors] = [...inputs.value, inputs.amount];
	if (divisors.includes(0)) throw new Error("division by zero");
	return { value: divisors.reduce((quotient, divisor) => quotient / divisor, first) };
};
