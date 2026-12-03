// Core quad-grid.
export const icon = "./quad-grid.svg";

export const schema = {
	width: { kind: "number", default: 500, group: "transform" },
	height: { kind: "number", default: 500, group: "transform" },
	points: { kind: "points", default: [] },
	drawPoints: { kind: "number", default: 0 },
	capacity: { kind: "number", default: 1 },
	drawGrid: { kind: "number", default: 1 },
	shape: { kind: "string", default: "rect" },
	strokeWeight: { kind: "number", default: 1, group: "style" },
	strokeColor: { kind: "colour", default: "brown", group: "style" },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { marks: { kind: "marks" } };

function render(props) {
	// Legacy transform uses capacity one and includes the parent rectangles.
	const tree = quad(0, 0, props.width, props.height);
	for (const point of props.points) tree.insert(point);
	const marks = tree.rects().map(({ x, y, w, h }) => ({
		type: props.shape,
		x,
		y,
		width: props.shape === "rect" ? w : w / 4,
		height: h,
		stroke: props.strokeColor,
		strokeWeight: props.strokeWeight,
	}));
	if (props.drawPoints) {
		marks.push(...props.points.map(({ x, y }) => ({ type: "circle", x, y, fill: props.strokeColor, radius: 2 })));
	}
	return { marks: [{ type: "group", marks }] };
}

function quad(x, y, w, h, depth = 0) {
	let occupied = false;
	let children;
	return {
		insert(point) {
			if (point.x < x || point.x > x + w || point.y < y || point.y > y + h) return;
			if (!occupied) {
				occupied = true;
				return;
			}
			// Coincident coordinates cannot subdivide forever.
			if (depth >= 64 || !w || !h) return;
			children ??= [
				quad(x, y, w / 2, h / 2, depth + 1),
				quad(x + w / 2, y, w / 2, h / 2, depth + 1),
				quad(x, y + h / 2, w / 2, h / 2, depth + 1),
				quad(x + w / 2, y + h / 2, w / 2, h / 2, depth + 1),
			];
			for (const child of children) child.insert(point);
		},
		rects: () => [{ x, y, w, h }, ...(children?.flatMap((child) => child.rects()) ?? [])],
	};
}

export const transform = (inputs, data, ctx) => render({ ...data, ...inputs }, data, ctx);
