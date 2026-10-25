// tiny-stroke's Display: the square to draw in, and beside it a list of its strokes in paint order
// with a triangle between two rows, the insertion point (`at`) where the next stroke goes. Drawing
// shows live and is one edit on release; hovering a row blinks its stroke; the triangle is dragged
// (or moved with the arrow keys) and settles on the nearest gap between rows. Above, the colour
// and weight of the next stroke; below, remove the stroke before the triangle, or clear all.
// Pointer and ⌫ events stop here, so they never pan the Board or delete the node. While `strokes`
// is wired the Display shows the strokes that arrive and edits nothing.

import h from "solid-js/h";
import { createEffect, createSignal } from "solid-js";
import { colourControl } from "/app/colour-picker.js";
import { range } from "/app/controls.js";

const NS = "http://www.w3.org/2000/svg";
const ROW = 22; // a list row's height, mirrored in style.css
const PAD = 6; // space above the first row, so the triangle at 0 stays in view
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

// An SVG `points` attribute; a single tap repeats its point, so round caps draw a dot.
const pointsAttribute = ({ points = [] }) => (points.length === 1 ? [points[0], points[0]] : points).map((p) => p.join(",")).join(" ");

export function TinyStrokeDisplay({ data, result, edit, editFields }) {
	const [hovered, setHovered] = createSignal(null); // a stroke, by place in the list
	const [preview, setPreview] = createSignal(null); // the triangle's top while it is dragged

	const locked = () => !!result()?.wired?.includes("strokes");
	const strokes = () => (locked() ? result()?.inputs?.strokes : data().strokes) ?? [];
	const size = () => (data().size > 0 ? data().size : 480);
	const at = () => clamp(Math.round(data().at ?? 0), 0, strokes().length);

	// ---- the square

	const svg = document.createElementNS(NS, "svg");
	svg.setAttribute("class", "tiny-stroke-svg");
	createEffect(() => svg.setAttribute("viewBox", `0 0 ${size()} ${size()}`));

	createEffect(() => {
		const list = strokes();
		while (svg.children.length > list.length) svg.lastChild.remove();
		list.forEach((stroke, i) => {
			const line = svg.children[i] ?? svg.appendChild(document.createElementNS(NS, "polyline"));
			line.setAttribute("points", pointsAttribute(stroke));
			line.setAttribute("fill", "none");
			line.setAttribute("stroke", stroke.stroke ?? "none");
			line.setAttribute("stroke-width", stroke.strokeWeight ?? 1);
			line.setAttribute("stroke-linecap", "round");
			line.setAttribute("stroke-linejoin", "round");
		});
	});
	createEffect(() => {
		const blinking = hovered();
		strokes(); // redrawn lines keep blinking
		[...svg.children].forEach((line, i) => line.classList.toggle("blinking", i === blinking));
	});

	const pointFrom = (event) => {
		const box = svg.getBoundingClientRect();
		const x = ((event.clientX - box.left) / box.width) * size();
		const y = ((event.clientY - box.top) / box.height) * size();
		return [Math.round(clamp(x, 0, size())), Math.round(clamp(y, 0, size()))];
	};

	const draw = (event) => {
		if (event.button !== 0 || locked()) return;
		event.preventDefault();
		const before = strokes();
		const index = at();
		const stroke = { points: [pointFrom(event)], stroke: data().stroke, strokeWeight: data().strokeWeight };
		const fields = () => ({ strokes: [...before.slice(0, index), { ...stroke, points: [...stroke.points] }, ...before.slice(index)], at: index + 1 });
		const add = (sample) => {
			const point = pointFrom(sample);
			const last = stroke.points.at(-1);
			if (point[0] !== last[0] || point[1] !== last[1]) stroke.points.push(point);
		};
		const move = (e) => {
			for (const sample of e.getCoalescedEvents?.() ?? [e]) add(sample);
			editFields(fields(), true);
		};
		const up = (e) => {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", up);
			removeEventListener("pointercancel", up);
			if (e.type === "pointerup") add(e);
			editFields(fields());
		};
		addEventListener("pointermove", move);
		addEventListener("pointerup", up);
		addEventListener("pointercancel", up);
		editFields(fields(), true);
	};

	// ---- the list and its triangle

	const scroller = h("div.tiny-stroke-list", [
		h("div.tiny-stroke-rows", { style: () => ({ height: `${PAD * 2 + strokes().length * ROW}px` }) }, [
			() =>
				strokes().map((stroke, i) =>
					h(
						"button.tiny-stroke-row",
						{
							type: "button",
							style: { top: `${PAD + i * ROW}px`, "--stroke-colour": stroke.stroke ?? "transparent" },
							onPointerEnter: () => setHovered(i),
							onPointerLeave: () => hovered() === i && setHovered(null),
							onFocus: () => setHovered(i),
							onBlur: () => hovered() === i && setHovered(null),
						},
						String(i + 1).padStart(2, "0"),
					),
				),
			h("button.tiny-stroke-anchor", {
				type: "button",
				title: "Where the next stroke goes. Drag between strokes, or use the arrow keys.",
				classList: () => ({ dragging: preview() !== null }),
				style: () => ({ top: `${preview() ?? PAD + at() * ROW}px` }),
				onPointerDown: (event) => moveAnchor(event),
				onKeyDown: (event) => {
					const keys = { ArrowUp: at() - 1, ArrowDown: at() + 1, Home: 0, End: strokes().length };
					if (!(event.key in keys) || locked()) return;
					event.preventDefault();
					event.stopPropagation();
					edit("at", clamp(keys[event.key], 0, strokes().length));
				},
			}),
		]),
	])();

	const moveAnchor = (event) => {
		if (event.button !== 0 || locked()) return;
		event.preventDefault();
		event.currentTarget.focus({ preventScroll: true });
		const top = (e) => {
			const box = scroller.getBoundingClientRect();
			const y = ((e.clientY - box.top) / box.height) * scroller.clientHeight + scroller.scrollTop;
			return clamp(y, PAD, PAD + strokes().length * ROW);
		};
		setPreview(top(event));
		const move = (e) => setPreview(top(e));
		const up = (e) => {
			removeEventListener("pointermove", move);
			removeEventListener("pointerup", up);
			removeEventListener("pointercancel", up);
			setPreview(null);
			if (e.type === "pointerup") edit("at", Math.round((top(e) - PAD) / ROW));
		};
		addEventListener("pointermove", move);
		addEventListener("pointerup", up);
		addEventListener("pointercancel", up);
	};

	// Keep the triangle in view as strokes are drawn before it.
	createEffect(() => {
		const y = PAD + at() * ROW;
		if (preview() !== null) return;
		if (y - ROW < scroller.scrollTop) scroller.scrollTop = Math.max(0, y - ROW);
		else if (y + ROW > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + ROW - scroller.clientHeight;
	});

	// ---- actions

	const removeBefore = () => {
		if (locked() || at() === 0) return;
		const index = at() - 1;
		setHovered(null);
		editFields({ strokes: strokes().filter((_, i) => i !== index), at: index });
	};
	const clear = () => {
		if (locked() || !strokes().length) return;
		setHovered(null);
		editFields({ strokes: [], at: 0 });
	};

	const count = () => `${strokes().length} stroke${strokes().length === 1 ? "" : "s"}`;

	return h(
		"div.tiny-stroke",
		{
			tabIndex: -1,
			classList: () => ({ locked: locked() }),
			onPointerDown: (event) => event.stopPropagation(),
			onKeyDown: (event) => {
				if (event.key !== "Backspace" && event.key !== "Delete") return;
				event.stopPropagation();
				if (event.target.matches("input, textarea")) return;
				event.preventDefault();
				removeBefore();
			},
		},
		h("div.tiny-stroke-bar", [
			colourControl({}, () => data().stroke, (value, live) => edit("stroke", value, live)),
			range({ min: 1, max: 200, step: 1 }, () => data().strokeWeight, (value, live) => edit("strokeWeight", value, live)),
			h("span.tiny-stroke-weight", () => data().strokeWeight),
			h("span.tiny-stroke-count", count),
		]),
		h("div.tiny-stroke-workspace", [scroller, h("div.tiny-stroke-surface", { onPointerDown: draw }, svg)]),
		h("div.tiny-stroke-bar", [
			h("button", { type: "button", disabled: () => locked() || at() === 0, title: "Remove the stroke before the triangle (⌫)", onClick: removeBefore }, "remove"),
			h("button", { type: "button", disabled: () => locked() || !strokes().length, onClick: clear }, "clear"),
		]),
	);
}
