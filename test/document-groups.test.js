import { test } from "node:test";
import assert from "node:assert/strict";
import { groupDocuments } from "../app/document-groups.js";

const entry = (id, parent, role) => ({ id, ...(parent && { branchedFrom: { document: parent } }), ...(role && { role }) });
const shape = (groups) => groups.map(({ entry, children }) => [entry.id, shape(children)]);

test("visible Branches nest under their original across roles, keeping root and sibling order", () => {
	const nested = entry("nested", "edit");
	const owned = entry("owned", "original");
	const original = entry("original", null, "view");
	const sibling = entry("sibling");
	const edit = entry("edit", "original", "edit");
	const groups = groupDocuments([nested, owned, original, sibling, edit]);
	assert.deepEqual(shape(groups), [["original", [["owned", []], ["edit", [["nested", []]]]]], ["sibling", []]]);
	assert.equal(groups[0].entry, original);
	assert.equal(groups[0].children[1].entry.role, "edit");
});

test("a filtered, deleted or unavailable parent leaves a Branch as a root", () => {
	const child = entry("child", "parent");
	assert.deepEqual(shape(groupDocuments([child])), [["child", []]]);
	assert.deepEqual(shape(groupDocuments([entry("parent"), child])), [["parent", [["child", []]]]]);
});

test("cyclic metadata does not hide or duplicate Documents", () => {
	assert.deepEqual(shape(groupDocuments([entry("a", "b"), entry("b", "a"), entry("c", "b")])), [["a", []], ["b", []], ["c", []]]);
});
