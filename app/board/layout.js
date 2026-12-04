// Where everything sits on the Board, worked out from the Document and its components rather than measured from the DOM:
// each node's box, its ports and the path of a wire between two ports. Pure; used by app/board.js and app/board/wires.js.
// TITLE and ROW mirror --title and --row in app/styles/tokens.css (v1's node geometry).

import { aimedInput, aimedNode } from "./connect-target.js";
import { componentInput } from "../../engine/handles.js";

export const TITLE = 60;
export const FRAME_TITLE = 24;
export const FRAME_FOOTER = 30;
export const PORTS_PAD = 2; // padding above the first port row and below the last
export const ROW = 24;
export const NODE_WIDTH = 180; // a node's least width; a component's `width` export raises it (v1's displays did)
export const BORDER = 1; // a node's outline: children sit inside it
const CHAR = 9; // a character of the port font (Hermit, 15px)
const PORT_PAD = 26; // a port row's arrow, gap and padding round its name
const NODE_PAD = 12; // what the two port columns need between them and the border
export const FRAME = "core/frame";
const FRAME_SIZE = { width: 400, height: 300 };

// Scale that fits a Spotlit Frame's picture inside the window with `margin`, never upscaling past 1 (v1 core/board-layout.js).
export const spotlightScale = ({ width, height }, windowSize, margin = 35) =>
	width > 0 && height > 0 ? Math.max(0, Math.min(1, (windowSize.width - margin) / width, (windowSize.height - margin) / height)) || 0 : 0;

// A component's ports: inputs are its schema fields and declared `inputs`, outputs its `outputs`. Each is { name, kind }.
export function portsOf(component, result, data) {
	component = result?.component ?? component;
	const schema = component?.schema ?? {};
	const names = Object.keys(component?.inputs ?? schema).filter((name) => componentInput(component, name));
	return {
		inputs: names.map((name) => ({ name, kind: componentInput(component, name)?.kind })),
		outputs: Object.entries({ ...component?.outputs, ...component?.outputPorts?.({ ...data, ...result?.data, ...result?.inputs }) }).map(([name, spec]) => ({ name, kind: spec?.kind })),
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
		const ports = portsOf(component, results[id], node.data);
		const rows = Math.max(ports.inputs.length, ports.outputs.length);
		const x = node.x ?? 0;
		const y = node.y ?? 0;
		const isFrame = node.component === FRAME && component;
		const picture = isFrame ? pictureSize(node, component, results[id]) : null;
		const widest = (list) => Math.max(0, ...list.map((port) => PORT_PAD + CHAR * port.name.length));
		const width = picture ? picture.width + BORDER * 2 : (node.width ?? Math.max(component?.width ?? NODE_WIDTH, widest(ports.inputs) + widest(ports.outputs) + NODE_PAD));
		const displayHeight = component?.displayHeight ?? 0;
		const title = isFrame ? FRAME_TITLE : TITLE;
		const least = BORDER * 2 + title + PORTS_PAD * 2 + rows * ROW;
		const natural = least + (picture ? picture.height + FRAME_FOOTER : component ? displayHeight : ROW);
		const height = picture ? natural : Math.max(least, node.height ?? natural); // a height set by hand (resize) wins, down to the ports
		const at = (side, list) => list.map((port, row) => ({ ...port, x: side === "left" ? x : x + width, y: y + BORDER + title + PORTS_PAD + row * ROW + ROW / 2 }));
		layout[id] = { x, y, width, height, inputs: at("left", ports.inputs), outputs: at("right", ports.outputs), ...(picture && { picture }), ...(displayHeight && { displayHeight }) };
	}
	return layout;
}

const samePorts = (a, b) =>
	a.length === b.length && a.every((p, i) => p.name === b[i].name && p.kind === b[i].kind && p.x === b[i].x && p.y === b[i].y);

const sameBox = (a, b) =>
	a === b ||
	(!!a &&
		!!b &&
		a.x === b.x &&
		a.y === b.y &&
		a.width === b.width &&
		a.height === b.height &&
		a.displayHeight === b.displayHeight &&
		a.picture?.width === b.picture?.width &&
		a.picture?.height === b.picture?.height &&
		samePorts(a.inputs, b.inputs) &&
		samePorts(a.outputs, b.outputs));

// Equality check for boardLayout(): value-only Clock/evaluation updates do zero Board/Wire layout work when node boxes and ports are unchanged.
export const sameLayout = (a, b) => {
	if (a === b) return true;
	if (!a || !b) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((id) => sameBox(a[id], b[id]));
};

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

// A direct port wins. Otherwise an output drag can land on a node's body or on the
// first visible node along its ray, using the closest compatible input.
export function wireTarget(layout, shown, origin, point, side, start, direct, portsVisible = true) {
	const candidates = Object.entries(layout).filter(([id]) => id !== origin && shown.has(id));
	const boxes = Object.fromEntries(candidates);
	if (direct && boxes[direct.node]?.[side === "output" ? "inputs" : "outputs"].some((port) => port.name === direct.name)) return direct;
	if (portsVisible) {
		const nearby = portAt(boxes, point, side === "output" ? "input" : "output");
		if (nearby) return nearby;
	}
	if (side === "input") return null;
	const rects = candidates.map(([id, box]) => ({ id, ...box }));
	const node = aimedNode(start, point, rects);
	if (node === null) return null;
	const port = aimedInput({ output: start.name, kind: start.kind }, boxes[node].inputs.map((port) => ({ ...port, point: port })), point);
	return port && { node, name: port.input };
}

// The Board with the Ports filter off: each node's port rows close up, so the box shrinks by their height and every wire
// meets the node on its title bar's middle. Folded nodes and nodes in a collapsed strip are already as small as they get.
export function portsHiddenLayout(layout, isFrame = () => false) {
	const next = {};
	for (const [id, box] of Object.entries(layout)) {
		if (box.folded || box.strip) {
			next[id] = box;
			continue;
		}
		const rows = Math.max(box.inputs.length, box.outputs.length);
		const title = isFrame(id) ? FRAME_TITLE : TITLE;
		const y = box.y + BORDER + title / 2;
		next[id] = { ...box, height: box.height - (rows ? PORTS_PAD * 2 + rows * ROW : 0), inputs: box.inputs.map((p) => ({ ...p, y })), outputs: box.outputs.map((p) => ({ ...p, y })) };
	}
	return next;
}

// The Board as one viewer sees it with some nodes collapsed (View state `nodes[id].collapsed`). A Container with members
// collapses to its header strip (COLLAPSED wide): it and everything in it share that strip, so wires to them end on its
// edges, and they are marked `away` (not drawn). Any other node folds to its title bar, its ports on the bar's middle.
// `boxOf(id)` is the Container's open box. Returns a new layout; `layout` is not changed.
export const COLLAPSED = { width: 260, height: 52 };
export function collapsedLayout(layout, collapsed, index, boxOf) {
	const next = { ...layout };
	const fold = (id) => {
		const box = next[id];
		const y = box.y + BORDER + TITLE / 2;
		next[id] = { ...box, height: BORDER * 2 + TITLE, folded: true, inputs: box.inputs.map((p) => ({ ...p, y })), outputs: box.outputs.map((p) => ({ ...p, y })) };
	};
	// Outermost first, so a collapsed Container inside a collapsed one stays hidden in the outer strip.
	const ids = Object.keys(layout).filter((id) => collapsed(id)).sort((a, b) => index.descendantsOf(b).length - index.descendantsOf(a).length);
	for (const id of ids) {
		if (next[id]?.away) continue;
		const members = index.descendantsOf(id);
		if (!members.length) {
			fold(id);
			continue;
		}
		const open = boxOf(id);
		const strip = { x: open.x, y: open.y, ...COLLAPSED };
		const y = strip.y + strip.height / 2;
		for (const node of [id, ...members]) {
			const box = next[node];
			if (!box) continue;
			next[node] = { ...box, away: node !== id, strip, inputs: box.inputs.map((p) => ({ ...p, x: strip.x, y })), outputs: box.outputs.map((p) => ({ ...p, x: strip.x + strip.width, y })) };
		}
	}
	return next;
}
