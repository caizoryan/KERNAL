// The editing Controls for one data value, as v1's Inspector had them: a number scrubbed by dragging on it (steppers inside, a
// glyph for X, Y, W, H), text, a font picker, select and switch from @ui-sdk/web, and a colour row (swatch picker, hex, opacity). Each calls `change(value)` as the value moves
// (a live preview) and `commit(value)` once when the interaction ends (one Transaction). Used by app/inspector.js.
import h from "solid-js/h";
import { createSignal, For, Show } from "solid-js";
import { el } from "../ui/el.js";
import { GLYPHS, joinColour, splitColour } from "./controls.js";

const detail = (event) => event.detail?.value;

// A number. Its glyph (X, Y, W, H on the Transform fields), or for the others the field's name in the row, is the scrub
// handle: drag it sideways to change the value (one step per 4px, ⇧ ×10, ⌥ ×0.1), live while dragging and one commit on
// release. The field itself is for typing. Up and down steppers sit inside its right edge. A value of none shows blank.
const rounded = (value) => (Number.isFinite(value) ? String(Number(value.toFixed(3))) : "");
const bounded = (spec, n) => Number(Math.min(spec.max ?? Infinity, Math.max(spec.min ?? -Infinity, n)).toFixed(6));
const stepOf = (spec) => (typeof spec.step === "number" ? spec.step : 1);

// The pointerdown handler that scrubs a number from whatever element it is put on. The drag follows the document, not the
// element, so it survives the element being rebuilt mid-drag. With a `threshold`, a press that doesn't move that far is a
// click: `onClick` runs instead (a number field takes the focus then, to be typed in).
export function scrubber({ value, spec, change, commit, threshold = 0, onClick }) {
	return (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget;
		const doc = handle.ownerDocument;
		const start = { x: event.clientX, y: event.clientY, value: Number.isFinite(value()) ? value() : (spec.min ?? 0) };
		let last = null;
		let moving = threshold === 0;
		const begin = () => {
			moving = true;
			doc.documentElement.classList.add("scrubbing-number");
			handle.classList.add("scrubbing");
		};
		if (moving) begin();
		const move = (e) => {
			if (e.pointerId !== event.pointerId) return;
			if (!moving) {
				if (Math.abs(e.clientX - start.x) < threshold && Math.abs(e.clientY - start.y) < threshold) return;
				begin();
			}
			const next = bounded(spec, start.value + Math.round((e.clientX - start.x) / 4) * stepOf(spec) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1));
			if (next === last) return;
			last = next;
			change(next);
		};
		const up = (e) => {
			if (e.pointerId !== event.pointerId) return;
			doc.removeEventListener("pointermove", move);
			doc.removeEventListener("pointerup", up);
			doc.removeEventListener("pointercancel", up);
			doc.documentElement.classList.remove("scrubbing-number");
			handle.classList.remove("scrubbing");
			if (last !== null) commit(last);
			else if (!moving && e.type === "pointerup") onClick?.(e);
		};
		doc.addEventListener("pointermove", move);
		doc.addEventListener("pointerup", up);
		doc.addEventListener("pointercancel", up);
	};
}

export function NumberControl({ label, value, spec, change, commit }) {
	const typed = (event) => {
		const text = event.currentTarget.value.trim();
		if (text === "" && (spec.default === null || spec.default === undefined)) return commit(null);
		const next = Number.parseFloat(text);
		if (Number.isFinite(next)) commit(bounded(spec, next));
		else event.currentTarget.value = rounded(value());
	};
	const nudge = (direction) => commit(bounded(spec, (Number.isFinite(value()) ? value() : (spec.min ?? 0)) + direction * stepOf(spec)));
	const stepper = (direction, name) => h(`button.stepper.${direction > 0 ? "up" : "down"}`, { type: "button", tabIndex: -1, "aria-label": `${name} ${label}`, "on:pointerdown": (e) => (e.preventDefault(), e.stopPropagation()), "on:click": () => nudge(direction) });
	return el(
		"span.control.number",
		{ classList: { prefixed: Boolean(GLYPHS[label]) } },
		GLYPHS[label] ? h("span.prefix.scrub", { title: `Drag to change ${label}`, "on:pointerdown": scrubber({ value, spec, change, commit }) }, GLYPHS[label]) : null,
		// Drag sideways on the field to scrub it; a click without a drag puts the caret in, to type.
		h("input.scrubbable", {
			type: "text",
			inputmode: "decimal",
			spellcheck: false,
			"aria-label": label,
			placeholder: spec.default === null ? "auto" : "",
			value: () => rounded(value()),
			"on:change": typed,
			"on:keydown": (e) => e.key === "Enter" && e.currentTarget.blur(),
			"on:pointerdown": (e) => {
				const input = e.currentTarget;
				if (input === input.ownerDocument.activeElement || input.readOnly || input.disabled) return;
				scrubber({ value, spec, change, commit, threshold: 3, onClick: () => (input.focus(), input.select()) })(e);
			},
		}),
		h("span.steppers", stepper(1, "Increase"), stepper(-1, "Decrease")),
	);
}

// The font Control (v1's font-picker), for string fields with `control: "font"`: a field that filters the font families
// (the generic ones, the faces this page declares and the ones the server offers) each shown in its own face. Enter on
// text that matches nothing sets it as typed, so a stack like "Cera, sans-serif" stays possible.
const GENERIC = ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"];
const declared = () => [...new Set([...GENERIC, ...[...(globalThis.document?.fonts ?? [])].map((face) => face.family.replace(/^["']|["']$/g, ""))])];
const [families, setFamilies] = createSignal(declared());
let fetched = false;
const fetchFamilies = () => {
	if (fetched) return;
	fetched = true;
	fetch("/api/fonts").then((response) => response.json()).then((installed) => setFamilies([...new Set([...declared(), ...installed])]), () => {});
};
export function FontControl({ label, value, commit }) {
	fetchFamilies();
	const [query, setQuery] = createSignal(null);
	const [active, setActive] = createSignal(0);
	const matches = () => families().filter((family) => family.toLowerCase().includes((query() ?? "").trim().toLowerCase())).slice(0, 200);
	const pick = (family) => {
		setQuery(null);
		if (family && family !== value()) commit(family);
	};
	let list;
	const face = (family) => (GENERIC.includes(family) ? family : `"${family}"`);
	return el(
		"div.control.font-picker",
		h("input.font-search", {
			type: "text",
			spellcheck: false,
			"aria-label": label,
			value: () => query() ?? value() ?? "",
			style: () => ({ "font-family": query() === null && value() ? face(value()) : undefined }),
			"on:focus": (e) => (e.currentTarget.select(), setQuery(""), setActive(0)),
			"on:input": (e) => (setQuery(e.currentTarget.value), setActive(0)),
			"on:keydown": (e) => {
				if (e.key === "ArrowDown" || e.key === "ArrowUp") {
					e.preventDefault();
					setActive(Math.max(0, Math.min(matches().length - 1, active() + (e.key === "ArrowDown" ? 1 : -1))));
					list?.children[active()]?.scrollIntoView({ block: "nearest" });
				} else if (e.key === "Enter") {
					pick(matches()[active()] ?? (query()?.trim() || null));
					e.currentTarget.blur();
				} else if (e.key === "Escape") {
					e.stopPropagation();
					setQuery(null);
					e.currentTarget.blur();
				}
			},
			"on:blur": () => setQuery(null),
		}),
		h(Show, { when: () => query() !== null }, () =>
			el("ul.font-list", { ref: (node) => (list = node) },
				h(For, { each: matches, fallback: h("li.font-empty", "No match; Enter sets it as typed") }, (family, index) =>
					h("li.font-option", {
						style: { "font-family": face(family) },
						classList: () => ({ active: index() === active(), current: family === value() }),
						"on:pointerdown": (e) => (e.preventDefault(), pick(family)), // before the field's blur closes the list
						"on:pointerenter": () => setActive(index()),
					}, family)))),
	);
}

// Text: a field, or for a `multiline` string (text that keeps its line breaks) a box that grows with it. Commits on change.
export function TextControl({ label, value, spec, commit }) {
	const props = { "aria-label": label, spellcheck: false, value: () => value() ?? "", "on:change": (e) => commit(e.currentTarget.value) };
	return el("span.control.text", spec.multiline ? h("textarea", { ...props, rows: () => Math.min(8, Math.max(2, String(value() ?? "").split("\n").length)) }) : h("input", { type: "text", ...props }));
}

// JSON / array / object control: edits structured data cleanly as JSON.
export function JsonControl({ label, value, commit }) {
	const [bad, setBad] = createSignal(false);
	const format = (v) => {
		try {
			return JSON.stringify(v ?? null);
		} catch {
			return String(v ?? "");
		}
	};
	return el("span.control.text.json", h("input", {
		type: "text",
		spellcheck: false,
		"aria-label": label,
		"aria-invalid": () => String(bad()),
		value: () => format(value()),
		"on:input": () => setBad(false),
		"on:change": (e) => {
			try {
				const parsed = JSON.parse(e.currentTarget.value);
				setBad(false);
				commit(parsed);
			} catch {
				setBad(true);
			}
		},
	}));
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

// The colour row as v1 had it: a swatch that opens a picker (area, hue), the hex digits, the opacity, and the = button (an Expression, which can read @ and #). A null colour (none)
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
		// One `=` button: an Expression covers reading another node's output (@) or field (#) too.
		h("span.ref-buttons", h("button", { type: "button", title: "Edit as an Expression (= @node.output, #node.field)", "aria-label": "Edit as an Expression", "on:click": () => onReference("") }, "=")),
	);
}
