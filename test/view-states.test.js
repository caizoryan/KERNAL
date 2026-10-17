import { test } from "node:test";
import assert from "node:assert/strict";
import { createViewStates } from "../server/view-states.js";

test("view state is kept per viewer and per Document", () => {
	const views = createViewStates();

	views.set("sketch", "tab-1", { pan: { x: 10, y: 20 }, zoom: 2, selection: ["a"], panels: {} });
	views.set("sketch", "tab-2", { pan: { x: 0, y: 0 }, zoom: 1, selection: [], panels: {} });
	views.set("other", "tab-1", { pan: { x: 5, y: 5 }, zoom: 0.5, selection: [], panels: {} });

	assert.deepEqual(views.get("sketch", "tab-1"), { pan: { x: 10, y: 20 }, zoom: 2, selection: ["a"], panels: {} });
	assert.equal(views.get("sketch", "tab-2").zoom, 1);
	assert.equal(views.get("other", "tab-1").zoom, 0.5);
	assert.equal(views.get("sketch", "tab-3"), null);
	assert.deepEqual(Object.keys(views.all("sketch")), ["tab-1", "tab-2"]);
});
