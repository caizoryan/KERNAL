// How the Board's recent-edits list names whoever made an edit.

import { test } from "node:test";
import assert from "node:assert/strict";
import { authorLabel } from "../app/author-label.js";

test("without accounts a tab is you or another tab, and anything else is an agent", () => {
	assert.deepEqual(authorLabel("tab-1", { viewer: "tab-1" }), { label: "you", agent: false, mine: true });
	assert.deepEqual(authorLabel("tab-2", { viewer: "tab-1" }), { label: "other tab", agent: false, mine: false });
	assert.deepEqual(authorLabel("claude", { viewer: "tab-1" }), { label: "claude", agent: true, mine: false });
});

test("with accounts an author is a username, shown as it is", () => {
	assert.deepEqual(authorLabel("ada", { viewer: "tab-1", username: "ada" }), { label: "ada", agent: false, mine: true });
	assert.deepEqual(authorLabel("bea", { viewer: "tab-1", username: "ada" }), { label: "bea", agent: false, mine: false });
});
