// The Display of the arithmetic components (add, mul, divide): the `amount` typed on the node, and what
// the node outputs, `= result`. `label` is the operator shown beside the amount.

import h from "solid-js/h";
import { control } from "../../app/controls.js";

const arithmeticDisplay = (label) =>
	function ArithmeticDisplay({ data, result, edit }) {
		const field = { kind: "number" };
		const output = () => result()?.outputs?.value;
		return h("div.controls", [
			h("label", label),
			control(field, () => data().amount, (value) => edit("amount", value)),
			h("label", "="),
			h("output", () => (Number.isFinite(output()) ? String(Math.round(output() * 1e6) / 1e6) : "–")),
		]);
	};

export const AddDisplay = arithmeticDisplay("+");
export const MulDisplay = arithmeticDisplay("×");
export const DivideDisplay = arithmeticDisplay("÷");
