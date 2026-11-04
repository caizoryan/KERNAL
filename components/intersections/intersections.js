import polygonClipping from "../../vendor/polygon-clipping/polygon-clipping.js";
import { markShapes } from "../../core/mark-rings.js";

// Pairwise intersections of the shapes wired in, returned as filled vector marks. Paths,
// polygons, quads, rects (rounded too) and circles count, with group transforms baked into their
// points; curves and arcs are cut into straight pieces at most `precision` long. Each mark is one
// shape: a path's subpaths are merged first, so they don't intersect each other. Strokes,
// clipping masks, text, images and lines are ignored. Every colour wired into `fill` is
// collected, and the overlaps take them in turn (first, second, …, back to the first); with none
// wired, all of them take the node's own `fill`.
export const id = "intersections";
export const icon = "../icons/clip.svg";
export const schema = {
	fill: { kind: "colour", default: "white", group: "style" },
	precision: { kind: "number", default: 1, min: 0.05 },
};
export const inputs = {
	marks: { kind: "marks", collect: true },
	fill: { kind: "colour", collect: true },
	precision: { kind: "number" },
};
export const outputs = { marks: { kind: "marks" } };

export function transform({ marks, fill, precision }, data = {}) {
	const fills = [fill].flat(Infinity).filter((colour) => colour != null);
	if (!fills.length) fills.push(data.fill ?? "white");
	const shapes = markShapes(marks, precision).map(({ rings }) => {
		const points = rings.flat();
		const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
		const geometry = rings.length === 1 ? [rings] : polygonClipping.union(...rings.map((ring) => [ring]));
		return { geometry, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
	});
	const result = [];
	const next = () => fills[result.length % fills.length];
	for (let i = 0; i < shapes.length; i++) {
		for (let j = i + 1; j < shapes.length; j++) {
			const a = shapes[i], b = shapes[j];
			if (a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY) continue;
			for (const rings of polygonClipping.intersection(a.geometry, b.geometry)) {
				if (rings.length === 1) {
					result.push({ type: "polygon", points: rings[0].slice(0, -1).map(([x, y]) => ({ x, y })), fill: next(), stroke: null });
				} else {
					// The clipping library winds holes opposite their exterior, matching SVG's nonzero rule.
					const d = rings.map((ring) => `M${ring.map(([x, y]) => `${x} ${y}`).join("L")}Z`).join("");
					result.push({ type: "path", d, fill: next(), stroke: null });
				}
			}
		}
	}
	return { marks: result };
}
