// Shared rotation and scale edits for a transformed group's Handle grips.

export function scaledGroup({ scale, x, y }, box, grip, dx, dy, wired) {
	if (wired.includes("scale")) return {};
	const horizontal = grip.includes("e") ? box.right - x : grip.includes("w") ? box.left - x : 0;
	const vertical = grip.includes("s") ? box.bottom - y : grip.includes("n") ? box.top - y : 0;
	const reach = horizontal * horizontal + vertical * vertical;
	if (!reach) return {};
	return { scale: scale * Math.max(0.01, 1 + (horizontal * dx + vertical * dy) / reach) };
}

export function rotatedGroup({ rotation }, centre, start, dx, dy, wired) {
	if (wired.includes("rotation")) return {};
	const x = start.x - centre.x;
	const y = start.y - centre.y;
	const delta = Math.atan2(x * dy - y * dx, x * (x + dx) + y * (y + dy));
	return { rotation: rotation + delta * 180 / Math.PI };
}
