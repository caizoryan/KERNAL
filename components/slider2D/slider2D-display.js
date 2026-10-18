// slider2D's Display: an {x, y} point dragged on a square pad. Each axis runs from its Min to its
// Max (xMin/xMax, yMin/yMax), falling back to the node's older shared min and max, then to 0
// and 1000. y's Min is the pad's top, so y grows downward like the canvas unless the range is
// reversed (min above max). Shows live while dragging; one drag is one edit.

import h from "solid-js/h";
import { pad } from "../../app/controls.js";

export function Slider2DDisplay({ data, edit }) {
	const range = (min, max) => ({ lo: () => data()[min] ?? data().min ?? 0, hi: () => data()[max] ?? data().max ?? 1000 });
	const field = { x: range("xMin", "xMax"), y: range("yMin", "yMax") };
	const value = () => data().point ?? { x: data().x ?? 10, y: data().y ?? 10 };
	return h("div.controls", [h("label", "point"), pad(field, value, (point, live) => edit("point", point, live))]);
}
