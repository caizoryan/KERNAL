// slider2D's Display: an {x, y} point dragged on a square pad, each axis between the node's
// min and max (0 and 1000 by default), y growing downward like the canvas. Shows live while
// dragging; one drag is one edit.

import h from "solid-js/h";
import { pad } from "../../app/controls.js";

export function Slider2DDisplay({ data, edit }) {
	const field = { lo: () => data().min ?? 0, hi: () => data().max ?? 1000 };
	const value = () => data().point ?? { x: data().x ?? 10, y: data().y ?? 10 };
	return h("div.controls", [h("label", "point"), pad(field, value, (point, live) => edit("point", point, live))]);
}
