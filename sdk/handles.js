// Component Handle factories and helpers for mounting grips in a Frame.
import { lockAxis, moveXY, resizedRect } from "./handle-movement.js";

export { lockAxis, moveXY, resizedRect };

const GRIPS = {
	nw: [0, 0, "nwse"], n: [50, 0, "ns"], ne: [100, 0, "nesw"], e: [100, 50, "ew"],
	se: [100, 100, "nwse"], s: [50, 100, "ns"], sw: [0, 100, "nesw"], w: [0, 50, "ew"],
};

export function mountBox(base, { bounds, move, resize, active = () => true, grips = Object.keys(GRIPS) }) {
	const box = document.createElement("div");
	box.className = move ? "handle-box handle-box-movable" : "handle-box";
	if (move) box.addEventListener("pointerdown", (event) => {
		if (!active()) return;
		if (base.moveSelection) base.moveSelection(event);
		else base.drag(event, (origin, dx, dy, e) => move(origin, ...(e.shiftKey ? lockAxis(dx, dy) : [dx, dy]), e));
	});
	if (resize) for (const grip of grips) {
		const [left, top, cursor] = GRIPS[grip];
		const dot = document.createElement("div");
		dot.className = `handle-grip handle-grip-${grip}`;
		Object.assign(dot.style, { left: `${left}%`, top: `${top}%`, cursor: `${cursor}-resize` });
		dot.addEventListener("pointerdown", (event) => {
			if (active()) base.drag(event, resize(grip));
		});
		box.append(dot);
	}
	base.track(() => {
		const { left, top, width, height } = bounds();
		Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
	});
	return box;
}

export function mountDots(base, { dots }) {
	const root = document.createElement("div");
	root.className = "handle-dots";
	const mounted = new Map();
	base.track(() => {
		const present = new Set();
		for (const spec of dots()) {
			const { key, x, y } = spec;
			present.add(key);
			if (!mounted.has(key)) {
				const dot = document.createElement("div");
				dot.className = "handle-dot";
				dot.addEventListener("pointerdown", (event) => base.drag(event, mounted.get(key).spec.fields));
				mounted.set(key, { dot });
				root.append(dot);
			}
			const entry = mounted.get(key);
			entry.spec = spec;
			Object.assign(entry.dot.style, { left: `${x}px`, top: `${y}px` });
		}
		for (const [key, { dot }] of mounted) if (!present.has(key)) {
			dot.remove();
			mounted.delete(key);
		}
	});
	return root;
}

export function boxHandle({ x = 0, y = 0, width, height }, { movable = true, min = 0 } = {}) {
	return {
		hit: (at) => at.x >= x && at.x <= x + width && at.y >= y && at.y <= y + height,
		bounds: { left: x, top: y, right: x + width, bottom: y + height },
		...(movable && { move: moveXY }),
		mount(base) {
			return mountBox(base, {
				bounds: () => {
					const { x = 0, y = 0, width, height } = base.inputs();
					return { left: x, top: y, width, height };
				},
				move: movable ? (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()) : undefined,
				resize: (grip) => (origin, dx, dy) => resizedRect(origin, grip, dx, dy, base.wired(), min),
				grips: movable ? undefined : ["e", "s", "se"],
			});
		},
	};
}

export function circleHandle({ x, y, radius }) {
	const bounds = (cx, cy, r) => ({ left: cx - r, top: cy - r, right: cx + r, bottom: cy + r });
	return {
		bounds: bounds(x, y, Math.abs(radius)),
		hit: (point) => Math.hypot(point.x - x, point.y - y) <= Math.abs(radius),
		move: moveXY,
		mount: (base) => mountBox(base, {
			bounds: () => {
				const current = base.inputs();
				const r = Math.abs(current.radius);
				return { left: current.x - r, top: current.y - r, width: 2 * r, height: 2 * r };
			},
			move: (origin, dx, dy) => moveXY(origin, dx, dy, base.wired()),
			resize: (grip) => (origin, dx, dy) => {
				if (base.wired().includes("radius")) return {};
				const shift = (grip.includes("e") ? dx : grip.includes("w") ? -dx : 0) + (grip.includes("s") ? dy : grip.includes("n") ? -dy : 0);
				return { radius: Math.max(0, Math.abs(origin.radius) + shift / (grip.length === 2 ? 2 : 1)) };
			},
		}),
	};
}
