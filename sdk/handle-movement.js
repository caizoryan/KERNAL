// Geometry of moving and resizing a box and moving a selection of Frame Handles.
import { innerOffset } from "./geometry.js";

export const lockAxis = (dx, dy) => Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy];

export function moveXY({ x, y }, dx, dy, blocked = []) {
	return { ...(!blocked.includes("x") && { x: x + dx }), ...(!blocked.includes("y") && { y: y + dy }) };
}

export function resizedRect(origin, grip, dx, dy, blocked = [], min = 0) {
	const fields = {};
	const resize = (far, near, offset, position, size) => {
		if (blocked.includes(size)) return;
		if (grip.includes(far)) fields[size] = Math.max(min, origin[size] + offset);
		if (grip.includes(near) && !blocked.includes(position)) {
			fields[size] = Math.max(min, origin[size] - offset);
			fields[position] = origin[position] + origin[size] - fields[size];
		}
	};
	resize("e", "w", dx, "x", "width");
	resize("s", "n", dy, "y", "height");
	return fields;
}

export function groupMoveFields(participants, dx, dy, axisLock = false) {
	if (axisLock) [dx, dy] = lockAxis(dx, dy);
	return Object.fromEntries(participants.map(({ node, handle, origin, matrix, blocked }) => [node, handle.move(origin, ...innerOffset(matrix, dx, dy), blocked)]));
}
