import test from "node:test";
import assert from "node:assert/strict";
import { boardToScreen, pinnedPort, screenToBoard } from "../core/pinned.js";

const view = { pan: { x: 100, y: -50 }, zoom: 0.5 };

test("screen and Board positions convert both ways under the view", () => {
	assert.deepEqual(boardToScreen({ x: 200, y: 400 }, view), { x: 200, y: 150 });
	assert.deepEqual(screenToBoard({ x: 200, y: 150 }, view), { x: 200, y: 400 });
	assert.deepEqual(screenToBoard(boardToScreen({ x: -37, y: 12 }, view), view), { x: -37, y: 12 });
});

test("a pinned node's port stays on the node at any zoom: its offset is screen pixels", () => {
	const screen = { x: 300, y: 100 };
	const offset = { x: 180, y: 70 };
	for (const zoom of [0.25, 1, 3]) {
		const at = { ...view, zoom };
		const port = pinnedPort(screen, offset, at);
		assert.deepEqual(boardToScreen(port, at), { x: 480, y: 170 }, `on screen at zoom ${zoom}, the port is 180, 70 from the node's corner`);
	}
});
