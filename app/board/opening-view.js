// Where the Board opens (DOM-free, ported from v1 core/opening-view.js): pans to the node added last when all
// nodes are outside the viewport, and centres a revealed node when jumping from an Inspector chip or port marker.

const UNMEASURED = { width: 240, height: 160 };
const box = (node) => ({ x: node.x ?? 0, y: node.y ?? 0, width: node.width ?? UNMEASURED.width, height: node.height ?? UNMEASURED.height });

export function inView(node, { pan, zoom }, viewport) {
	const { x, y, width, height } = box(node);
	const [left, top] = [pan.x + x * zoom, pan.y + y * zoom];
	return left < viewport.width && top < viewport.height && left + width * zoom > 0 && top + height * zoom > 0;
}

export const lastAdded = (document) => Object.keys(document?.nodes ?? {}).at(-1);

export function centredPan(node, { zoom }, viewport) {
	const { x, y, width, height } = box(node);
	return { x: viewport.width / 2 - (x + width / 2) * zoom, y: viewport.height / 2 - (y + height / 2) * zoom };
}

export function openingPan(document, view, viewport) {
	const nodes = Object.values(document?.nodes ?? {});
	if (!nodes.length || nodes.some((node) => inView(node, view, viewport))) return null;
	return centredPan(document.nodes[lastAdded(document)], view, viewport);
}
