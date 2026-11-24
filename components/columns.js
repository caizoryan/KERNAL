// Stands what it receives side by side: each wire into `marks` is one column, in edge order. Columns
// run right from (x, y) with `gap` between them, their tops lined up on y. A column is as wide as
// what it draws, or `columnWidth` when that is above 0. Each column is a group mark, so the marks
// inside keep their own coordinates.

import { IDENTITY, drag, markBounds, mountBox, moveXY, translation, unionBounds } from "../core/handles.js";

export const id = "columns";
export const icon = "./icons/columns.svg";

export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	gap: { kind: "number", default: 0 },
	columnWidth: { kind: "number", default: 0, min: 0 },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	x: { kind: "number" },
	y: { kind: "number" },
	gap: { kind: "number" },
	columnWidth: { kind: "number" },
};

// A level (ADR 0027, 0028): click it, double-click into a column. Each wire's Handles move with its column.
export const handles = "level";
export const outputs = { marks: { kind: "marks" } };

export const transform = (inputs) => {
	const columns = layout(inputs);
	const box = around(columns);
	return {
		marks: columns.map(({ dx, dy, marks }) => ({ type: "group", x: dx, y: dy, rotation: 0, scale: 1, marks })),
		handle: {
			...handle(inputs),
			matrix: IDENTITY,
			bounds: columns.length ? { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height } : null,
			wireMatrices: columns.map(({ dx, dy }) => translation(dx, dy)),
		},
	};
};

// Each column's box in the Frame (left, top, width, height) and how far its marks move (dx, dy).
export function layout({ marks = [], x, y, gap, columnWidth }) {
	let left = x;
	return marks.map((column) => {
		const box = unionBounds(column.map(markBounds)) ?? { left: 0, top: 0, right: 0, bottom: 0 };
		const width = columnWidth > 0 ? columnWidth : box.right - box.left;
		const placed = { left, top: y, width, height: box.bottom - box.top, dx: left - box.left, dy: y - box.top, marks: column };
		left += width + gap;
		return placed;
	});
}

const around = (columns) => {
	if (!columns.length) return { left: 0, top: 0, width: 0, height: 0 };
	const left = Math.min(...columns.map((c) => c.left));
	const top = Math.min(...columns.map((c) => c.top));
	const right = Math.max(...columns.map((c) => c.left + c.width));
	const bottom = Math.max(...columns.map((c) => c.top + c.height));
	return { left, top, width: right - left, height: bottom - top };
};

// The Handle (ADR 0008; movable, ADR 0012): a box around the columns that moves `x`/`y`, and, like Figma's spacing
// handles, a striped strip in each gap with a bar in its middle. Dragging a strip sideways changes
// `gap` by the drag, in whole points, and shows the value while held or hovered. Wired fields are
// left alone.
const handle = (inputs) => ({
	hit: ({ x, y }) => {
		const box = around(layout(inputs));
		return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
	},
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const root = document.createElement("div");
		root.className = "columns-handle";
		const box = mountBox(
			{ ...ctx, current },
			{
				bounds: () => around(layout(current())),
				move: (origin, dx, dy) => moveXY(origin, dx, dy, wired()),
				resize: () => () => ({}),
			},
		);
		const gaps = document.createElement("div");
		gaps.className = "handle-dots columns-gaps";
		root.append(box, gaps);

		const resize = (origin, dx) => (wired().includes("gap") ? {} : { gap: Math.round(origin.gap + dx) });
		const strips = [];
		ctx.track(() => {
			const columns = layout(current());
			const { top, height } = around(columns);
			const unit = 1 / ctx.scale();
			const count = Math.max(0, columns.length - 1);
			while (strips.length < count) {
				const strip = document.createElement("div");
				strip.className = "columns-gap";
				strip.append(Object.assign(document.createElement("div"), { className: "columns-gap-bar" }));
				strip.append(Object.assign(document.createElement("div"), { className: "columns-gap-value" }));
				strip.addEventListener("pointerdown", (event) => {
					strip.classList.add("dragging");
					addEventListener("pointerup", () => strip.classList.remove("dragging"), { once: true });
					drag(event, { ...ctx, current }, resize);
				});
				strips.push(strip);
				gaps.append(strip);
			}
			strips.forEach((strip, i) => {
				strip.hidden = i >= count;
				if (i >= count) return;
				const from = columns[i].left + columns[i].width;
				const to = columns[i + 1].left;
				// A gap too narrow to grab still gets a strip 8 screen pixels wide, centred on it.
				const reach = Math.max(Math.abs(to - from), 8 * unit);
				Object.assign(strip.style, { left: `${(from + to) / 2 - reach / 2}px`, top: `${top}px`, width: `${reach}px`, height: `${height}px` });
				strip.style.setProperty("--unit", `${unit}px`);
				strip.lastChild.textContent = String(Number(current().gap.toFixed(2)));
			});
		});
		return root;
	},
});
