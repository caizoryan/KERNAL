// The browser's loader of components by version: each `owner/name` is imported from the URL of the
// version asked for, so a Document keeps evaluating with the version it holds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createVersionedComponents, moduleUrl } from "../app/versioned-components.js";

const V1 = "1".repeat(64);
const V2 = "2".repeat(64);

function setup({ latest = { "core/add": { id: V2, main: "add/add.js" } }, records = {}, broken = [] } = {}) {
	const imported = [];
	const fetched = [];
	const loader = createVersionedComponents({
		fetchJson: async (url) => {
			fetched.push(url);
			if (url === "/api/component-versions") return latest;
			const record = records[url.split("/").at(-1)];
			if (!record) throw new Error(`${url}: 404`);
			return record;
		},
		importModule: async (url) => {
			imported.push(url);
			if (broken.includes(url)) throw new Error("syntax error");
			return { id: "ignored", from: url };
		},
	});
	return { loader, imported, fetched };
}

test("module URLs carry the version id and the file's path, so they never change", () => {
	assert.equal(moduleUrl(V1, "add/add.js"), `/versions/${V1}/components/add/add.js`);
});

test("the latest versions are what a Document can add", async () => {
	const { loader } = setup();
	assert.deepEqual(await loader.latest(), { "core/add": V2 });
});

test("a held version is imported from its own URL, whatever is latest", async () => {
	const { loader, imported } = setup({ records: { [V1]: { id: V1, main: "add/add.js" } } });
	await loader.latest();
	const { components } = await loader.load({ "core/add": V1 });
	assert.deepEqual(imported, [moduleUrl(V1, "add/add.js")]);
	assert.equal(components["core/add"].from, moduleUrl(V1, "add/add.js"));
});

test("a latest version needs no record fetch, and a version loaded twice is imported once", async () => {
	const { loader, imported, fetched } = setup();
	await loader.latest();
	await loader.load({ "core/add": V2 });
	await loader.load({ "core/add": V2 });
	assert.equal(imported.length, 1);
	assert.deepEqual(fetched, ["/api/component-versions"]);
});

test("swapping versions loads the new one beside the old", async () => {
	const { loader, imported } = setup({ records: { [V1]: { id: V1, main: "add/add.js" } } });
	await loader.latest();
	await loader.load({ "core/add": V1 });
	const { components } = await loader.load({ "core/add": V2 });
	assert.equal(imported.length, 2);
	assert.equal(components["core/add"].from, moduleUrl(V2, "add/add.js"));
});

test("a version that fails to load is reported by name and leaves the others", async () => {
	const { loader } = setup({
		latest: { "core/add": { id: V2, main: "add/add.js" }, "core/mul": { id: V1, main: "mul.js" } },
		broken: [moduleUrl(V2, "add/add.js")],
	});
	await loader.latest();
	const { components, failures } = await loader.load({ "core/add": V2, "core/mul": V1 });
	assert.deepEqual(Object.keys(components), ["core/mul"]);
	assert.match(failures["core/add"], /core\/add failed to load: syntax error/);
});

test("a version the server does not know is a failure, not a crash", async () => {
	const { loader } = setup();
	await loader.latest();
	const { components, failures } = await loader.load({ "core/gone": V1 });
	assert.deepEqual(components, {});
	assert.match(failures["core/gone"], /core\/gone failed to load/);
});

test("who made each version is learned without importing any of their code", async () => {
	const { loader, imported } = setup({ records: { [V1]: { id: V1, author: "bob", main: "ribbon.js" } } });
	assert.deepEqual(await loader.makers([V1, "9".repeat(64)]), { [V1]: "bob" }, "a version the server does not know is left out");
	assert.deepEqual(imported, []);
});
