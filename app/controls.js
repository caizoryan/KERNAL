// Controls generated from a component's schema, one per field kind.
// A control shows a value and emits edits; it has no other access to state.

import h from "solid-js/h";

const controls = {
	number: (field, value, edit) =>
		h("input", {
			type: "number",
			min: field.min,
			max: field.max,
			step: field.step ?? "any",
			value: () => value(),
			onChange: (event) => {
				const next = parseFloat(event.target.value);
				if (Number.isFinite(next)) edit(next);
			},
		}),

	string: (_field, value, edit) =>
		h("input", { type: "text", value: () => value(), onChange: (event) => edit(event.target.value) }),

	// One of field.options.
	choice: (field, value, edit) =>
		h(
			"select",
			{ onChange: (event) => edit(event.target.value) },
			field.options.map((option) => h("option", { value: option, selected: () => value() === option }, option)),
		),

	// Any CSS colour; empty means none.
	colour: (_field, value, edit) =>
		h("input", {
			type: "text",
			value: () => value() ?? "",
			onChange: (event) => edit(event.target.value.trim() || null),
		}),
};

export function Controls({ schema, data, edit }) {
	return h(
		"div.controls",
		Object.entries(schema).flatMap(([name, field]) => {
			const control = controls[field.kind];
			if (!control) return [];
			return [h("label", name), control(field, () => data()[name], (value) => edit(name, value))];
		}),
	);
}
