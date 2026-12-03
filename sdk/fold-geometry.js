// Fold geometry for fold-typer, preserved from v1 core/fold-geometry.js. Pure.

const point = (x, y) => ({ x, y });
const copy = (p) => ({ x: p.x, y: p.y });

function rotateVector(vector, center, angleDeg) {
	const rad = angleDeg * (Math.PI / 180);
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	const dx = vector.x - center.x;
	const dy = vector.y - center.y;
	return { x: dx * cos - dy * sin + center.x, y: dx * sin + dy * cos + center.y };
}

function scaleVector(vector, center, scale) {
	return { x: (vector.x - center.x) * scale + center.x, y: (vector.y - center.y) * scale + center.y };
}

function mirror(p, [a, b]) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const denom = dx * dx + dy * dy;
	if (!denom) return copy(p);
	const u = (dx * dx - dy * dy) / denom;
	const v = (2 * dx * dy) / denom;
	return point(u * (p.x - a.x) + v * (p.y - a.y) + a.x, v * (p.x - a.x) - u * (p.y - a.y) + a.y);
}

function getBounds(points) {
	if (!points.length) return { x: 0, y: 0, width: 0, height: 0 };
	let minX = points[0].x, maxX = points[0].x, minY = points[0].y, maxY = points[0].y;
	for (const p of points) {
		if (p.x < minX) minX = p.x;
		if (p.x > maxX) maxX = p.x;
		if (p.y < minY) minY = p.y;
		if (p.y > maxY) maxY = p.y;
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function letterPoints({ x, y, width, height, code, transforms }) {
	let mainrect = [point(x, y), point(x + width, y), point(x + width, y + height), point(x, y + height)];
	let lines = [...code.map((pts) => [point(x, y + pts[0]), point(x + width, y + pts[1])]), [copy(mainrect[3]), copy(mainrect[2])]];
	if (transforms.rotate) {
		lines = lines.map(([a, b]) => [rotateVector(a, { x, y }, transforms.rotate[0]), rotateVector(b, { x, y }, transforms.rotate[0])]);
		mainrect = mainrect.map((p) => rotateVector(p, { x, y }, transforms.rotate[0]));
	}
	if (transforms.scale) {
		lines = lines.map(([a, b]) => [scaleVector(a, { x, y }, transforms.scale[0]), scaleVector(b, { x, y }, transforms.scale[0])]);
		mainrect = mainrect.map((p) => scaleVector(p, { x, y }, transforms.scale[0]));
	}
	let points = [[copy(mainrect[0]), copy(mainrect[1]), lines[0][1], lines[0][0]]];
	while (lines.length > 1) {
		const crease = lines.shift();
		points.push([crease[0], crease[1], lines[0][1], lines[0][0]].map((p) => mirror(p, crease)));
		lines = lines.map(([a, b]) => [mirror(a, crease), mirror(b, crease)]);
	}
	const box = getBounds(points.flat());
	const diffX = x - box.x;
	const diffY = y - box.y;
	box.x += diffX;
	box.y += diffY;
	points = points.map((quad) => quad.map((p) => ({ x: p.x + diffX, y: p.y + diffY })));
	return { points, box };
}

export function foldLetter(x, y, width, height, code, transforms, stroke = "blue", fill = [100, 0, 0, 0], strokeWeight = 2, bounding = 0) {
	const { points, box } = letterPoints({ x, y, width, height, code, transforms });
	const marks = points.map((quad) => ({ type: "quad", lineJoin: "round", points: quad, fill, stroke, strokeWeight }));
	if (bounding) marks.push({ type: "rect", stroke: "black", fill: "#fff0", strokeWeight: 1, x: box.x, y: box.y, width: box.width, height: box.height });
	return marks;
}

export function foldWord(text, x, y, map, scale = 1, tracking = 0, stroke = "blue", fill = [100, 0, 0, 0], strokeWeight = 2, bounding = 0, spaceWidth = 25) {
	const startX = x;
	const startY = y;
	let width = 0;
	let height = 0;
	const marks = [];
	for (const ch of String(text ?? "")) {
		if (ch === " ") {
			x += spaceWidth;
			continue;
		}
		const entry = map[ch];
		if (!entry) continue;
		const { box } = letterPoints({ x, y, width: entry.width, height: entry.height, code: entry.lines, transforms: { rotate: [entry.rotate], scale: [scale] } });
		height = Math.max(box.height, height);
		marks.push(...foldLetter(x, y, entry.width, entry.height, entry.lines, { rotate: [entry.rotate], scale: [scale] }, stroke, fill, strokeWeight, bounding));
		x += box.width + tracking;
		width = x - startX;
	}
	return { marks, x: startX, y: startY, width, height };
}
