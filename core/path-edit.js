// Editing a path's points by hand. A path `d` is first made absolute (M L C Q A Z only: H and V
// become L, S and T spell out their reflected control point, relative commands become absolute) so
// each point is two numbers that move on their own without shifting the points after it.

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

// d → [{ command, args }] in absolute M L C Q A Z.
export function absoluteSegments(d) {
	const segments = [];
	let at = { x: 0, y: 0 };
	let start = at;
	let control = null; // the last C or Q control point, for S and T to reflect
	for (const [, letter, text] of String(d).matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
		const command = letter.toUpperCase();
		const relative = letter !== command;
		if (command === "Z") {
			segments.push({ command: "Z", args: [] });
			at = start;
			control = null;
			continue;
		}
		const numbers = (text.match(NUMBER) ?? []).map(Number);
		for (let i = 0; i + ARGS[command] <= numbers.length; i += ARGS[command]) {
			const n = numbers.slice(i, i + ARGS[command]);
			const p = (x, y) => (relative ? [at.x + x, at.y + y] : [x, y]);
			const reflected = () => (control ? [2 * at.x - control[0], 2 * at.y - control[1]] : [at.x, at.y]);
			let segment;
			if (command === "M") segment = { command: i === 0 ? "M" : "L", args: p(n[0], n[1]) };
			else if (command === "L" || command === "T") segment = command === "L" ? { command: "L", args: p(n[0], n[1]) } : { command: "Q", args: [...reflected(), ...p(n[0], n[1])] };
			else if (command === "H") segment = { command: "L", args: [relative ? at.x + n[0] : n[0], at.y] };
			else if (command === "V") segment = { command: "L", args: [at.x, relative ? at.y + n[0] : n[0]] };
			else if (command === "C") segment = { command: "C", args: [...p(n[0], n[1]), ...p(n[2], n[3]), ...p(n[4], n[5])] };
			else if (command === "S") segment = { command: "C", args: [...reflected(), ...p(n[0], n[1]), ...p(n[2], n[3])] };
			else if (command === "Q") segment = { command: "Q", args: [...p(n[0], n[1]), ...p(n[2], n[3])] };
			else segment = { command: "A", args: [...n.slice(0, 5), ...p(n[5], n[6])] };
			segments.push(segment);
			const { args } = segment;
			at = { x: args.at(-2), y: args.at(-1) };
			if (segment.command === "M") start = at;
			control = segment.command === "C" ? args.slice(2, 4) : segment.command === "Q" ? args.slice(0, 2) : null;
		}
	}
	return segments;
}

const round = (value) => Number(value.toFixed(3));
export const formatSegments = (segments) => segments.map(({ command, args }) => command + args.map(round).join(" ")).join("");

// The points a hand can move: each segment's end point is an `anchor`, C and Q control points are
// `control`. `segment` and `index` say which two args hold it.
export function pathHandles(d) {
	const handles = [];
	absoluteSegments(d).forEach(({ command, args }, segment) => {
		if (command === "Z") return;
		const end = command === "A" ? 5 : args.length - 2;
		for (let index = command === "A" ? 5 : 0; index <= end; index += 2)
			handles.push({ segment, index, x: args[index], y: args[index + 1], kind: index === end ? "anchor" : "control" });
	});
	return handles;
}

// d with one point moved by (dx, dy), written absolute. Moving an anchor carries the control points
// touching it (its own incoming one and the next segment's outgoing one) so curves keep their shape.
export function movePathPoint(d, { segment, index }, dx, dy) {
	const segments = absoluteSegments(d).map(({ command, args }) => ({ command, args: [...args] }));
	const shift = (s, i) => {
		if (!segments[s]) return;
		segments[s].args[i] += dx;
		segments[s].args[i + 1] += dy;
	};
	shift(segment, index);
	const { command, args } = segments[segment] ?? {};
	const anchor = command && command !== "A" && index === args.length - 2;
	if (anchor) {
		if (command === "C") shift(segment, 2);
		if (segments[segment + 1]?.command === "C") shift(segment + 1, 0);
	}
	return formatSegments(segments);
}

// d scaled by (sx, sy) about (cx, cy), written absolute: every point is carried, an arc's radii
// stretch with it, and a flip on one axis (sx·sy < 0) reverses an arc's sweep so it bulges the
// same way. An arc tilted by its own rotation is stretched along its axes, not the page's, so a
// non-uniform scale of a tilted arc is only close.
export function scalePath(d, sx, sy, cx = 0, cy = 0) {
	const point = (x, y) => [cx + (x - cx) * sx, cy + (y - cy) * sy];
	return formatSegments(
		absoluteSegments(d).map(({ command, args }) => {
			if (command === "A") {
				const [rx, ry, rotation, large, sweep, x, y] = args;
				return { command, args: [rx * Math.abs(sx), ry * Math.abs(sy), rotation, large, sx * sy < 0 ? 1 - sweep : sweep, ...point(x, y)] };
			}
			const out = [];
			for (let i = 0; i < args.length; i += 2) out.push(...point(args[i], args[i + 1]));
			return { command, args: out };
		}),
	);
}
