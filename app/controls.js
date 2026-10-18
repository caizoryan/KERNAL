// Controls generated from a component's schema, one per field kind, shown by the Inspector. Kinds a
// component's Display edits richly (slider, point, ghost-layout, fold-lines) fall back here to a
// plain number input or JSON editor, so the Inspector hides no field. The range and pad Controls
// are shared with those Displays.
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
for (const kind of ["any", "object", "array", "points", "point", "ghost-layout", "fold-lines"]) controls[kind] = structured;
controls.slider = controls.number;

// A number dragged along a range; `field.min`, `field.max` and `field.step` may be reactive.
export function range(field, value, edit) {
	const read = (event) => parseFloat(event.target.value);
	return h("input", {
		type: "range",
		min: field.min,
		max: field.max,
		step: field.step,
		value: () => value(),
		onInput: (event) => Number.isFinite(read(event)) && edit(read(event), true),
		onChange: (event) => Number.isFinite(read(event)) && edit(read(event)),
	});
}

// An {x, y} point dragged on a square pad, each axis between lo() and hi(), y growing downward.
export function pad({ lo, hi }, value, edit) {
	const span = () => hi() - lo() || 1;
	const place = (point) => `left:${((point.x - lo()) / span()) * 100}%;top:${((point.y - lo()) / span()) * 100}%`;
	let dragging = null;
	const read = (event, element) => {
		const box = element.getBoundingClientRect();
		const across = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		const down = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
		return { x: lo() + across * span(), y: lo() + down * span() };
	};
	const dot = h("div.dot", { style: () => place(dragging ?? value()) })();
	const element = h(
		"div.pad",
		{
			onPointerDown: (event) => {
				element.setPointerCapture(event.pointerId);
				dragging = read(event, element);
				dot.style.cssText = place(dragging);
				edit(dragging, true);
			},
			onPointerMove: (event) => {
				if (!dragging) return;
				dragging = read(event, element);
				dot.style.cssText = place(dragging);
				edit(dragging, true);
			},
			onPointerUp: () => {
				if (!dragging) return;
				const next = dragging;
				dragging = null;
				edit(next);
			},
		},
		dot
	)();
	return element;
}

// The Control for a field's kind.
export function control(field, value, edit) {
	return controls[field.kind]?.(field, value, edit);
}
