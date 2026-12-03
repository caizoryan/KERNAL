// gradient's Display, v1's editor for the gradient on its node. From the top:
//
//   the gradient over the checkerboard; for a linear one, a dial from its centre: drag round to set `angle`
//   (⇧ snaps to 15°)
//   Linear / Radial, and the angle typed in
//   a bar with the stops on it: from at the left, to at the right, via where `viaAt` puts it and each of `stops` at
//   its `at`. Click a stop to pick it, drag a middle one along the bar, double-click the bar to add a stop there (via
//   first, then onto `stops`), × drops the picked middle stop
//   the colour picker (@lp/sdk/colour-picker.js) for the picked stop
//
// It shows what the node evaluated with, wired inputs and all; a wired field takes no edit (its stop can be picked to
// see it, but the picker is dimmed). Drags show live and are one edit when they end.

import { checkered, colourPicker, fieldKeys } from "@lp/sdk/colour-picker.js";
import { middleStops } from "./gradient-stops.js";

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const present = (value) => value != null && value !== "";
const SVG = "http://www.w3.org/2000/svg";

const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), className ? { className } : {}, props);
const svg = (name, attrs = {}) => {
	const element = document.createElementNS(SVG, name);
	for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
	return element;
};

// Follows a press on `element` until release: `at(event, live)` on press, each move and release. A press `at` answers
// false to is not followed.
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

export function gradientDisplay({ inputs, outputs, wired, track, preview, commit }) {
	const free = (field) => !wired().includes(field);
	const value = (field) => inputs()[field];
	const set = (field, next, live) => free(field) && (live ? preview : commit)({ [field]: next });
	const setMany = (fields, live) => (live ? preview : commit)(fields);

	const type = () => (value("type") === "radial" ? "radial" : "linear");
	const angle = () => (Number.isFinite(Number(value("angle"))) ? Number(value("angle")) : 90);
	const hasVia = () => present(value("via"));
	const extra = () => (Array.isArray(value("stops")) ? value("stops") : []);
	const shown = () => outputs().gradient;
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

	// The stop picked for the colour picker; one that has gone falls back to from. Picking redraws what shows it.
	let picked = "from";
	const pickedField = () => (exists(picked) ? picked : "from");
	const pick = (key) => {
		picked = key;
		redraw();
	};

	// ---- the gradient and its dial
	const dial = svg("svg", { class: "gradient-dial", viewBox: "-50 -50 100 100" });
	const arm = svg("line", { class: "gradient-dial-arm", x1: 0, y1: 0 });
	const tail = svg("line", { class: "gradient-dial-tail", x1: 0, y1: 0 });
	const knob = svg("circle", { class: "gradient-dial-knob", r: 6 });
	dial.append(svg("circle", { class: "gradient-dial-ring", r: 34 }), tail, arm, svg("circle", { class: "gradient-dial-hub", r: 3 }), knob);
	const swatch = make("div", "gradient-editor-swatch");
	swatch.append(dial);
	follow(swatch, (event, live) => {
		if (type() === "radial" || !free("angle")) return false;
		const box = swatch.getBoundingClientRect();
		const [dx, dy] = [event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2)];
		let degrees = (((Math.atan2(dx, -dy) * 180) / Math.PI) % 360 + 360) % 360;
		degrees = event.shiftKey ? (Math.round(degrees / 15) * 15) % 360 : Math.round(degrees);
		set("angle", degrees, live);
	});

	// ---- type and angle
	const typeButton = (name) => {
		const button = make("button", "gradient-editor-type", { type: "button", textContent: name[0].toUpperCase() + name.slice(1) });
		button.addEventListener("click", () => set("type", name, false));
		return button;
	};
	const [linear, radial] = [typeButton("linear"), typeButton("radial")];
	const angleInput = make("input", "gradient-editor-angle", { type: "text", inputMode: "numeric", title: "Angle in degrees", ariaLabel: "Gradient angle" });
	fieldKeys(angleInput);
	angleInput.addEventListener("change", () => {
		const next = parseFloat(angleInput.value);
		if (Number.isFinite(next)) set("angle", ((next % 360) + 360) % 360, false);
		else angleInput.value = `${angle()}`;
	});
	const angleBox = make("label", "gradient-editor-angle-box");
	angleBox.append(angleInput, make("span", "", { textContent: "°" }));
	const row = make("div", "gradient-editor-row");
	row.append(linear, radial, angleBox);

	// ---- the stop bar
	// Every stop in order along the bar, as CSS stops.
	const cssStops = () => {
		const middle = middleStops({ via: value("via"), viaAt: value("viaAt"), stops: extra() }).map((stop) => `${stop.colour} ${stop.at}%`);
		return [present(value("from")) ? `${value("from")} 0%` : null, ...middle, present(value("to")) ? `${value("to")} 100%` : null].filter(present);
	};
	const bar = make("div", "gradient-stops-bar", { title: "Double-click to add a stop" });
	const fraction = (event) => {
		const box = bar.getBoundingClientRect();
		return clamp((event.clientX - box.left) / box.width, 0, 1);
	};
	// The colour of the bar's gradient at `t`, as #rrggbb.
	const colourAt = (t) => {
		const context = document.createElement("canvas").getContext("2d");
		context.fillStyle = "#000";
		const stops = cssStops();
		if (stops.length > 1) {
			const gradient = context.createLinearGradient(0, 0, 100, 0);
			for (const stop of stops) {
				const [, colour, at] = stop.match(/^(.*) ([\d.]+)%$/);
				try {
					gradient.addColorStop(Number(at) / 100, colour);
				} catch {}
			}
			context.fillStyle = gradient;
		} else if (stops.length) context.fillStyle = stops[0].replace(/ [\d.]+%$/, "");
		context.fillRect(0, 0, 100, 1);
		const [r, g, b] = context.getImageData(Math.min(99, Math.round(t * 100)), 0, 1, 1).data;
		return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
	};
	bar.addEventListener("dblclick", (event) => {
		event.stopPropagation();
		const at = Math.round(fraction(event) * 100);
		// A new stop starts as the colour already there, so the gradient looks unchanged.
		const colour = colourAt(at / 100);
		if (!hasVia() && free("via")) {
			setMany(free("viaAt") ? { via: colour, viaAt: at } : { via: colour }, false);
			pick("via");
		} else if (free("stops")) {
			const index = extra().length;
			set("stops", [...extra(), { colour, at }], false);
			pick(index);
		}
	});

	// A place on the bar, which sits inside the stops' 8px side padding.
	const along = (at) => `calc(8px + (100% - 16px) * ${at / 100})`;
	const marker = (key) => {
		const element = make("button", "gradient-stop", { type: "button", title: label(key), ariaLabel: `${label(key)} stop` });
		follow(element, (event, live) => {
			if (live && event.type === "pointerdown") pick(key);
			if (!isMiddle(key) || !freeAt(key)) return live ? false : undefined;
			if (live && event.type === "pointerdown") return true;
			setAt(key, Math.round(fraction(event) * 100), live);
		});
		return element;
	};
	const markers = { from: marker("from"), to: marker("to"), via: marker("via") };
	const indexed = [];
	const removeButton = make("button", "gradient-stop-remove", { type: "button", title: "Remove this stop", ariaLabel: "Remove this stop", textContent: "×" });
	removeButton.addEventListener("pointerdown", (event) => event.stopPropagation());
	removeButton.addEventListener("click", () => {
		const key = pickedField();
		if (key === "via") set("via", null, false);
		else if (typeof key === "number") set("stops", extra().filter((_, i) => i !== key), false);
		pick("from");
	});
	const stops = make("div", "gradient-stops");

	// ---- the colour picker for the picked stop
	const picker = colourPicker({ value: () => colourOf(pickedField()) ?? null, edit: (hex, live) => setColour(pickedField(), hex, live) });
	const pickerLabel = make("div", "gradient-editor-label");
	const pickerBox = make("div", "gradient-editor-picker");
	pickerBox.append(pickerLabel, picker.element);

	function redraw() {
		const background = shown();
		swatch.style.background = background ? `${background}, var(--checker)` : "var(--checker)";
		swatch.title = background ?? "No gradient";
		const radians = (angle() * Math.PI) / 180;
		const [x, y] = [Math.sin(radians) * 34, -Math.cos(radians) * 34];
		arm.setAttribute("x2", x);
		arm.setAttribute("y2", y);
		tail.setAttribute("x2", -x);
		tail.setAttribute("y2", -y);
		knob.setAttribute("cx", x);
		knob.setAttribute("cy", y);
		dial.classList.toggle("is-wired", !free("angle"));
		dial.style.display = type() === "radial" ? "none" : "";

		for (const [button, name] of [[linear, "linear"], [radial, "radial"]]) {
			button.classList.toggle("active", type() === name);
			button.disabled = !free("type");
		}
		angleInput.disabled = !free("angle") || type() === "radial";
		if (document.activeElement !== angleInput) angleInput.value = `${angle()}`;

		const css = cssStops();
		bar.style.background = css.length > 1 ? `linear-gradient(to right, ${css.join(", ")}), var(--checker)` : css.length ? checkered(css[0].replace(/ [\d.]+%$/, "")) : "var(--checker)";
		while (indexed.length < extra().length) indexed.push(marker(indexed.length));
		const keys = ["from", "to", ...(hasVia() ? ["via"] : []), ...extra().map((_, i) => i)];
		const current = pickedField();
		const shownMarkers = keys.map((key) => {
			const element = typeof key === "number" ? indexed[key] : markers[key];
			const colour = colourOf(key);
			element.classList.toggle("active", current === key);
			element.classList.toggle("empty", !present(colour));
			element.classList.toggle("is-wired", !freeColour(key));
			element.style.left = along(atOf(key));
			element.style.background = present(colour) ? checkered(colour) : "var(--checker)";
			return element;
		});
		removeButton.style.left = along(atOf(current));
		removeButton.disabled = !freeColour(current);
		stops.replaceChildren(bar, ...shownMarkers, ...(isMiddle(current) ? [removeButton] : []));

		pickerBox.classList.toggle("is-wired", !freeColour(current));
		pickerLabel.textContent = `${label(current)}${freeColour(current) ? "" : " (wired)"}`;
		picker.sync();
	}
	track(redraw);

	const root = make("div", "gradient-editor");
	root.append(swatch, row, stops, pickerBox);
	return root;
}
