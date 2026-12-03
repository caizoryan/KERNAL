// draw-line's Display: a pad `width` × `height` points, fitted into the node, to draw on. The
// stroke under the pointer is shown as drawn, faint, and the node's `d` (what the stroke becomes)
// over it. Each stroke edits `strokes` live as it goes and once on release; "Clear" empties it.

import h from "solid-js/h";
import { createEffect, untrack } from "solid-js";

const SVG = "http://www.w3.org/2000/svg";
const svgElement = (name, attributes = {}) => {
	const element = document.createElementNS(SVG, name);
	for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
	return element;
};

// Pointer samples closer than this (points) to the last one kept are skipped.
const MIN_STEP = 1;

export function DrawLineDisplay({ data, result, edit, preview, commit, cancel, drag }) {
	const size = () => ({ width: data().width ?? 400, height: data().height ?? 300 });
	const strokes = () => data().strokes ?? [];

	const svg = svgElement("svg", { class: "draw-line-pad", preserveAspectRatio: "xMidYMid meet" });
	svg.style.cssText = "width:100%;height:140px;touch-action:none;display:block";
	const paper = svgElement("rect", { x: 0, y: 0, class: "draw-line-paper" });
	const drawn = svgElement("path", { class: "draw-line-drawn" });
	const made = svgElement("path", { class: "draw-line-made" });
	paper.setAttribute("fill", "white");
	drawn.setAttribute("fill", "none"); drawn.setAttribute("stroke", "#bbb"); drawn.setAttribute("stroke-width", "2");
	made.setAttribute("fill", "none"); made.setAttribute("stroke", "#222"); made.setAttribute("stroke-width", "2");
	svg.append(paper, drawn, made);

	createEffect(() => {
		const { width, height } = size();
		svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
		paper.setAttribute("width", width);
		paper.setAttribute("height", height);
	});
	// The raw strokes, faint, and the `d` they make.
	const rawPath = (list) => list.filter((s) => s.length > 1).map((s) => `M${s.map(({ x, y }) => `${x} ${y}`).join(" L")}`).join(" ");
	createEffect(() => drawn.setAttribute("d", rawPath(strokes())));
	createEffect(() => made.setAttribute("d", result()?.outputs?.d ?? ""));

	// A point under the pointer in the pad's points, kept on the pad.
	const pointAt = (event) => {
		const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
		const { width, height } = untrack(size);
		const round = (value, max) => Math.round(Math.min(max, Math.max(0, value)) * 10) / 10;
		return { x: round(at.x, width), y: round(at.y, height) };
	};

	svg.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		event.preventDefault();
		const before = untrack(strokes);
		const keep = untrack(() => data().keep);
		const points = [pointAt(event)];
		const next = () => keep === "all" ? [...before, points.slice()] : [points.slice()];
		drag(event, {
			threshold: 0,
			onMove({ event }) {
				const point = pointAt(event);
				const last = points.at(-1);
				if (Math.hypot(point.x - last.x, point.y - last.y) < MIN_STEP) return;
				points.push(point);
				preview({ strokes: next() });
			},
			onEnd(_, { canceled }) {
				if (canceled || points.length < 2) cancel();
				else commit({ strokes: next() });
			},
		});
	});
	for (const type of ["wheel", "dblclick"]) svg.addEventListener(type, (event) => event.stopPropagation());

	const clear = () => edit({ strokes: [] });
	const count = () => {
		const d = result()?.outputs?.d ?? "";
		const pieces = (d.match(/[LC]/g) ?? []).length;
		return strokes().length ? `${strokes().length} stroke${strokes().length === 1 ? "" : "s"} · ${pieces} piece${pieces === 1 ? "" : "s"}` : "draw on the pad";
	};

	return h("div.draw-line", [h("div.draw-line-stage", svg), h("div.draw-line-bar", [h("span", count), h("button", { onClick: clear }, "Clear")])]);
}
