// The pad edits one point value, each axis within its own range; old documents may still supply x and y.
import { loadDisplay } from "../../core/display.js";
export const id = "slider2D";
export const icon = "./slider2D.svg";
export const display = await loadDisplay(() => import("./slider2D-display.js"), "Slider2DDisplay");
export const schema = {
	x: { kind: "number", default: 10, hidden: true },
	y: { kind: "number", default: 10, hidden: true },
	point: { kind: "point", default: undefined, min: 0, max: 1000 },
	// Each axis's range on the pad; unset, it falls back to the node's older min and max, then 0 and 1000.
	xMin: { kind: "number", default: null },
	xMax: { kind: "number", default: null },
	yMin: { kind: "number", default: null },
	yMax: { kind: "number", default: null },
};
export const inputs = { x: { kind: "number" }, y: { kind: "number" }, point: { kind: "point" } };
export const outputs = { x: { kind: "number" }, y: { kind: "number" } };
export const packetInputs = true;
export const transform = (props, _data, { packets = [] } = {}) => {
	const point = { ...(props.point ?? { x: props.x, y: props.y }) };
	for (const packet of packets) {
		for (const axis of ["x", "y"]) if (packet[axis] !== undefined) point[axis] = packet[axis];
	}
	return point;
};
