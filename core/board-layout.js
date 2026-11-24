import { functionPorts } from "./evaluate.js";
import { isCore } from "./component-versions.js";
// DOM-free Board visibility and geometry decisions.
import { routePoints } from "./ties.js";
import { pinnedPort, screenToBoard } from "./pinned.js";

export function nodeShown({ pinned, tune, frame, visible, id, flags = {}, display = true }) {
	return pinned || (tune ? frame : (!flags.framesOnly || frame) && (!flags.previewsOnly || display) && (!visible || visible.has(id)));
}

export function nodePosition({ node, pin, grid, view }) {
	if (pin) return screenToBoard(pin, view);
	if (grid) return grid;
	return { x: node?.x ?? 0, y: node?.y ?? 0 };
}

// A port row's height and where the first row starts below a node's top: its 1px outline, the
// header (60px, or 24px on a Frame) and the 2px padding above the rows. Mirrors --row, --title
// and .ports in app/style.css; the Board's minimum node height reads ROW from here.
export const ROW = 24;
const FIRST_ROW = 1 + 60 + 2;
const FRAME_FIRST_ROW = 1 + 24 + 2;

export function nodePort({ node, pin, grid, view, size, names, side, name, noPortNames }) {
	const row = Math.max(0, names.indexOf(name));
	const offset = { x: side === "output" ? size.width : 0, y: noPortNames ? FIRST_ROW / 2 : (isCore(node?.component, "frame") ? FRAME_FIRST_ROW : FIRST_ROW) + row * ROW + ROW / 2 };
	if (pin) return pinnedPort(pin, offset, view);
	const { x, y } = nodePosition({ node, grid });
	return { x: x + offset.x, y: y + offset.y };
}

export function regionSelection(region, { nodeIds, edges, ties, pinned, shown, position, size, route, tieShown, shape = "curve" }) {
	const [left, right] = [Math.min(region.x0, region.x1), Math.max(region.x0, region.x1)];
	const [top, bottom] = [Math.min(region.y0, region.y1), Math.max(region.y0, region.y1)];
	const nodeSet = new Set(nodeIds);
	const inside = ({ x, y }) => x >= left && x <= right && y >= top && y <= bottom;
	return {
		nodes: nodeIds.filter((id) => {
			if (pinned(id) || !shown(id)) return false;
			const { x, y } = position(id), { width, height } = size(id);
			return x < right && x + width > left && y < bottom && y + height > top;
		}),
		edges: Object.entries(edges).filter(([, edge]) => nodeSet.has(edge.from.node) && nodeSet.has(edge.to.node))
			.filter(([, edge]) => shown(edge.from.node) && shown(edge.to.node))
			.filter(([id]) => routePoints(route(id), 48, shape, id).some(inside)).map(([id]) => id),
		ties: Object.entries(ties).filter(([id, tie]) => tieShown(id) && inside(tie)).map(([id]) => id),
	};
}

export function pastePlacement(previous, text, copiedView, middle) {
	const moved = copiedView ? { x: Math.round(middle.x - copiedView.x), y: Math.round(middle.y - copiedView.y) } : { x: 0, y: 0 };
	const key = `${moved.x},${moved.y} ${text}`;
	const count = previous.key === key ? previous.count + 1 : moved.x || moved.y ? 0 : 1;
	return { state: { key, count }, offset: { dx: moved.x + 30 * count, dy: moved.y + 30 * count } };
}

export const spotlightScale = ({ width, height }, windowSize, margin = 35) =>
	Math.max(0, Math.min(1, (windowSize.width - margin) / width, (windowSize.height - margin) / height)) || 0;

export function portsOf(document, components, id, result) {
	const component = components[document.nodes[id]?.component];
	const declared = functionPorts(document, components, id);
	const inputs = declared?.inputs ?? (typeof component?.inputs === "string" ? [undefined] : Object.keys(component?.inputs ?? {}));
	const outputs = [...new Set([...(declared?.outputs ?? []), ...Object.keys(component?.outputs ?? {}), ...Object.keys(result?.outputs ?? {})])];
	return { inputs, outputs };
}

// Board visibility includes CSS view-level hiding, not just Focus. Tune's Outline is the other
// visible surface: selected rows there remain actionable even when their node has no Board card.
export function actionableNodes(selected, { shown, listed = new Set() }) {
 return selected.filter((id) => shown(id) || listed.has(id));
}
export const samePoint = (a, b) => a?.x === b?.x && a?.y === b?.y;
export function samePorts(a, b) {
 return !!a && !!b && ["input", "output"].every((side) => a[side].length === b[side].length && a[side].every((port, i) => port.name === b[side][i].name && samePoint(port, b[side][i])));
}
export function portGeometry({ names, ...args }) {
 return Object.fromEntries(["input", "output"].map((side) => {
  const list = names[side === "input" ? "inputs" : "outputs"];
  // Even an unknown port meets the first row, as on an errored/missing Component's card.
  const ports = (list.length ? list : [undefined]).map((name) => ({ name, ...nodePort({ ...args, names: list, side, name }) }));
  return [side, ports];
 }));
}
export function portPoint(geometry, side, name) {
 const point = geometry[side].find((port) => port.name === name) ?? geometry[side][0];
 return point ? { x: point.x, y: point.y } : { x: 0, y: 0 };
}

export const shiftedPoint = (point, dx, dy) => ({ x: point.x + dx, y: point.y + dy });
export const movedPastClick = (dx, dy) => Math.hypot(dx, dy) > 3;
export const boardDelta = (dx, dy, zoom) => ({ dx: dx / zoom, dy: dy / zoom });
export const regionBounds = ({ x0, y0, x1, y1 }) => ({ left: Math.min(x0, x1), top: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) });
export function resizedNode(node, initial, direction, dx, dy, zoom, minWidth, minHeight) {
 ({ dx, dy } = boardDelta(dx, dy, zoom));
 const bounds = {};
 if (direction.includes("e") || direction.includes("w")) {
  bounds.width = Math.max(minWidth, initial.width + (direction.includes("w") ? -dx : dx));
  if (direction.includes("w")) bounds.x = node.x + initial.width - bounds.width;
 }
 if (direction.includes("n") || direction.includes("s")) {
  bounds.height = Math.max(minHeight, initial.height + (direction.includes("n") ? -dy : dy));
  if (direction.includes("n")) bounds.y = node.y + initial.height - bounds.height;
 }
 return bounds;
}
export const wheelZoom = (zoom, delta) => zoom * Math.exp(-Math.max(-10, Math.min(10, delta)) * 0.01);
export const stepLevel = (level, key, full) => Math.max(0, Math.min(full, level + (key === "ArrowRight" ? -1 : 1)));
export const stepFocus = (focus, key, count) => Math.max(0, Math.min(count - 1, focus + (key === "ArrowDown" ? 1 : -1)));
export function gridCursor(level, focus, full, cell) { return { x: (full - level) * cell, y: focus * cell }; }
export function viewGridPoint(point, full, count, cell) {
 const clamp = (value, max) => Math.max(0, Math.min(max, value));
 return { x: clamp(point.x - cell / 2, full * cell), y: clamp(point.y - cell / 2, (count - 1) * cell) };
}
export const viewGridSelection = ({ x, y }, full, cell) => ({ level: full - Math.round(x / cell), focus: Math.round(y / cell) });
export function listedOutline(groups, tune) {
 if (!tune) return new Set();
 return new Set(groups.flatMap((group) => group.nodes.map((row) => row.id)));
}
export const relativePoint = (point, rect) => ({ x: point.x - rect.left, y: point.y - rect.top });
export const centrePoint = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
export const roundedPoint = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });

// Where a node added into a Frame goes: under the lowest node already feeding it (`sources`: their
// Board x, y and measured height), `gap` below, or with none, `lead` to the left of the Frame at its top.
export function frameSourcePlacement(frame, sources, { width = 180, lead = 120, gap = 30 } = {}) {
	if (!sources.length) return { x: frame.x - width - lead, y: frame.y };
	const lowest = sources.reduce((low, source) => (source.y + source.height > low.y + low.height ? source : low));
	return { x: lowest.x, y: lowest.y + lowest.height + gap };
}
export const titleParticipants = (selection, id) => selection.includes(id) ? selection : [id];
export const limitedFocus = (focus, count) => Math.min(count - 1, focus);
export const horizontalOrder = (ids, position) => [...ids].sort((a, b) => position(a).x - position(b).x);
export const keyZoom = (zoom, key) => zoom * (key === "-" ? 1 / 1.2 : 1.2);
