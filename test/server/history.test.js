// Restore, Branch, bookmark, and preview semantics at the Document engine boundary.

import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentEngine } from "../../server/document-engine.js";
import { insert, set } from "../../engine/operations.js";

const node = { component: "core/text", x: 0, y: 0, data: { text: "hello", old: "obsolete" } };
function fixture() {
	const engine = createDocumentEngine();
	engine.commit({ name: "add text", operations: [insert(["nodes", "text"], node)] }, "alice");
	return engine;
}
const edit = (engine, text, account = "alice") => engine.commit({ name: "edit", operations: [set(["nodes", "text", "data", "text"], text)] }, account);

test("Log positions survive reload, and Restore is one undoable change", () => {
	const engine = fixture();
	edit(engine, "live");
	assert.deepEqual(engine.at(0).document.nodes, {});
	assert.equal(engine.at(1).document.nodes.text.data.text, "hello");
	const reloaded = createDocumentEngine({ base: engine.save() });
	assert.deepEqual(reloaded.at(1), engine.at(1));
	const { dropped } = reloaded.restore(1, "alice", "text", { schema: { text: {} }, inputs: {} });
	assert.deepEqual(dropped, ["old"]);
	assert.deepEqual(reloaded.document().nodes.text.data, { text: "hello" });
	reloaded.undo("alice");
	assert.deepEqual(reloaded.document().nodes.text.data, { text: "live", old: "obsolete" });
});

test("Branch keeps its Log position and merge exposes conflicts and rejects stale previews", () => {
	const original = fixture();
	const fork = original.branch(1);
	const branch = createDocumentEngine({ base: fork.bytes });
	edit(original, "original");
	edit(branch, "branch", "bob");
	const preview = original.merge(branch.save(), fork.heads);
	assert.deepEqual(preview.conflicts[0].path, ["nodes", "text", "data", "text"]);
	assert.deepEqual(preview.conflicts[0].values.sort(), ["branch", "original"]);
	assert.equal(original.document().nodes.text.data.text, "original");
	edit(branch, "updated branch", "bob");
	assert.throws(() => original.merge(branch.save(), fork.heads, preview.token), /preview the merge again/);
	const fresh = original.merge(branch.save(), fork.heads);
	original.merge(branch.save(), fork.heads, fresh.token);
	assert.equal(original.log().length, 4);
	assert.deepEqual(original.at(1).document.nodes.text, node);
});

test("named version keeps the heads from before its own Transaction", () => {
	const engine = fixture();
	const { heads } = engine.at(1);
	engine.bookmark("First draft", 1, "alice", "first");
	assert.deepEqual(engine.document().namedVersions.first.heads, heads);
	engine.restore(0, "alice");
	assert.equal(engine.document().namedVersions.first.name, "First draft");
	assert.deepEqual(engine.document().nodes, {});
	assert.deepEqual(engine.at("version:first").document.nodes.text, node);
});
