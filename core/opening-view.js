// Where the Board opens (DOM-free, so it is tested in Node). A viewer opening a Document whose nodes
// are all off screen (a new tab starts at pan 0, 0, often empty space) is taken to the node added
// last instead; a view that already shows a node is left as it is.

// Bounds for a node not yet measured: about what a small node takes on the Board.
const UNMEASURED = { width: 240, height: 160 };

const box = (node) => ({ x: node.x ?? 0, y: node.y ?? 0, width: node.width ?? UNMEASURED.width, height: node.height ?? UNMEASURED.height });

// Whether any part of a node is inside the viewport, at `pan` and `zoom` (screen = pan + board × zoom).
export function inView(node, { pan, zoom }, viewport) {
	const { x, y, width, height } = box(node);
	const [left, top] = [pan.x + x * zoom, pan.y + y * zoom];
	return left < viewport.width && top < viewport.height && left + width * zoom > 0 && top + height * zoom > 0;
}

// The node added last: nodes are kept in the order they were added.
export const lastAdded = (document) => Object.keys(document.nodes ?? {}).at(-1);

// The pan that puts the node added last in the middle of the viewport, when no node is in view at
// `view`; otherwise null (an empty Document, or a view already showing something, stays put).
export function openingPan(document, view, viewport) {
	const nodes = Object.values(document.nodes ?? {});
	if (!nodes.length || nodes.some((node) => inView(node, view, viewport))) return null;
	return centredPan(document.nodes[lastAdded(document)], view, viewport);
}

// The pan that puts a node in the middle of the viewport at the view's zoom.
export function centredPan(node, { zoom }, viewport) {
	const { x, y, width, height } = box(node);
	return { x: viewport.width / 2 - (x + width / 2) * zoom, y: viewport.height / 2 - (y + height / 2) * zoom };
}
