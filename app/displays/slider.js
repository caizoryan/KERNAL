// The slider's Display: its value dragged between the node's own min and max (falling back to
// the schema's). Shows live while dragging; one drag is one edit.

import h from "solid-js/h";

export function SliderDisplay({ data, edit }) {
	const field = { min: 0, max: 1 };
	return h("div.controls", [
		h("label", "value"),
		h("input", {
			type: "range",
			min: () => data().min ?? field.min,
			max: () => data().max ?? field.max,
			step: () => data().step ?? "any",
			value: () => data().value,
			onInput: (event) => {
				const next = parseFloat(event.target.value);
				if (Number.isFinite(next)) edit("value", next, true);
			},
			onChange: (event) => {
				const next = parseFloat(event.target.value);
				if (Number.isFinite(next)) edit("value", next);
			},
		}),
	]);
}
