// The editing Controls for one data value, built from @ui-sdk/web elements: scrubbable number (with steppers and a prefix glyph),
// slider, text, select, switch, and a colour row (swatch picker, hex, opacity). Each calls `change(value)` as the value moves
// (a live preview) and `commit(value)` once when the interaction ends (one Transaction). Used by app/inspector.js.
import h from "solid-js/h";
import { el } from "../ui/el.js";
import { GLYPHS, joinColour, splitColour } from "./controls.js";

const detail = (event) => event.detail?.value;
const lastOf = (value) => (Array.isArray(value) ? value[0] : value);

// A number: the glyph (X, Y, W, H) or the field's name scrubs it when dragged; a typed field with up and down steppers.
export function NumberControl({ label, value, spec, change, commit }) {
	return el(
		"ui-number-input.control.number",
		{ value: () => (Number.isFinite(value()) ? value() : null), min: spec.min, max: spec.max, step: spec.step ?? 1, "on:valuechange": (e) => detail(e) !== null && change(detail(e)), "on:valuecommit": (e) => detail(e) !== null && commit(detail(e)) },
		h("ui-number-input-group", h("ui-number-input-scrub-area", h("span.prefix", GLYPHS[label] ?? label)), h("ui-number-input-control", h("input", { "aria-label": label })), h("span.steppers", h("ui-number-input-increment", h("button", { "aria-label": `Increase ${label}` }, "▴")), h("ui-number-input-decrement", h("button", { "aria-label": `Decrease ${label}` }, "▾")))),
	);
}

// A slider for a bounded number, with the same typed field beside it.
export function SliderControl({ label, value, spec, change, commit }) {
	return el(
		"div.control.slider",
		h(
			"ui-slider",
			{ value: () => (Number.isFinite(value()) ? value() : spec.min), min: spec.min, max: spec.max, step: spec.step ?? (spec.max - spec.min <= 10 ? 0.01 : 1), "on:valuechange": (e) => change(lastOf(detail(e))), "on:valuecommit": (e) => commit(lastOf(detail(e))) },
			h("ui-slider-control", h("ui-slider-track", h("ui-slider-indicator"), h("ui-slider-thumb", { "aria-label": label }))),
		),
		NumberControl({ label: "", value, spec, change, commit }),
	);
}

export function TextControl({ label, value, commit }) {
	return el("ui-input.control.text", h("input", { "aria-label": label, value, "on:change": (e) => commit(e.currentTarget.value) }));
}

export function SelectControl({ label, value, spec, commit }) {
	return el(
		"ui-select.control.select",
		{ items: spec.options, value, "on:valuechange": (e) => commit(detail(e)) },
		h("ui-select-trigger", h("button", { "aria-label": label }, h("ui-select-value"))),
		h("ui-select-content", ...spec.options.map((option) => h("ui-select-item", { value: option }, option))),
	);
}

export function SwitchControl({ label, value, commit }) {
	return el("ui-switch.control", { checked: () => Boolean(value()), "aria-label": label, "on:checkedchange": (e) => commit(detail(e)) }, h("ui-switch-thumb"));
}

// The colour row as v1 had it: a swatch that opens a picker (area, hue), the hex digits, the opacity, and the @ # = buttons. A null colour (none)
// shows a crossed swatch and blank hex.
export function ColourControl({ label, value, change, commit, onReference = () => {} }) {
	const parts = () => splitColour(value());
	return el(
		"div.control.colour",
		h(
			"ui-popover",
			h("ui-popover-trigger", h("button.swatch", { "aria-label": label, classList: () => ({ none: !value() }), style: () => ({ background: value() ?? "transparent" }) })),
			h(
				"ui-popover-content",
				h(
					"ui-color-picker",
					{ value: () => value() ?? "#000000", "aria-label": label, "on:valuechange": (e) => change(detail(e)), "on:valuecommit": (e) => commit(detail(e)) },
					h("ui-color-picker-area", h("ui-color-picker-area-thumb")),
					h("ui-color-picker-slider", { channel: "hue" }, h("ui-color-picker-slider-thumb")),
					h("ui-color-picker-slider", { channel: "alpha" }, h("ui-color-picker-slider-thumb")),
				),
			),
		),
		h("input.hex", { "aria-label": `${label} hex`, value: () => (value() ? parts().hex : ""), "on:change": (e) => commit(joinColour(e.currentTarget.value, parts().alpha)) }),
		h("input.alpha", { "aria-label": `${label} opacity`, value: () => `${parts().alpha}%`, "on:change": (e) => commit(joinColour(parts().hex, Number.parseFloat(e.currentTarget.value) || 0)) }),
		h("span.ref-buttons", ...[["@", "Read another node's output"], ["#", "Read another node's field"], ["=", "Edit as an Expression"]].map(([glyph, title]) => h("button", { type: "button", title, "aria-label": title, "on:click": () => onReference(glyph === "=" ? "" : glyph) }, glyph))),
	);
}
