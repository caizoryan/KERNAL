// Controls generated from a component's schema, one per field kind, shown by the Inspector. Kinds a
// component's Display edits richly (slider, point, ghost-layout, fold-lines, keyframes, strokes) fall back here to a
// plain number input or JSON editor, so the Inspector hides no field. The range and pad Controls
// are shared with those Displays.
// A control shows a value and emits edits; it has no other access to state. A gesture calls
// edit(value, true) as it goes (shown live, not sent) and edit(value) once when it ends.

import h from "solid-js/h";
import { colourControl } from "./colour-picker.js";
import { fontControl } from "./font-picker.js";

// Numbers show at most 3 decimal places; the stored value keeps its full precision until edited.
const rounded = (value) => (typeof value === "number" ? Number(value.toFixed(3)) : value);

const controls = {
	number: (field, value, edit) =>
		withSteppers(h("input", {
			type: "number",
			min: field.min,
			max: field.max,
			step: field.step ?? "any",
			placeholder: field.placeholder,
			value: () => rounded(value()),
			onChange: (event) => {
				const next = event.target.value === "" && field.default === null ? null : parseFloat(event.target.value);
				if (next === null || Number.isFinite(next)) edit(next);
			},
			onPointerDown: (event) => scrub(event, field, edit),
		})()),

	// A `multiline` string (source code) gets a textarea, which keeps its line breaks.
	string: (field, value, edit) =>
		h(field.multiline ? "textarea" : "input", { ...(!field.multiline && { type: "text" }), value: () => value(), onChange: (event) => edit(event.target.value) }),

	// A list of names, typed comma-separated.
	names: (field, value, edit) =>
		h("input", {
			type: "text",
			value: () => (value() ?? []).join(", "),
			onChange: (event) => edit(event.target.value.split(",").map((name) => name.trim()).filter(Boolean)),
		}),

	// One of field.options.
	choice: (field, value, edit) =>
		h(
			"select",
			{ onChange: (event) => edit(event.target.value) },
			field.options.map((option) => h("option", { value: option, selected: () => value() === option }, option))
		),

	// Runs (styled slices of a text) are edited in the text editor; here a read-only summary.
	runs: (field, value) => h("span.runs-summary", () => (() => { const n = Array.isArray(value()) ? value().length : 0; return `${n} ${n === 1 ? "run" : "runs"}`; })()),

	// Any CSS colour; null means none. A swatch that opens a picker (colour-picker.js).
	colour: colourControl,
};

// Controls a field opts into with `control: "<name>"`, in place of its kind's. The field keeps its
// kind (so edges and matching across a selection are unchanged); only the Inspector's widget differs.
const special = {
	font: fontControl,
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
for (const kind of ["any", "object", "array", "points", "point", "ghost-layout", "fold-lines", "keyframes", "strokes"]) controls[kind] = structured;
controls.slider = controls.number;

// Dragging sideways on a number input scrubs its value: right raises it, left lowers it, one step
// per 4 pixels (⇧ ×10, ⌥ ×0.1). A press that barely moves is an ordinary click into the input.
// Live while dragging, one edit on release.
const SCRUB_THRESHOLD = 3;
function scrub(event, field, edit) {
	if (event.button !== 0 || event.target === globalThis.document.activeElement) return;
	const input = event.currentTarget;
	const start = { x: event.clientX, value: parseFloat(input.value) || 0 };
	const step = typeof field.step === "number" ? field.step : 1;
	let scrubbing = false;
	let last = null;
	input.setPointerCapture(event.pointerId);
	const at = (e) => {
		const scale = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
		const raw = start.value + (Math.round((e.clientX - start.x) / 4) * step * scale);
		const bounded = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, raw));
		return Number(bounded.toFixed(6));
	};
	const move = (e) => {
		if (!scrubbing && Math.abs(e.clientX - start.x) < SCRUB_THRESHOLD) return;
		if (!scrubbing) {
			scrubbing = true;
			input.classList.add("scrubbing");
		}
		e.preventDefault();
		last = at(e);
		input.value = last;
		edit(last, true);
	};
	const up = (e) => {
		input.removeEventListener("pointermove", move);
		input.removeEventListener("pointerup", up);
		input.removeEventListener("pointercancel", up);
		input.classList.remove("scrubbing");
		input.releasePointerCapture?.(e.pointerId);
		if (!scrubbing) return;
		input.blur();
		edit(last);
	};
	input.addEventListener("pointermove", move);
	input.addEventListener("pointerup", up);
	input.addEventListener("pointercancel", up);
}

// A number input with its own up and down buttons inside its right edge, in place of the browser's
// spinners (hidden in style.css), so they take the theme. A press steps the value by the input's
// step (1 when it is "any"), kept within min and max, and fires `change` as typing would.
export function withSteppers(input) {
	const nudge = (direction) => {
		const step = Number(input.step) || 1;
		let next = (parseFloat(input.value) || 0) + direction * step;
		if (input.min !== "") next = Math.max(Number(input.min), next);
		if (input.max !== "") next = Math.min(Number(input.max), next);
		input.value = String(Number(next.toFixed(6)));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	};
	const stepper = (direction, label) =>
		h(`button.stepper.${direction > 0 ? "up" : "down"}`, {
			type: "button",
			tabIndex: -1,
			"aria-label": label,
			// Keeps focus in the field, and the press away from the Board and the Inspector's scrub.
			onPointerDown: (event) => (event.preventDefault(), event.stopPropagation()),
			onClick: () => nudge(direction),
		});
	return h("span.number", input, h("span.steppers", stepper(1, "Increase"), stepper(-1, "Decrease")));
}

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
		// The browser steps a focused range by one on arrows; ⇧ makes it ten.
		onKeyDown: (event) => {
			const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
			if (!event.shiftKey || !direction || event.target.step === "any") return;
			event.preventDefault();
			direction > 0 ? event.target.stepUp(10) : event.target.stepDown(10);
			if (Number.isFinite(read(event))) edit(read(event));
		},
	});
}

// An {x, y} point dragged on a square pad. Each axis has its own range, `x` and `y` as { lo, hi }
// accessors; a reversed range (lo above hi) flips that axis. Down is y's `hi`.
export function pad({ x: xr, y: yr }, value, edit) {
	const span = ({ lo, hi }) => hi() - lo() || 1;
	const along = ({ lo }, r, v) => ((v - lo()) / span(r)) * 100;
	const place = (point) => `left:${along(xr, xr, point.x)}%;top:${along(yr, yr, point.y)}%`;
	let dragging = null;
	const read = (event, element) => {
		const box = element.getBoundingClientRect();
		const across = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		const down = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
		return { x: xr.lo() + across * span(xr), y: yr.lo() + down * span(yr) };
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
	return (special[field.control] ?? controls[field.kind])?.(field, value, edit);
}
