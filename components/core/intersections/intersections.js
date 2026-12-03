// Intersections converts its wired vector geometry into new Marks.
import { inputsOf } from "@lp/sdk/schema.js";
import { intersect, unionRings } from "@lp/sdk/polygon-ops.js";
import { markShapes, memoMarkGeometry } from "@lp/sdk/mark-rings.js";

// Pairwise intersections of the shapes wired in, returned as filled vector marks. Paths,
// polygons, quads, rects (rounded too) and circles count, with group transforms baked into their
// points; curves and arcs are cut into straight pieces at most `precision` long. Each mark is one
// shape: a path's subpaths are merged first, so they don't intersect each other. Strokes,
// clipping masks, text, images and lines are ignored. Every colour wired into `fill` is
// collected, and the overlaps take them in turn (first, second, …, back to the first); with none
// wired, all of them take the node's own `fill`.
export const icon = "./intersections.svg";
export const schema = {
	fill: { kind: "colour", default: "white", group: "Style", collect: true },
	precision: { kind: "number", default: 1, min: 0.05 },
};
export const inputs = inputsOf(schema, { marks: { kind: "marks", collect: true } });
export const outputs = { marks: { kind: "marks" } };

const overlaps = memoMarkGeometry((marks, precision) => {
	const shapes = markShapes(marks, precision).map(({ rings }) => {
		const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
		for (const ring of rings) for (const [x, y] of ring) {
			bounds.left = Math.min(bounds.left, x);
			bounds.right = Math.max(bounds.right, x);
			bounds.top = Math.min(bounds.top, y);
			bounds.bottom = Math.max(bounds.bottom, y);
		}
		return { geometry: rings.length === 1 ? [rings] : unionRings(rings), ...bounds };
	});
	const result = [];
	for (let i = 0; i < shapes.length; i++) {
		for (let j = i + 1; j < shapes.length; j++) {
			const a = shapes[i];
			const b = shapes[j];
			if (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top) continue;
			for (const rings of intersect(a.geometry, b.geometry)) {
				if (rings.length === 1) {
					result.push({ type: "polygon", points: rings[0].slice(0, -1).map(([x, y]) => ({ x, y })), stroke: null });
				} else {
					const d = rings.map((ring) => `M${ring.slice(0, -1).map(([x, y]) => `${x} ${y}`).join("L")}Z`).join("");
					result.push({ type: "path", d, stroke: null });
				}
			}
		}
	}
	return result;
});

export function transform(inputs, data = {}) {
	const { marks, fill, precision } = { ...data, ...inputs };
	const fills = [fill].flat(Infinity).filter((colour) => colour != null);
	if (!fills.length) fills.push(data.fill ?? "white");
	return { marks: overlaps(marks, precision).map((mark, index) => ({ ...mark, fill: fills[index % fills.length] })) };
}
