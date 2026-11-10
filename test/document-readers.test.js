import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRoot, createSignal, createComputed } from "../vendor/solid/solid.js";
import { applyTransaction } from "./support/frozen-operations.js";

// Load the browser module against the same vendored Solid runtime, without a DOM or server.
const source = (await readFile(new URL("../app/readers.js", import.meta.url), "utf8"))
	.replace('"solid-js"', JSON.stringify(new URL("../vendor/solid/solid.js", import.meta.url).href))
	.replace('"/core/stable-list.js"', JSON.stringify(new URL("../core/stable-list.js", import.meta.url).href));
const { documentReaders } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);

const initial = () => ({ nodes: { a: { x: 0 }, b: { x: 10 } }, edges: {}, ties: {}, clusters: {} });

test("a drag notifies only the changed node; collection id lists stay stable", () => {
	createRoot((dispose) => {
		const [document, setDocument] = createSignal(initial());
		const read = documentReaders(document);
		const counts = { a: 0, b: 0, ids: 0 };
		createComputed(() => { read.node("a"); counts.a++; });
		createComputed(() => { read.node("b"); counts.b++; });
		createComputed(() => { read.nodeIds(); counts.ids++; });
		const ids = [read.nodeIds(), read.edgeIds(), read.tieIds(), read.clusterIds()];
		for (let x = 1; x <= 50; x++) setDocument(applyTransaction(document(), { operations: [{ type: "set", path: ["nodes", "a", "x"], value: x }] }));
		assert.deepEqual(counts, { a: 51, b: 1, ids: 1 });
		assert.deepEqual([read.nodeIds(), read.edgeIds(), read.tieIds(), read.clusterIds()].map((list, i) => list === ids[i]), [true, true, true, true]);
		dispose();
	});
});

test("readers survive their first caller, observe removal and reinsertion, and stop with the Board", () => {
	const [document, setDocument] = createSignal(initial());
	let read;
	createRoot((disposeBoard) => {
		read = documentReaders(document);
		createRoot((disposeCaller) => { read.node("a"); disposeCaller(); });
		setDocument({ ...document(), nodes: { b: document().nodes.b } });
		assert.equal(read.node("a"), undefined);
		assert.deepEqual(read.nodeIds(), ["b"]);
		const a = { x: 99 };
		setDocument({ ...document(), nodes: { ...document().nodes, a } });
		assert.equal(read.node("a"), a);
		assert.deepEqual(read.nodeIds(), ["b", "a"]);
		disposeBoard();
		setDocument(initial());
		assert.equal(read.node("a"), a, "per-id roots are disposed with their owning Board");
	});
});
