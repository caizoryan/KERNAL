// Controls generated from a component's schema, one per field kind. Fields whose kind has no
// Control here (slider, point, ghost-layout, fold-lines) are edited by their component's Display.
// A control shows a value and emits edits; it has no other access to state. A gesture calls
// edit(value, true) as it goes (shown live, not sent) and edit(value) once when it ends.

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
				const next = event.target.value === "" && field.default === null ? null : parseFloat(event.target.value);
				if (next === null || Number.isFinite(next)) edit(next);
			},
		}),

	string: (_field, value, edit) => h("input", { type: "text", value: () => value(), onChange: (event) => edit(event.target.value) }),

	// One of field.options.
	choice: (field, value, edit) =>
		h(
			"select",
			{ onChange: (event) => edit(event.target.value) },
			field.options.map((option) => h("option", { value: option, selected: () => value() === option }, option))
		),

	// Any CSS colour; empty means none.
	colour: (_field, value, edit) =>
		h("input", {
			type: "text",
			value: () => value() ?? "",
			onChange: (event) => edit(event.target.value.trim() || null),
		}),
};

// Structured fields use JSON; an unquoted value in an arbitrary field is a string.
function structured(field, value, edit) {
	return h("textarea", {
		value: () => JSON.stringify(value() ?? null),
		onChange: (event) => {
			try {
				const next = JSON.parse(event.target.value);
				event.target.setCustomValidity("");
				edit(next);
			} catch {
				if (field.kind === "any") edit(event.target.value);
				else {
					event.target.setCustomValidity("Enter valid JSON.");
					event.target.reportValidity();
				}
			}
		},
	});
}
for (const kind of ["any", "object", "array", "points"]) controls[kind] = structured;

export function Controls({ schema, data, edit }) {
	return h(
		"div.controls",
		Object.entries(schema).flatMap(([name, field]) => {
			if (field.hidden) return [];
			const control = controls[field.kind];
			if (!control) return [];
			return [
				h("label", name),
				control(
					field,
					() => data()[name],
					(value, live) => edit(name, value, live),
					data
				),
			];
		})
	);
}
