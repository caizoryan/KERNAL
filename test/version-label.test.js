import { test } from "node:test";
import assert from "node:assert/strict";
import { versionLabel } from "../app/version-label.js";

test("a version is labelled by who made it and when, not by number", () => {
	const label = versionLabel({ author: "alice", time: Date.UTC(2026, 10, 3, 12) });
	assert.match(label, /^alice, /);
	assert.match(label, /2026/);
});
