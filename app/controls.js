// Controls generated from a component's schema, one per field kind.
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
				const next = parseFloat(event.target.value);
				if (Number.isFinite(next)) edit(next);
			},
		}),

	// A number dragged between the node's own min and max (falling back to the field's). Shows
	// live while dragging; one drag is one edit.
	slider: (field, value, edit, data) =>
		h("input", {
			type: "range",
			min: () => data().min ?? field.min ?? 0,
			max: () => data().max ?? field.max ?? 1,
			step: () => data().step ?? field.step ?? "any",
			value: () => value(),
			onInput: (event) => {
				const next = parseFloat(event.target.value);
				if (Number.isFinite(next)) edit(next, true);
			},
			onChange: (event) => {
				const next = parseFloat(event.target.value);
				if (Number.isFinite(next)) edit(next);
			},
		}),

	// An {x, y} point dragged on a square pad, each axis between the node's min and max, y growing downward like the canvas. Shows
	// live while dragging; one drag is one edit.
	point: (field, value, edit, data) => {
		const lo = () => data().min ?? field.min ?? 0;
		const hi = () => data().max ?? field.max ?? 1;
		const place = (point) =>
			`left:${((point.x - lo()) / (hi() - lo() || 1)) * 100}%;top:${((point.y - lo()) / (hi() - lo() || 1)) * 100}%`;
		let dragging = null;
		const read = (event, pad) => {
			const box = pad.getBoundingClientRect();
			const across = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
			const down = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
			return { x: lo() + across * (hi() - lo()), y: lo() + down * (hi() - lo()) };
		};
		const dot = h("div.dot", { style: () => place(dragging ?? value()) })();
		const pad = h(
			"div.pad",
			{
				onPointerDown: (event) => {
					pad.setPointerCapture(event.pointerId);
					dragging = read(event, pad);
					dot.style.cssText = place(dragging);
					edit(dragging, true);
				},
				onPointerMove: (event) => {
					if (!dragging) return;
					dragging = read(event, pad);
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
			dot,
		)();
		return pad;
	},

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
			return [h("label", name), control(field, () => data()[name], (value, live) => edit(name, value, live), data)];
		}),
	);
}
