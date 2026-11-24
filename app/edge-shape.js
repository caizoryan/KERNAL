// How the Board draws edges: "curve" (the S-curves it always had), "orthogonal" (right-angled runs
// with rounded corners, as canvas-pi draws them), "lanes" (orthogonal, each edge's turns moved by a
// hash of its id so parallel edges run apart) or "angled" (lanes on 45° diagonals). See core/ties.js.
// A view preference, not part of the Document: remembered per browser, like the theme. Shown as
// buttons beside the theme swatches.

import h from "solid-js/h";
import { For, createSignal } from "solid-js";

export const SHAPES = ["curve", "orthogonal", "lanes", "angled"];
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
	} catch {}
}

// Each icon is the shape it names, out of a port on the left and into one on the right.
const ICONS = {
	curve: "M 3 5 C 10 5, 10 15, 17 15",
	orthogonal: "M 3 5 L 7 5 Q 10 5 10 8 L 10 12 Q 10 15 13 15 L 17 15",
	lanes: "M 3 4 L 6 4 Q 8 4 8 6 L 8 12 Q 8 14 10 14 L 17 14 M 3 7 L 10 7 Q 12 7 12 9 L 12 15 Q 12 17 14 17 L 17 17",
	angled: "M 3 5 L 6 5 L 14 15 L 17 15",
};
const TITLES = { curve: "Curved edges", orthogonal: "Orthogonal edges", lanes: "Orthogonal edges, each in its own lane", angled: "Angled edges, each in its own lane" };

export const EdgeShapeSwitch = () =>
	h(
		"div.edge-shape-switch",
		{ role: "radiogroup", "aria-label": "Edge shape" },
		h(For, { each: SHAPES }, (name) =>
			h(
				"button.edge-shape",
				{ type: "button", role: "radio", title: TITLES[name], "aria-checked": () => String(shape() === name), onClick: () => chooseEdgeShape(name) },
				h("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" }, h("path", { d: ICONS[name] }))
			)
		)
	);
