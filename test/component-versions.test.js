// A Document's `components` section (ADR 0018): which Component version each owner/name it uses holds.
// Adding, updating and swapping are ordinary Transactions on it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction } from "../core/operations.js";
import { holdComponent, withHeldComponents, withOwnedCoreNames, repairBareCoreNames, findComponent, componentName } from "../core/component-versions.js";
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

// Agents and Node-server Documents name components bare ("rect"); where components are versions that
// matches nothing, so the node showed as an unknown component.
const coreLatest = { "core/rect": "r1", "core/frame": "f1" };

test("an agent placing a node by a bare Core name places it by its owner, and the Document holds it", () => {
	const document = deepFreeze({ nodes: {}, edges: {} });
	const transaction = withOwnedCoreNames(addNode(document, { id: "box", component: "rect", x: 0, y: 0 }), coreLatest);
	const held = withHeldComponents(document, transaction, coreLatest);
	const after = applyTransaction(document, held);
	assert.equal(after.nodes.box.component, "core/rect");
	assert.deepEqual(after.components, { "core/rect": "r1" });
});

test("owned names, names Core does not have, and other edits pass through untouched", () => {
	const transaction = deepFreeze({
		name: "t",
		operations: [
			{ type: "insert", path: ["nodes", "a"], value: { component: "aaryan/rect", x: 0, y: 0 } },
			{ type: "insert", path: ["nodes", "b"], value: { component: "sparkle", x: 0, y: 0 } },
			{ type: "set", path: ["nodes", "a", "x"], value: 4 },
		],
	});
	assert.equal(withOwnedCoreNames(transaction, coreLatest), transaction);
	assert.deepEqual(withOwnedCoreNames({ operations: [{ type: "set", path: ["nodes", "a", "component"], value: "frame" }] }, coreLatest).operations[0].value, "core/frame");
});

test("a Document with bare Core names is repaired: owned names, and the versions held", () => {
	const document = deepFreeze({ nodes: { a: { component: "rect" }, b: { component: "frame" }, c: { component: "core/rect" }, d: { component: "sparkle" } }, edges: {} });
	const after = applyTransaction(document, { operations: repairBareCoreNames(document, coreLatest) });
	assert.deepEqual(Object.fromEntries(Object.entries(after.nodes).map(([id, node]) => [id, node.component])), { a: "core/rect", b: "core/frame", c: "core/rect", d: "sparkle" });
	assert.deepEqual(after.components, { "core/rect": "r1", "core/frame": "f1" });
	assert.deepEqual(repairBareCoreNames(after, coreLatest), []);
});
