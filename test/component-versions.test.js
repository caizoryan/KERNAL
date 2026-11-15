// A Document's `components` section (ADR 0018): which Component version each owner/name it uses holds.
// Adding, updating and swapping are ordinary Transactions on it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction } from "../core/operations.js";
import { holdComponent, withHeldComponents, findComponent, componentName } from "../core/component-versions.js";
import { addNode } from "../core/edits.js";
import { deepFreeze } from "./support/freeze.js";

const empty = () => deepFreeze({ nodes: {}, edges: {}, variables: {}, functions: {} });
const V1 = "a".repeat(64);
const V2 = "b".repeat(64);

test("holding a component in a Document made before the section existed creates the section", () => {
	const after = applyTransaction(empty(), { operations: holdComponent(empty(), "core/add", V1) });
	assert.deepEqual(after.components, { "core/add": V1 });
});

test("updating or swapping a held version is one set; holding the same version again is nothing", () => {
	const held = deepFreeze({ ...empty(), components: { "core/add": V1 } });
	const operations = holdComponent(held, "core/add", V2);
	assert.deepEqual(operations, [{ type: "set", path: ["components", "core/add"], value: V2 }]);
	assert.deepEqual(holdComponent(held, "core/add", V1), []);
});

test("placing a node records the owner/name and the version the Document holds", () => {
	const document = empty();
	const placed = addNode(document, { id: "n1", component: "core/add", x: 0, y: 0 });
	const transaction = withHeldComponents(document, placed, { "core/add": V1, "core/mul": V2 });
	const after = applyTransaction(document, transaction);
	assert.equal(after.nodes.n1.component, "core/add");
	assert.deepEqual(after.components, { "core/add": V1 }, "only the component the node uses");
	assert.equal(transaction.name, placed.name);
});

test("a Document that already holds a version keeps it when a node of that component is placed", () => {
	const document = deepFreeze({ ...empty(), components: { "core/add": V1 } });
	const transaction = withHeldComponents(document, addNode(document, { id: "n1", component: "core/add", x: 0, y: 0 }), { "core/add": V2 });
	assert.equal(applyTransaction(document, transaction).components["core/add"], V1);
});

test("components with no owner (the Node server's bare names) are left alone", () => {
	const document = empty();
	const placed = addNode(document, { id: "n1", component: "add", x: 0, y: 0 });
	assert.deepEqual(withHeldComponents(document, placed, { "core/add": V1 }), placed);
});

test("findComponent looks a component up by its bare name when the owner is core", () => {
	const frame = { id: "frame" };
	assert.equal(findComponent({ "core/frame": frame }, "frame"), frame);
	assert.equal(findComponent({ frame }, "frame"), frame);
	assert.equal(findComponent({}, "frame"), undefined);
	assert.equal(componentName("core/frame"), "frame");
	assert.equal(componentName("frame"), "frame");
});
