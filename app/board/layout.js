// Where everything sits on the Board, worked out from the Document and its components rather than measured from the DOM:
// each node's box, its ports and the path of a wire between two ports. Pure; used by app/board.js and app/board/wires.js.
// TITLE and ROW mirror --title and --row in app/styles/tokens.css (v1's node geometry).

export const TITLE = 60;
export const PORTS_PAD = 2; // padding above the first port row and below the last
export const ROW = 24;
export const NODE_WIDTH = 180; // a node's least width; a component's `width` export raises it (v1's displays did)
export const BORDER = 1; // a node's outline: children sit inside it
const CHAR = 9; // a character of the port font (Hermit, 15px)
const PORT_PAD = 26; // a port row's arrow, gap and padding round its name
const NODE_PAD = 12; // what the two port columns need between them and the border
export const FRAME = "core/frame";
const FRAME_SIZE = { width: 400, height: 300 };

// A component's ports: inputs are its schema fields and declared `inputs`, outputs its `outputs`. Each is { name, kind }.
export function portsOf(component) {
	const schema = component?.schema ?? {};
	const declared = component?.inputs ?? {};
	const names = [...new Set([...Object.keys(schema), ...Object.keys(declared)])];
	return {
		inputs: names.map((name) => ({ name, kind: (schema[name] ?? declared[name])?.kind })),
		outputs: Object.entries(component?.outputs ?? {}).map(([name, spec]) => ({ name, kind: spec?.kind })),
	};
}

// The size of a Frame's picture, from its evaluated inputs and data, else its schema defaults.
export function pictureSize(node, component, result) {
	const value = (field) => ({ ...result?.data, ...result?.inputs })[field] ?? node.data?.[field] ?? component?.schema?.[field]?.default ?? FRAME_SIZE[field];
	return { width: value("width"), height: value("height") };
}

// The layout of every node: { [id]: { x, y, width, height, inputs: [{ name, kind, x, y }], outputs: [...], picture? } }.
// Port x, y are Board coordinates of the dot's centre: inputs on the left edge, outputs on the right.
export function boardLayout(document, components, results = {}) {
	const layout = {};
	for (const [id, node] of Object.entries(document?.nodes ?? {})) {
		const component = components?.[node.component];
		const ports = portsOf(component);
		const rows = Math.max(ports.inputs.length, ports.outputs.length);
		const x = node.x ?? 0;
		const y = node.y ?? 0;
		const isFrame = node.component === FRAME && component;
		const picture = isFrame ? pictureSize(node, component, results[id]) : null;
		const widest = (list) => Math.max(0, ...list.map((port) => PORT_PAD + CHAR * port.name.length));
		const width = picture ? picture.width + BORDER * 2 : (node.width ?? Math.max(component?.width ?? NODE_WIDTH, widest(ports.inputs) + widest(ports.outputs) + NODE_PAD));
		const height = BORDER * 2 + TITLE + PORTS_PAD * 2 + rows * ROW + (picture ? picture.height : component ? 0 : ROW);
		const at = (side, list) => list.map((port, row) => ({ ...port, x: side === "left" ? x : x + width, y: y + BORDER + TITLE + PORTS_PAD + row * ROW + ROW / 2 }));
		layout[id] = { x, y, width, height, inputs: at("left", ports.inputs), outputs: at("right", ports.outputs), ...(picture && { picture }) };
	}
	return layout;
}

// The port of `side` ("input" | "output") within `radius` of the Board point, nearest first, as { node, name }; or null.
export function portAt(layout, point, side, radius = 14) {
	let best = null;
	let bestDistance = radius;
	for (const [node, box] of Object.entries(layout)) {
		for (const port of side === "input" ? box.inputs : box.outputs) {
			const distance = Math.hypot(port.x - point.x, port.y - point.y);
			if (distance <= bestDistance) [best, bestDistance] = [{ node, name: port.name }, distance];
		}
	}
	return best;
}
