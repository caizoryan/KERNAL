// Rows and columns share placement, gap sizing, and wire reordering Handles.

import { markBounds, translation, unionBounds } from "./geometry.js";
import { mountBox, mountDots, moveXY } from "./handles.js";
import { inputsOf, position } from "./schema.js";

export function placeStack({ marks = [], x, y, gap }, axis, size = 0) {
	let start = axis === "x" ? x : y;
	return marks.map((source) => {
		const children = [source].flat(Infinity).filter(Boolean);
		const box = unionBounds(children.map(markBounds)) ?? { left: 0, top: 0, right: 0, bottom: 0 };
		const width = axis === "x" && size > 0 ? size : box.right - box.left;
		const height = axis === "y" && size > 0 ? size : box.bottom - box.top;
		const left = axis === "x" ? start : x;
		const top = axis === "y" ? start : y;
		start += (axis === "x" ? width : height) + gap;
		return { left, top, width, height, dx: left - box.left, dy: top - box.top, marks: children };
	});
}

export function dropIndex(placements, axis, from, delta) {
	const middle = ({ left, top, width, height }) => axis === "x" ? left + width / 2 : top + height / 2;
	const dragged = middle(placements[from]) + delta;
	return placements.filter((item, index) => index !== from && middle(item) < dragged).length;
}

const boundsOf = (placements) => unionBounds(placements.map(({ left, top, width, height }) => ({ left, top, right: left + width, bottom: top + height })));

export function stackComponent(axis, sizeField) {
	const schema = { ...position(), gap: { kind: "number", default: 0 }, [sizeField]: { kind: "number", default: 0, min: 0 } };
	const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });
	const layout = (fields) => placeStack(fields, axis, fields[sizeField]);
	const transform = (inputs, data) => ({
		marks: layout({ ...data, ...inputs }).map(({ dx, dy, marks }) => ({ type: "group", x: dx, y: dy, marks })),
	});
	function handle(inputs, data) {
		const placed = layout({ ...data, ...inputs });
		const bounds = boundsOf(placed);
		if (!bounds) return;
		return {
			bounds,
			hit: ({ x, y }) => x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom,
			move: moveXY,
			wireMatrices: placed.map(({ dx, dy }) => translation(dx, dy)),
			mount(ctx) {
				const root = document.createElement("div");
				root.className = "stack-handle";
				const current = () => layout(ctx.inputs());
				root.append(mountBox(ctx, {
					bounds: () => {
						const box = boundsOf(current());
						return box ? { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top } : { left: 0, top: 0, width: 0, height: 0 };
					},
					move: (origin, dx, dy) => moveXY(origin, dx, dy, ctx.wired()),
				}), mountDots(ctx, { dots: () => current().slice(1).map((item, i) => {
					const before = current()[i];
					const gap = ctx.inputs().gap / 2;
					return {
						key: `gap-${i}`,
						x: axis === "x" ? item.left - gap : before.left + before.width / 2,
						y: axis === "y" ? item.top - gap : before.top + before.height / 2,
						fields: (origin, dx, dy) => ctx.wired().includes("gap") ? {} : { gap: Math.round(origin.gap + (axis === "x" ? dx : dy)) },
					};
				}) }));
				const tabs = document.createElement("div");
				tabs.className = "handle-dots";
				root.append(tabs);
				ctx.track(() => {
					const placements = current();
					if (tabs.childElementCount !== placements.length) tabs.replaceChildren(...placements.map((_, from) => {
						const tab = document.createElement("button");
						tab.type = "button";
						tab.className = "handle-dot stack-reorder";
						tab.ariaLabel = `Reorder item ${from + 1}`;
						tab.addEventListener("pointerdown", (event) => {
							const start = current();
							ctx.reorder?.(event, "marks", from, (dx, dy) => dropIndex(start, axis, from, axis === "x" ? dx : dy));
						});
						return tab;
					}));
					placements.forEach(({ left, top, width, height }, i) => {
						tabs.children[i].style.left = `${axis === "x" ? left + width / 2 : left - 12 / ctx.scale()}px`;
						tabs.children[i].style.top = `${axis === "y" ? top + height / 2 : top - 12 / ctx.scale()}px`;
					});
				});
				return root;
			},
		};
	}
	return { schema, inputs, transform, handle };
}
