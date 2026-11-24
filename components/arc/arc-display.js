// arc's Display: the arc inside its whole circle (drawn faint), in its own stroke and fill, at a
// fixed size whatever its real radius.
import { createEffect } from "solid-js";
import { paint, received } from "../preview/helpers.js";
import { arcPath } from "./arc-geometry.js";

const SIZE = 64;
const R = 26;
const NS = "http://www.w3.org/2000/svg";

export function ArcDisplay({ data, result }) {
	const svg = document.createElementNS(NS, "svg");
	svg.setAttribute("class", "preview");
	svg.setAttribute("viewBox", `${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`);
	svg.setAttribute("width", SIZE);
	svg.setAttribute("height", SIZE);
	const guide = document.createElementNS(NS, "circle");
	Object.entries({ r: R, fill: "none", stroke: "currentColor", "stroke-opacity": 0.2, "stroke-dasharray": "2 2" }).forEach(([k, v]) => guide.setAttribute(k, v));
	const path = document.createElementNS(NS, "path");
	path.setAttribute("stroke-width", 2);
	svg.append(guide, path);
	createEffect(() => {
		const start = received(result, data, "start");
		const end = received(result, data, "end");
		path.setAttribute("d", arcPath(R, start, end, data().close) || "M0 0");
		path.setAttribute("stroke", paint(received(result, data, "stroke")));
		path.setAttribute("fill", paint(received(result, data, "fill")));
		path.setAttribute("stroke-linecap", data().lineCap ?? "butt");
		path.setAttribute("stroke-linejoin", data().lineJoin ?? "miter");
	});
	return svg;
}
