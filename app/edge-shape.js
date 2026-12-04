// The Board's edge shape (curve, orthogonal, lanes, angled): a view preference, not part of the Document, remembered per
// browser like the theme, and chosen with four small buttons beside the theme swatches. Used by app/editor.js and app/board/wires.js.
import h from "solid-js/h";
import { For, createSignal } from "solid-js";
import { SHAPES } from "./board/routes.js";

const KEY = "edge-shape";

const saved = () => {
	try {
		const shape = localStorage.getItem(KEY);
		return SHAPES.includes(shape) ? shape : "curve";
	} catch {
		return "curve";
	}
};

const [shape, setShape] = createSignal(saved());
export const edgeShape = shape;

export function chooseEdgeShape(next) {
	setShape(next);
	try {
		localStorage.setItem(KEY, next);
	} catch {
		// Not remembered: private windows and blocked site data.
	}
}

// Each icon is the shape it names, out of a port on the left and into one on the right.
export const EDGE_ICONS = {
	curve: "M 3 5 C 10 5, 10 15, 17 15",
	orthogonal: "M 3 5 L 7 5 Q 10 5 10 8 L 10 12 Q 10 15 13 15 L 17 15",
	lanes: "M 3 4 L 6 4 Q 8 4 8 6 L 8 12 Q 8 14 10 14 L 17 14 M 3 7 L 10 7 Q 12 7 12 9 L 12 15 Q 12 17 14 17 L 17 17",
	angled: "M 3 5 L 6 5 L 14 15 L 17 15",
};
export const EDGE_TITLES = { curve: "Curved edges", orthogonal: "Orthogonal edges", lanes: "Orthogonal edges, each in its own lane", angled: "Angled edges, each in its own lane" };

export const EdgeShapeSwitch = () =>
	h(
		"div.edge-shape-switch",
		{ role: "radiogroup", "aria-label": "Edge shape" },
		h(For, { each: SHAPES }, (name) => h("button.edge-shape", { type: "button", role: "radio", title: EDGE_TITLES[name], "aria-checked": () => String(shape() === name), onClick: () => chooseEdgeShape(name) }, h("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" }, h("path", { d: EDGE_ICONS[name] })))),
	);
