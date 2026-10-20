// View level: how much of the Board a viewer sees, from everything (FULL) down to Frames alone,
// laid out in a grid. Part of view state, never the Document. Each step down keeps what the steps
// above it hid. DOM-free.

export const LEVELS = [
	"frames in a grid", // 0
	"frame pictures only", // 1
	"frames only", // 2
	"previews only", // 3
	"no connections", // 4
	"no port names", // 5
	"dim connections", // 6
	"everything", // 7
];
export const FULL = LEVELS.length - 1;

// What a level hides or changes, as flags the Board turns into classes.
export function levelFlags(level = FULL) {
	return {
		dimEdges: level <= 6,
		noPortNames: level <= 5,
		noEdges: level <= 4,
		previewsOnly: level <= 3,
		framesOnly: level <= 2,
		bareFrames: level <= 1,
		grid: level <= 0,
	};
}

export const GRID_GAP = 40;

// Grid slots for `ids` (in the order given), each { x, y } in Board units. Columns are as close to
// square as the count allows; each row is as tall as its tallest node, each column as wide as its
// widest. The grid's top-left is `origin`. `sizes` maps an id to its measured { width, height }.
export function gridLayout(ids, sizes, origin = { x: 0, y: 0 }, gap = GRID_GAP) {
	if (ids.length === 0) return {};
	const columns = Math.ceil(Math.sqrt(ids.length));
	const size = (id) => sizes[id] ?? { width: 0, height: 0 };
	const widths = Array(columns).fill(0);
	const heights = [];
	ids.forEach((id, i) => {
		const column = i % columns;
		const row = Math.floor(i / columns);
		widths[column] = Math.max(widths[column], size(id).width);
		heights[row] = Math.max(heights[row] ?? 0, size(id).height);
	});
	const offset = (list, index) => list.slice(0, index).reduce((sum, length) => sum + length + gap, 0);
	return Object.fromEntries(
		ids.map((id, i) => [id, { x: origin.x + offset(widths, i % columns), y: origin.y + offset(heights, Math.floor(i / columns)) }])
	);
}

// Where the grid starts: the top-left of the nodes' saved positions, so it opens where they are.
export function gridOrigin(nodes) {
	if (nodes.length === 0) return { x: 0, y: 0 };
	return { x: Math.min(...nodes.map((node) => node.x ?? 0)), y: Math.min(...nodes.map((node) => node.y ?? 0)) };
}
