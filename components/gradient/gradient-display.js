// gradient's Display: an editor for the gradient on the node. From the top:
//
//   the gradient over the checkerboard; for a linear one, a dial from its centre: drag the knob round
//   to set `angle` (⇧ snaps to 15°)
//   Linear / Radial, and the angle typed in
//   a bar with the stops on it: from at the left, to at the right, via where `viaAt` puts it. Click a
//   stop to pick it, drag via along the bar, double-click the bar to add via there, × drops it
//   the colour picker (app/colour-picker.js) for the picked stop
//
// It shows what the node evaluated with, wired inputs and all; a wired field takes no edit (its stop
// can be picked to see it, but the picker is dimmed). Drags show live and are one edit when they end.

import h from "solid-js/h";
import { createEffect, createSignal, untrack } from "solid-js";
import { colourPicker, checkered } from "/app/colour-picker.js";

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
	const viaAt = () => clamp(present(value("viaAt")) && Number.isFinite(Number(value("viaAt"))) ? Number(value("viaAt")) : 50, 0, 100);
	const hasVia = () => present(value("via"));
	const shown = () => result()?.outputs?.gradient;

	// The stop picked for the colour picker: "from", "via" or "to".
	const [picked, setPicked] = createSignal("from");
	const pickedField = () => (picked() === "via" && !hasVia() ? "from" : picked());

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
	const bar = h("div.gradient-stops-bar", {
		title: "Double-click to add a middle stop",
		style: () => {
			const stops = [value("from"), hasVia() ? `${value("via")} ${viaAt()}%` : null, value("to")].filter(present);
			return { background: stops.length > 1 ? `linear-gradient(to right, ${stops.join(", ")}), var(--checker)` : stops.length ? checkered(stops[0]) : "var(--checker)" };
		},
	})();
	const fraction = (event) => {
		const box = bar.getBoundingClientRect();
		return clamp((event.clientX - box.left) / box.width, 0, 1);
	};
	bar.addEventListener("dblclick", (event) => {
		event.stopPropagation();
		if (hasVia() || !free("via")) return;
		const at = Math.round(fraction(event) * 100);
		// A new middle stop starts as the colour already there, so the gradient looks unchanged.
		const fields = { via: midColour(at / 100) };
		if (free("viaAt")) fields.viaAt = at;
		editFields(fields, false);
		setPicked("via");
	});
	// The colour of the from–to gradient at `t`, as #rrggbb (via is unset when this runs).
	const midColour = (t) => {
		const ctx = globalThis.document.createElement("canvas").getContext("2d");
		const grad = ctx.createLinearGradient(0, 0, 100, 0);
		grad.addColorStop(0, value("from") ?? "#000");
		grad.addColorStop(1, value("to") ?? "#fff");
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, 100, 1);
		const [r, g, b] = ctx.getImageData(Math.min(99, Math.round(t * 100)), 0, 1, 1).data;
		return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
	};

	// A place on the bar, which sits inside the stops' 8px side padding (style.css).
	const along = (percent) => `calc(8px + (100% - 16px) * ${percent / 100})`;
	const marker = (field, left) => {
		const element = h("button.gradient-stop", {
			type: "button",
			title: field,
			classList: () => ({ active: pickedField() === field, empty: !present(value(field)), "is-wired": !free(field) }),
			style: () => ({ left: along(left()), background: present(value(field)) ? checkered(value(field)) : "var(--checker)" }),
		})();
		follow(element, (event, live) => {
			setPicked(field);
			if (field !== "via" || !free("viaAt")) return live ? false : undefined;
			if (live && event.type === "pointerdown") return true;
			set("viaAt", Math.round(fraction(event) * 100), live);
		});
		return element;
	};
	const fromMarker = marker("from", () => 0);
	const toMarker = marker("to", () => 100);
	const viaMarker = marker("via", viaAt);
	const removeVia = h("button.gradient-stop-remove", {
		type: "button",
		title: "Remove the middle stop",
		style: () => ({ left: along(viaAt()) }),
		disabled: () => !free("via"),
		onPointerDown: (event) => event.stopPropagation(),
		onClick: () => {
			set("via", null, false);
			setPicked("from");
		},
	}, "×");
	const stops = h("div.gradient-stops", [bar, fromMarker, toMarker, () => (hasVia() ? [viaMarker, removeVia] : null)]);

	// ---- the colour picker for the picked stop
	const picker = colourPicker({
		value: () => value(pickedField()) ?? null,
		edit: (hex, live) => set(untrack(pickedField), hex, live),
	});
	createEffect(() => {
		value(pickedField());
		picker.sync();
	});
	const pickerBox = h("div.gradient-editor-picker", { classList: () => ({ "is-wired": !free(pickedField()) }) }, [
		h("div.gradient-editor-label", () => `${pickedField()}${free(pickedField()) ? "" : " (wired)"}`),
		picker.element,
	]);

	return h("div.gradient-editor", [
		swatch,
		h("div.gradient-editor-row", [typeButton("linear"), typeButton("radial"), h("label.gradient-editor-angle-box", [angleInput, h("span", "°")])]),
		stops,
		pickerBox,
	]);
}
