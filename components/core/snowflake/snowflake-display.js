// snowflake's Display: the tutorial's last steps side by side. Left, the folded wedge with the cut
// drawn over it (red, dashed) and the paper that is left shaded; right, the unfolded snowflake.
// Both are in the wedge's own coordinates, scaled to fit their boxes, so neither moves with x/y.
import h from "solid-js/h";
import { createEffect } from "solid-js";
import { toD } from "./snowflake-geometry.js";

const SIZE = 100;
const PAD = 6;
const NS = "http://www.w3.org/2000/svg";

const box = (width) => {
	const svg = document.createElementNS(NS, "svg");
	svg.setAttribute("viewBox", `0 0 ${width} ${SIZE}`);
	svg.setAttribute("width", width);
	svg.setAttribute("height", SIZE);
	svg.style.cssText = "display:block;background:var(--paper, white)";
	const group = document.createElementNS(NS, "g");
	svg.append(group);
	return { svg, group };
};

const path = (attributes) => {
	const element = document.createElementNS(NS, "path");
	for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
	element.setAttribute("vector-effect", "non-scaling-stroke");
	return element;
};

// Scales `group` so the points fit the box `width` × SIZE, centred.
function fit(group, points, width) {
	if (!points.length) return group.removeAttribute("transform");
	const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
	const left = Math.min(...xs), top = Math.min(...ys);
	const w = Math.max(...xs) - left || 1, h = Math.max(...ys) - top || 1;
	const scale = Math.min((width - 2 * PAD) / w, (SIZE - 2 * PAD) / h);
	group.setAttribute("transform", `translate(${(width - w * scale) / 2 - left * scale} ${(SIZE - h * scale) / 2 - top * scale}) scale(${scale})`);
}

export function SnowflakeDisplay({ result }) {
	const wedge = box(60);
	const flake = box(SIZE);
	const paper = path({ fill: "none", stroke: "#999", "stroke-width": 1, "stroke-dasharray": "2 2" });
	const piece = path({ fill: "#d9d4c8", stroke: "#161616", "stroke-width": 1 });
	const cut = path({ fill: "#e0533d22", stroke: "#e0533d", "stroke-width": 1, "stroke-dasharray": "3 2" });
	const unfolded = path({ fill: "#161616", stroke: "none" });
	wedge.group.append(paper, piece, cut);
	flake.group.append(unfolded);

	createEffect(() => {
		const folded = result()?.folded ?? result()?.outputs?.folded;
		if (!folded) return;
		paper.setAttribute("d", toD([[folded.paper]]));
		piece.setAttribute("d", toD(folded.piece));
		cut.setAttribute("d", toD(folded.cut.map((ring) => [ring])));
		unfolded.setAttribute("d", toD(folded.flake));
		fit(wedge.group, folded.paper, 60);
		const reach = Math.max(1, ...folded.paper.map(([x, y]) => Math.hypot(x, y)));
		fit(flake.group, [[-reach, -reach], [reach, reach]], SIZE);
	});

	return h("div", { style: "display:flex;gap:6px;align-items:center;padding:6px" }, wedge.svg, h("span", { style: "font-size:14px;opacity:.6" }, "→"), flake.svg);
}
