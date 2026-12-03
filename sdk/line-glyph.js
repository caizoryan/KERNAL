// A line glyph centred on (x, y), pointing along `rotation`. With no taper it remains a line
// mark; a taper from 0–100 narrows both endpoints from the full middle weight to points.
export function lineGlyph({ x, y, rotation, length, colour, strokeWeight, taper = 0 }) {
	const [ux, uy] = [Math.cos(rotation), Math.sin(rotation)];
	const [vx, vy] = [-uy, ux];
	const halfLength = length / 2;
	const start = { x: x - ux * halfLength, y: y - uy * halfLength };
	const end = { x: x + ux * halfLength, y: y + uy * halfLength };
	const amount = Math.min(100, Math.max(0, Number(taper) || 0));
	if (amount === 0) return { type: "line", points: [start, end], stroke: colour, strokeWeight, lineCap: "round" };

	const halfWeight = Math.max(0, strokeWeight) / 2;
	const endHalfWeight = halfWeight * (1 - amount / 100);
	const point = (along, across) => ({ x: along.x + vx * across, y: along.y + vy * across });
	return {
		type: "polygon",
		points: [
			point(start, -endHalfWeight),
			point({ x, y }, -halfWeight),
			point(end, -endHalfWeight),
			point(end, endHalfWeight),
			point({ x, y }, halfWeight),
			point(start, endHalfWeight),
		],
		fill: colour,
		stroke: null,
	};
}
