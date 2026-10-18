// The slider's Display: its value dragged between the node's own min and max (falling back to
// the schema's). Shows live while dragging; one drag is one edit.

import h from "solid-js/h";
import { range } from "../../app/controls.js";

export function SliderDisplay({ data, edit }) {
	const field = { min: () => data().min ?? 0, max: () => data().max ?? 1, step: () => data().step ?? "any" };
	return h("div.controls", [h("label", "value"), range(field, () => data().value, (value, live) => edit("value", value, live))]);
}
