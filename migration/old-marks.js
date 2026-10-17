// Reads the marks captured from the old app (reference/<name>/old-marks.json) as new marks, and
// puts new marks in the same comparable form, for the reference document tests.
//
// The old app drew lists of commands, ["Circle", props], through its canvases. Its "Group"
// command only listed commands (it had no transform), so groups are flattened into their
// commands. Anything the old canvases did not draw (unknown command names, nested lists) is
// left out, because it never reached the page.

// Keep this oracle independent of the runtime decoder: a bug in Frame conversion must
// fail the reference tests rather than changing both their actual and expected marks.
const DRAWN = ["Circle", "Quad", "Rect", "Text", "Image", "Line"];

// A captured Frame: { component, draw, index? }. A canvasCollector showed one spread, draw[index].
export function oldMarks({ draw = [], index }) {
	let shown = draw;
	if (index !== undefined) {
		if (Array.isArray(draw[0]) && draw.length === 1) shown = draw[0];
		shown = [shown[index]];
	}
	return plain(commands(shown));
}

function commands(list) {
	return list.flatMap((command) => {
		if (!Array.isArray(command)) return [];
		const [name, props] = command;
		if (name === "Group") return commands(Array.isArray(props?.draw) ? props.draw : []);
		return DRAWN.includes(name) ? [{ type: name.toLowerCase(), ...props }] : [];
	});
}

// New marks, with groups that do not transform flattened into their children, as old groups were.
export function comparable(marks) {
	return plain(flatten(marks));
}

function flatten(marks) {
	return marks.flatMap((mark) => {
		if (mark?.type !== "group") return [mark];
		const { x = 0, y = 0, rotation = 0, scale = 1 } = mark;
		const children = flatten(mark.marks ?? []);
		return x === 0 && y === 0 && rotation === 0 && scale === 1 ? children : [{ ...mark, marks: children }];
	});
}

// As JSON holds them: no undefined properties.
const plain = (value) => JSON.parse(JSON.stringify(value));
