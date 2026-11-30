// gradient's Display: an editor for the gradient on the node. From the top:
//
//   the gradient over the checkerboard; for a linear one, a dial from its centre: drag the knob round
//   to set `angle` (⇧ snaps to 15°)
//   Linear / Radial, and the angle typed in
//   a bar with the stops on it: from at the left, to at the right, via where `viaAt` puts it and each
//   of `stops` at its `at`. Click a stop to pick it, drag a middle one along the bar, double-click the
//   bar to add a stop there (via first, then onto `stops`), × drops the picked middle stop
//   the colour picker (app/colour-picker.js) for the picked stop
//
// It shows what the node evaluated with, wired inputs and all; a wired field takes no edit (its stop
// can be picked to see it, but the picker is dimmed). Drags show live and are one edit when they end.

import h from "solid-js/h";
import { createEffect, createSignal, untrack, Index } from "solid-js";
import { colourPicker, checkered } from "/app/colour-picker.js";
import { middleStops } from "./gradient-stops.js";

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const present = (value) => value != null && value !== "";

// Follows a press on `element` until release: `at(event, live)` on press, each move and release.
function follow(element, at) {
	let dragging = false;
	element.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		event.stopPropagation(); // the press belongs to the editor, not the Board
		event.preventDefault();
		try {
			element.setPointerCapture(event.pointerId);
		} catch {}
		dragging = at(event, true) !== false;
	});
	element.addEventListener("pointermove", (event) => dragging && at(event, true));
	const release = (event) => {
		if (!dragging) return;
		dragging = false;
		at(event, false);
	};
	element.addEventListener("pointerup", release);
	element.addEventListener("pointercancel", release);
}

export function GradientDisplay({ data, result, editFields }) {
	const wired = () => result()?.wired ?? [];
	const free = (field) => !wired().includes(field);
	const value = (field) => (result()?.inputs ?? data())[field];
	const set = (field, next, live) => free(field) && editFields({ [field]: next }, live);

	const type = () => (value("type") === "radial" ? "radial" : "linear");
	const angle = () => (Number.isFinite(Number(value("angle"))) ? Number(value("angle")) : 90);
	const hasVia = () => present(value("via"));
	const extra = () => (Array.isArray(value("stops")) ? value("stops") : []);
	const shown = () => result()?.outputs?.gradient;
	const percent = (v) => clamp(present(v) && Number.isFinite(Number(v)) ? Number(v) : 50, 0, 100);

	// A stop is "from", "to", "via" or an index into `stops`. Its colour, position and edits:
	const isMiddle = (key) => key === "via" || typeof key === "number";
	const exists = (key) => (key === "via" ? hasVia() : typeof key === "number" ? key < extra().length : true);
	const colourOf = (key) => (typeof key === "number" ? extra()[key]?.colour : value(key));
	const atOf = (key) => (key === "via" ? percent(value("viaAt")) : typeof key === "number" ? percent(extra()[key]?.at) : key === "to" ? 100 : 0);
	const freeColour = (key) => free(typeof key === "number" ? "stops" : key);
	const freeAt = (key) => free(key === "via" ? "viaAt" : "stops");
	const editStop = (index, change, live) => set("stops", extra().map((stop, i) => (i === index ? { ...stop, ...change } : stop)), live);
	const setColour = (key, hex, live) => (typeof key === "number" ? editStop(key, { colour: hex }, live) : set(key, hex, live));
	const setAt = (key, at, live) => (key === "via" ? set("viaAt", at, live) : editStop(key, { at }, live));
	const label = (key) => (typeof key === "number" ? `stop ${key + 1}` : key);

	// The stop picked for the colour picker; one that has gone falls back to from.
	const [picked, setPicked] = createSignal("from");
	const pickedField = () => (exists(picked()) ? picked() : "from");

	// ---- the gradient and its dial
	const SVG = "http://www.w3.org/2000/svg";
	const svg = (name, attrs = {}) => {
		const element = globalThis.document.createElementNS(SVG, name);
		for (const [key, v] of Object.entries(attrs)) element.setAttribute(key, v);
		return element;
	};
	const dial = svg("svg", { class: "gradient-dial", viewBox: "-50 -50 100 100" });
	const ring = svg("circle", { class: "gradient-dial-ring", r: 34 });
	const arm = svg("line", { class: "gradient-dial-arm", x1: 0, y1: 0 });
	const tail = svg("line", { class: "gradient-dial-tail", x1: 0, y1: 0 });
	const hub = svg("circle", { class: "gradient-dial-hub", r: 3 });
	const knob = svg("circle", { class: "gradient-dial-knob", r: 6 });
	dial.append(ring, tail, arm, hub, knob);
	createEffect(() => {
		const radians = (angle() * Math.PI) / 180;
		const [x, y] = [Math.sin(radians) * 34, -Math.cos(radians) * 34];
		for (const [key, v] of Object.entries({ x2: x, y2: y })) arm.setAttribute(key, v);
		for (const [key, v] of Object.entries({ x2: -x, y2: -y })) tail.setAttribute(key, v);
		knob.setAttribute("cx", x);
		knob.setAttribute("cy", y);
		dial.classList.toggle("is-wired", !free("angle"));
		dial.style.display = type() === "radial" ? "none" : "";
	});
	const swatch = h("div.gradient-editor-swatch", {
		style: () => ({ background: shown() ? `${shown()}, var(--checker)` : "var(--checker)" }),
		title: () => shown() ?? "No gradient",
	}, dial)();
	follow(swatch, (event, live) => {
		if (type() === "radial" || !free("angle")) return false;
		const box = swatch.getBoundingClientRect();
		const [dx, dy] = [event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2)];
		let degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
		degrees = ((degrees % 360) + 360) % 360;
		degrees = event.shiftKey ? (Math.round(degrees / 15) * 15) % 360 : Math.round(degrees);
		set("angle", degrees, live);
	});

	// ---- type and angle
	const typeButton = (name) =>
		h("button.gradient-editor-type", {
			type: "button",
			classList: () => ({ active: type() === name }),
			disabled: () => !free("type"),
			onClick: () => set("type", name, false),
		}, name[0].toUpperCase() + name.slice(1));
	const angleInput = h("input.gradient-editor-angle", {
		type: "text",
		inputMode: "numeric",
		title: "Angle in degrees",
		disabled: () => !free("angle") || type() === "radial",
		onKeyDown: (event) => {
			event.stopPropagation(); // typing is not a Board shortcut
			if (event.key === "Enter") event.currentTarget.blur();
		},
		onChange: (event) => {
			const next = parseFloat(event.currentTarget.value);
			if (Number.isFinite(next)) set("angle", ((next % 360) + 360) % 360, false);
			else event.currentTarget.value = `${angle()}`;
		},
	})();
	createEffect(() => {
		const shownAngle = `${angle()}`;
		if (globalThis.document.activeElement !== angleInput) angleInput.value = shownAngle;
	});

	// ---- the stop bar
	// Every stop in order along the bar, as CSS stops.
	const cssStops = () => {
		const middle = middleStops({ via: value("via"), viaAt: value("viaAt"), stops: extra() }).map((stop) => `${stop.colour} ${stop.at}%`);
		return [present(value("from")) ? `${value("from")} 0%` : null, ...middle, present(value("to")) ? `${value("to")} 100%` : null].filter(present);
	};
	const bar = h("div.gradient-stops-bar", {
		title: "Double-click to add a stop",
		style: () => {
			const stops = cssStops();
			return { background: stops.length > 1 ? `linear-gradient(to right, ${stops.join(", ")}), var(--checker)` : stops.length ? checkered(stops[0].replace(/ [\d.]+%$/, "")) : "var(--checker)" };
		},
	})();
	const fraction = (event) => {
		const box = bar.getBoundingClientRect();
		return clamp((event.clientX - box.left) / box.width, 0, 1);
	};
	bar.addEventListener("dblclick", (event) => {
		event.stopPropagation();
		const at = Math.round(fraction(event) * 100);
		// A new stop starts as the colour already there, so the gradient looks unchanged.
		const colour = colourAt(at / 100);
		if (!hasVia() && free("via")) {
			const fields = { via: colour };
			if (free("viaAt")) fields.viaAt = at;
			editFields(fields, false);
			setPicked("via");
		} else if (free("stops")) {
			set("stops", [...extra(), { colour, at }], false);
			setPicked(extra().length); // read before the edit lands: the new stop's index
		}
	});
	// The colour of the bar's gradient at `t`, as #rrggbb.
	const colourAt = (t) => {
		const ctx = globalThis.document.createElement("canvas").getContext("2d");
		ctx.fillStyle = "#000";
		const stops = cssStops();
		if (stops.length > 1) {
			const grad = ctx.createLinearGradient(0, 0, 100, 0);
			for (const stop of stops) {
				const [, colour, at] = stop.match(/^(.*) ([\d.]+)%$/);
				try {
					grad.addColorStop(Number(at) / 100, colour);
				} catch {}
			}
			ctx.fillStyle = grad;
		} else if (stops.length) ctx.fillStyle = stops[0].replace(/ [\d.]+%$/, "");
		ctx.fillRect(0, 0, 100, 1);
		const [r, g, b] = ctx.getImageData(Math.min(99, Math.round(t * 100)), 0, 1, 1).data;
		return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
	};

	// A place on the bar, which sits inside the stops' 8px side padding (style.css).
	const along = (percent) => `calc(8px + (100% - 16px) * ${percent / 100})`;
	const marker = (key) => {
		const element = h("button.gradient-stop", {
			type: "button",
			title: label(key),
			classList: () => ({ active: pickedField() === key, empty: !present(colourOf(key)), "is-wired": !freeColour(key) }),
			style: () => ({ left: along(atOf(key)), background: present(colourOf(key)) ? checkered(colourOf(key)) : "var(--checker)" }),
		})();
		follow(element, (event, live) => {
			setPicked(key);
			if (!isMiddle(key) || !freeAt(key)) return live ? false : undefined;
			if (live && event.type === "pointerdown") return true;
			setAt(key, Math.round(fraction(event) * 100), live);
		});
		return element;
	};
	// × under the picked middle stop drops it.
	const removePicked = () => {
		const key = untrack(pickedField);
		if (key === "via") set("via", null, false);
		else if (typeof key === "number") set("stops", extra().filter((_, i) => i !== key), false);
		setPicked("from");
	};
	const removeButton = h("button.gradient-stop-remove", {
		type: "button",
		title: "Remove this stop",
		style: () => ({ left: along(atOf(pickedField())) }),
		disabled: () => !freeColour(pickedField()),
		onPointerDown: (event) => event.stopPropagation(),
		onClick: removePicked,
	}, "×")();
	const stops = h("div.gradient-stops", [
		bar,
		marker("from"),
		marker("to"),
		() => (hasVia() ? marker("via") : null),
		h(Index, { each: extra }, (_, index) => marker(index)),
		() => (isMiddle(pickedField()) ? removeButton : null),
	]);

	// ---- the colour picker for the picked stop
	const picker = colourPicker({
		value: () => colourOf(pickedField()) ?? null,
		edit: (hex, live) => setColour(untrack(pickedField), hex, live),
	});
	createEffect(() => {
		colourOf(pickedField());
		picker.sync();
	});
	const pickerBox = h("div.gradient-editor-picker", { classList: () => ({ "is-wired": !freeColour(pickedField()) }) }, [
		h("div.gradient-editor-label", () => `${label(pickedField())}${freeColour(pickedField()) ? "" : " (wired)"}`),
		picker.element,
	]);

	return h("div.gradient-editor", [
		swatch,
		h("div.gradient-editor-row", [typeButton("linear"), typeButton("radial"), h("label.gradient-editor-angle-box", [angleInput, h("span", "°")])]),
		stops,
		pickerBox,
	]);
}
