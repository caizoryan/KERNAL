// Divides: the numbers wired into `value`, in edge order, the first divided by each of the rest, then
// by the `amount` typed on the node, as `value`. With nothing wired in, it outputs the amount alone.
// Dividing by zero errors the node rather than passing Infinity on.


import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./divide.svg";

export const schema = { amount: { kind: "number", default: 1 } };
export const inputs = inputsOf(schema, { value: { kind: "number", collect: true } });
export const outputs = { value: { kind: "number" } };

export const transform = (inputs, data = {}) => {
	if (!inputs.value?.length) return { value: (inputs.amount ?? data.amount) };
	const [first, ...divisors] = [...inputs.value, (inputs.amount ?? data.amount)];
	if (divisors.includes(0)) throw new Error("division by zero");
	return { value: divisors.reduce((quotient, divisor) => quotient / divisor, first) };
};
