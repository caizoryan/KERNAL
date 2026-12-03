// The pad edits one point value, each axis within its own range; old documents may still supply x and y.

export const id = "slider2D";
export const icon = "./slider2D.svg";
export const displayHeight = 120;
export function display(base) {
 const pad = document.createElement("div");
 pad.style.cssText = "position:relative;margin:8px;height:100px;background:#eee;touch-action:none;cursor:crosshair";
 const dot = document.createElement("div");
 dot.style.cssText = "position:absolute;width:10px;height:10px;border-radius:50%;background:#333;transform:translate(-50%,-50%)";
 pad.append(dot);
 const range = (axis) => { const d = base.data(); return [d[`${axis}Min`] ?? d.min ?? 0, d[`${axis}Max`] ?? d.max ?? 1000]; };
 base.track(() => { const point = base.inputs().point ?? { x: base.inputs().x ?? 10, y: base.inputs().y ?? 10 }; for (const axis of ["x", "y"]) { const [lo, hi] = range(axis); dot.style[axis === "x" ? "left" : "top"] = `${Math.max(0, Math.min(1, (point[axis] - lo) / (hi - lo || 1))) * 100}%`; } });
 const move = (event) => { const rect = pad.getBoundingClientRect(); const point = {}; for (const axis of ["x", "y"]) { const [lo, hi] = range(axis); const fraction = axis === "x" ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height; point[axis] = lo + Math.max(0, Math.min(1, fraction)) * (hi - lo); } return point; };
	pad.addEventListener("pointerdown", (event) => {
		if (event.button !== 0 || base.wired().includes("point")) return;
		base.drag(event, {
			threshold: 0,
			onMove: ({ event }) => base.preview({ point: move(event) }),
			onEnd({ event }, { canceled }) {
				if (canceled) base.cancel();
				else base.commit({ point: move(event) });
			},
		});
	});
 return pad;
}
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
export const transform = (inputs, data) => {
	const point = inputs.point ?? data.point ?? { x: inputs.x ?? data.x, y: inputs.y ?? data.y };
	return { x: inputs.x ?? point.x, y: inputs.y ?? point.y };
};

export function editOutput(axis, value, { inputs, data, wired, stored }) {
	if ((axis !== "x" && axis !== "y") || !Number.isFinite(value)) return null;
	if (wired.includes(axis)) return { input: axis, value };
	const point = inputs.point ?? data.point ?? { x: inputs.x ?? data.x, y: inputs.y ?? data.y };
	if (value !== point[axis]) {
		const lo = data[`${axis}Min`] ?? data.min ?? 0, hi = data[`${axis}Max`] ?? data.max ?? 1000;
		value = Math.min(Math.max(lo, hi), Math.max(Math.min(lo, hi), value));
	}
	const base = stored.point ?? { x: stored.x ?? schema.x.default, y: stored.y ?? schema.y.default };
	return { input: "point", part: axis, base, value };
}
