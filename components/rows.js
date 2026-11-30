// Stacks what it receives top to bottom: each wire into `marks` is one row, in edge order. Rows run
// down from (x, y) with `gap` between them, their left edges lined up on x. A row is as tall as what
// it draws, or `rowHeight` when that is above 0. Each row is a group mark, so the marks inside keep
// their own coordinates. The vertical twin of `columns`.

import { IDENTITY, drag, markBounds, mountBox, moveXY, translation, unionBounds } from "../core/handles.js";

export const id = "rows";
export const icon = "./icons/rows.svg";

export const schema = {
	x: { kind: "number", default: 0, group: "transform" },
	y: { kind: "number", default: 0, group: "transform" },
	gap: { kind: "number", default: 0 },
	rowHeight: { kind: "number", default: 0, min: 0 },
};

// The input nodes dropped into this node's box are wired into (ADR 0032).
export const container = "marks";

export const inputs = {
	marks: { kind: "marks", collect: true },
	x: { kind: "number" },
	y: { kind: "number" },
	gap: { kind: "number" },
	rowHeight: { kind: "number" },
};

// A level (ADR 0027, 0028): click it, double-click into a row. Each wire's Handles move with its row.
export const handles = "level";
export const outputs = { marks: { kind: "marks" } };

export const transform = (inputs) => {
	const rows = layout(inputs);
	const box = around(rows);
	return {
		marks: rows.map(({ dx, dy, marks }) => ({ type: "group", x: dx, y: dy, rotation: 0, scale: 1, marks })),
		handle: {
			...handle(inputs),
			matrix: IDENTITY,
			bounds: rows.length ? { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height } : null,
			wireMatrices: rows.map(({ dx, dy }) => translation(dx, dy)),
		},
	};
};

// Each row's box in the Frame (left, top, width, height) and how far its marks move (dx, dy).
export function layout({ marks = [], x, y, gap, rowHeight }) {
	let top = y;
	return marks.map((row) => {
		const box = unionBounds(row.map(markBounds)) ?? { left: 0, top: 0, right: 0, bottom: 0 };
		const height = rowHeight > 0 ? rowHeight : box.bottom - box.top;
		const placed = { left: x, top, width: box.right - box.left, height, dx: x - box.left, dy: top - box.top, marks: row };
		top += height + gap;
		return placed;
	});
}

// Where a row dragged `dy` up or down would land: past every other row whose middle its own middle
// has crossed. `rows` is the layout as the drag began.
export function dropIndex(rows, from, dy) {
	const middle = (r) => r.top + r.height / 2;
	const dragged = middle(rows[from]) + dy;
	return rows.filter((r, i) => i !== from && middle(r) < dragged).length;
}

// The wire order with the wire at `from` moved to `to`: `order[i]` is the wire that goes i-th.
export function moveIndex(count, from, to) {
	const order = [...Array(count).keys()];
	order.splice(to, 0, ...order.splice(from, 1));
	return order;
}

const around = (rows) => {
	if (!rows.length) return { left: 0, top: 0, width: 0, height: 0 };
	const left = Math.min(...rows.map((r) => r.left));
	const top = Math.min(...rows.map((r) => r.top));
	const right = Math.max(...rows.map((r) => r.left + r.width));
	const bottom = Math.max(...rows.map((r) => r.top + r.height));
	return { left, top, width: right - left, height: bottom - top };
};

// The Handle (ADR 0008; movable, ADR 0012): a box around the rows that moves `x`/`y`, and, like Figma's spacing
// handles, a striped strip in each gap with a bar in its middle. Dragging a strip up or down changes
// `gap` by the drag, in whole points, and shows the value while held or hovered. Wired fields are
// left alone.
// A grip on the left of each row drags it to a new place among the others: a faint red box follows
// the pointer, and once its middle crosses a neighbour's the rows move aside (the new edge order
// previewed live) and a bright red outline shows where it will land. Release commits the order as
// one edit; Escape puts it back.
const handle = (inputs) => ({
	hit: ({ x, y }) => {
		const box = around(layout(inputs));
		return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
	},
	move: moveXY,
	mount(ctx) {
		const { inputs: current, wired } = ctx;
		const root = document.createElement("div");
		root.className = "columns-handle rows-handle";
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
		const grips = document.createElement("div");
		grips.className = "handle-dots columns-grips";
		const ghost = Object.assign(document.createElement("div"), { className: "columns-ghost", hidden: true });
		const landing = Object.assign(document.createElement("div"), { className: "columns-landing", hidden: true });
		root.append(box, gaps, landing, ghost, grips);

		const place = (el, { left, top, width, height }) => Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
		let stopReorder = null;
		ctx.cleanup(() => stopReorder?.(false));
		const reorder = (event, from) => {
			if (event.button !== 0 || !ctx.reorderWires) return;
			event.preventDefault();
			event.stopPropagation();
			const origin = current();
			const rows = layout(origin);
			const gesture = ctx.reorderWires("marks");
			const start = ctx.point(event.clientX, event.clientY);
			const identity = moveIndex(rows.length, from, from);
			let order = identity;
			let to = from;
			place(ghost, rows[from]);
			place(landing, rows[from]);
			ghost.style.transform = "";
			ghost.hidden = landing.hidden = false;
			root.classList.add("reordering");
			const move = (e) => {
				const at = ctx.point(e.clientX, e.clientY);
				const [dx, dy] = [at.x - start.x, at.y - start.y];
				ghost.style.transform = `translate(${dx}px, ${dy}px)`;
				const next = dropIndex(rows, from, dy);
				if (next === to) return;
				to = next;
				order = moveIndex(rows.length, from, to);
				place(landing, layout({ ...origin, marks: order.map((i) => origin.marks[i]) })[to]);
				gesture(order, true);
			};
			const stop = (commit) => {
				removeEventListener("pointermove", move);
				removeEventListener("pointerup", up);
				removeEventListener("pointercancel", cancel);
				removeEventListener("keydown", key, true);
				ghost.hidden = landing.hidden = true;
				root.classList.remove("reordering");
				stopReorder = null;
				gesture(commit ? order : identity, false);
			};
			const up = () => stop(true);
			const cancel = () => stop(false);
			const key = (e) => {
				if (e.key !== "Escape") return;
				e.preventDefault();
				e.stopPropagation();
				stop(false);
			};
			addEventListener("pointermove", move);
			addEventListener("pointerup", up);
			addEventListener("pointercancel", cancel);
			addEventListener("keydown", key, true);
			stopReorder = stop;
		};
		const tabs = [];

		const resize = (origin, dx, dy) => (wired().includes("gap") ? {} : { gap: Math.round(origin.gap + dy) });
		const strips = [];
		ctx.track(() => {
			const rows = layout(current());
			const { left, width } = around(rows);
			const unit = 1 / ctx.scale();
			const count = Math.max(0, rows.length - 1);
			while (strips.length < count) {
				const strip = document.createElement("div");
				strip.className = "columns-gap rows-gap";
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
			const movable = ctx.reorderWires && rows.length > 1 ? rows.length : 0;
			while (tabs.length < movable) {
				const tab = Object.assign(document.createElement("div"), { className: "columns-grip rows-grip", title: "Drag to reorder" });
				const index = tabs.length;
				tab.addEventListener("pointerdown", (event) => reorder(event, index));
				tabs.push(tab);
				grips.append(tab);
			}
			tabs.forEach((tab, i) => {
				tab.hidden = i >= movable;
				if (i >= movable) return;
				Object.assign(tab.style, { left: `${left}px`, top: `${rows[i].top + rows[i].height / 2}px` });
				tab.style.setProperty("--unit", `${unit}px`);
			});
			strips.forEach((strip, i) => {
				strip.hidden = i >= count;
				if (i >= count) return;
				const from = rows[i].top + rows[i].height;
				const to = rows[i + 1].top;
				// A gap too narrow to grab still gets a strip 8 screen pixels tall, centred on it.
				const reach = Math.max(Math.abs(to - from), 8 * unit);
				Object.assign(strip.style, { left: `${left}px`, top: `${(from + to) / 2 - reach / 2}px`, width: `${width}px`, height: `${reach}px` });
				strip.style.setProperty("--unit", `${unit}px`);
				strip.lastChild.textContent = String(Number(current().gap.toFixed(2)));
			});
		});
		return root;
	},
});
