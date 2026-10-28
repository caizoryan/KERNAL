import polygonClipping from "../../vendor/polygon-clipping/polygon-clipping.js";

// Pairwise filled polygon intersections, returned as vector marks. Group transforms are baked
// into the vertices. Strokes, clipping masks, curves and other non-polygon marks are ignored.
export const id = "intersections";
export const icon = "../icons/clip.svg";
export const schema = {
	fill: { kind: "colour", default: "white", group: "style" },
};
export const inputs = {
	marks: { kind: "marks", collect: true },
	fill: { kind: "colour" },
};
export const outputs = { marks: { kind: "marks" } };

export function transform({ marks, fill }) {
	const polygons = [];
	collect((marks ?? []).flat(Infinity), (p) => p, polygons);
	const result = [];
	for (let i = 0; i < polygons.length; i++) {
		for (let j = i + 1; j < polygons.length; j++) {
			const a = polygons[i], b = polygons[j];
			if (a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY) continue;
			for (const rings of polygonClipping.intersection([a.ring], [b.ring])) {
				if (rings.length === 1) {
					result.push({ type: "polygon", points: rings[0].slice(0, -1).map(([x, y]) => ({ x, y })), fill, stroke: null });
				} else {
					// The clipping library winds holes opposite their exterior, matching SVG's nonzero rule.
					const d = rings.map((ring) => `M${ring.map(([x, y]) => `${x} ${y}`).join("L")}Z`).join("");
					result.push({ type: "path", d, fill, stroke: null });
				}
			}
		}
	}
	return { marks: result };
}

function collect(marks, apply, out) {
	for (const mark of marks) {
		if (!mark || typeof mark !== "object") continue;
		if (mark.type === "group") {
			const { x = 0, y = 0, originX = 0, originY = 0, rotation = 0, scale = 1, scaleX = 1, scaleY = 1 } = mark;
			const angle = rotation * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
			const local = ({ x: px, y: py }) => {
				const sx = (px - originX) * scale * scaleX, sy = (py - originY) * scale * scaleY;
				return apply({ x: x + originX + sx * cos - sy * sin, y: y + originY + sx * sin + sy * cos });
			};
			collect((mark.marks ?? []).flat(Infinity), local, out);
			continue;
		}
		let points;
		if (mark.type === "polygon") points = mark.points;
		else if (mark.type === "quad") points = mark.points?.slice(0, 4);
		else if (mark.type === "rect" && !(mark.cornerRadius > 0)) {
			const { x = 0, y = 0, width, height } = mark;
			points = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
		}
		if (!points || points.length < 3) continue;
		const vertices = points.map(apply);
		if (vertices.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
		const xs = vertices.map((p) => p.x), ys = vertices.map((p) => p.y);
		const ring = vertices.map(({ x, y }) => [x, y]);
		out.push({ ring, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) });
	}
}
