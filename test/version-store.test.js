// The Component version store (seam): immutable versions of a component's files, kept once by
// content hash over a blob store (R2 in the Worker), and Core published into it from the repo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createVersionStore, coreHashes } from "../library/version-store.js";
import { createMemoryBlobs } from "../library/memory-blobs.js";

const setup = () => {
	const blobs = createMemoryBlobs();
	return { blobs, store: createVersionStore({ blobs, now: () => 1000 }) };
};
const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const fileKeys = (blobs) => blobs.keys().filter((key) => key.startsWith("files/"));

test("a version records the component, its parent, who made it, when, and its files", async () => {
	const { store } = setup();
	const first = await store.makeVersion({ component: "core/add", parent: null, author: "core", files: { "add.js": "A", "add.svg": "S" } });
	assert.match(first.id, /^[0-9a-f]{64}$/);
	assert.equal(first.parent, null);
	assert.equal(first.time, 1000);
	assert.deepEqual(Object.keys(first.files), ["add.js", "add.svg"]);
	const second = await store.makeVersion({ component: "core/add", parent: first.id, author: "core", files: { "add.js": "A2", "add.svg": "S" } });
	assert.notEqual(second.id, first.id);
	assert.equal(second.parent, first.id);
	assert.deepEqual(await store.version(first.id), first, "an earlier version never changes");
	assert.equal(await store.file(first.id, "add.js"), "A");
	assert.equal(await store.file(second.id, "add.js"), "A2");
	assert.equal(await store.file(first.id, "nope.js"), null);
	assert.equal(await store.version("0".repeat(64)), null);
});

test("the same file content is stored once, however many versions and components hold it", async () => {
	const { store, blobs } = setup();
	const a = await store.makeVersion({ component: "core/a", parent: null, author: "core", files: { "a.js": "same", "a.svg": "icon" } });
	await store.makeVersion({ component: "core/a", parent: a.id, author: "core", files: { "a.js": "changed", "a.svg": "icon" } });
	await store.makeVersion({ component: "alice/b", parent: null, author: "alice", files: { "b.js": "same" } });
	assert.equal(fileKeys(blobs).length, 3, "same, icon and changed");
});

test("making the same version again returns the one that is there", async () => {
	const { store } = setup();
	const details = { component: "core/add", parent: null, author: "core", files: { "add.js": "A" } };
	const first = await store.makeVersion(details);
	assert.deepEqual(await store.makeVersion(details), first);
});

const bundle = (files) => files;

test("publishing Core makes a version per component, whose parent is the previous one when the files changed", async () => {
	const { store } = setup();
	const first = await store.publishCore(bundle({ add: { "add/add.js": "A", "add/add.svg": "S" }, mul: { "mul.js": "M" } }));
	assert.deepEqual(Object.keys(first).sort(), ["core/add", "core/mul"]);
	assert.equal((await store.version(first["core/add"])).parent, null);
	assert.equal((await store.version(first["core/add"])).author, "core");

	const second = await store.publishCore(bundle({ add: { "add/add.js": "A changed", "add/add.svg": "S" }, mul: { "mul.js": "M" } }));
	assert.notEqual(second["core/add"], first["core/add"]);
	assert.equal((await store.version(second["core/add"])).parent, first["core/add"]);
	assert.equal(second["core/mul"], first["core/mul"], "an unchanged component makes no version");
});

test("publishing the same Core again changes nothing, and a component brought back is its old version again", async () => {
	const { store, blobs } = setup();
	const files = { add: { "add.js": "A" } };
	const first = await store.publishCore(files);
	const keys = blobs.keys().length;
	assert.deepEqual(await store.publishCore(files), first);
	assert.equal(blobs.keys().length, keys, "nothing new was stored");
	const changed = await store.publishCore({ add: { "add.js": "B" } });
	assert.equal((await store.version(changed["core/add"])).parent, first["core/add"]);
	const back = await store.publishCore(files);
	assert.equal(back["core/add"], first["core/add"], "a Core version's id is of its files, so the same files are the same version");
});

test("two servers that published Core through different histories give the same files the same id (ADR 0036)", async () => {
	const cloud = setup().store;
	const local = setup().store;
	await local.publishCore({ add: { "add.js": "draft 1" } });
	await local.publishCore({ add: { "add.js": "draft 2" } });
	const here = await local.publishCore({ add: { "add.js": "A" } });
	const there = await cloud.publishCore({ add: { "add.js": "A" } });
	assert.equal(here["core/add"], there["core/add"]);
	assert.notEqual((await local.version(here["core/add"])).parent, null, "each keeps its own parent");
	assert.equal((await cloud.version(there["core/add"])).parent, null);
});

test("a Core version is found by its files, among those this store published", async () => {
	const { store, blobs } = setup();
	const first = await store.publishCore({ add: { "add.js": "A" }, mul: { "mul.js": "M" } });
	const second = await store.publishCore({ add: { "add.js": "B" }, mul: { "mul.js": "M" } });
	const hashesOf = async (id) => (await store.version(id)).files;
	assert.equal(await store.coreVersionWith("core/add", await hashesOf(first["core/add"])), first["core/add"]);
	assert.equal(await store.coreVersionWith("core/add", await hashesOf(second["core/add"])), second["core/add"]);
	assert.equal(await store.coreVersionWith("core/mul", await hashesOf(first["core/add"])), null, "another component's files");
	assert.equal(await store.coreVersionWith("core/add", { "add.js": "0".repeat(64) }), null);
	const made = await store.makeVersion({ component: "ada/add", parent: null, author: "ada", files: { "add.js": "A" } });
	assert.equal(await store.coreVersionWith("ada/add", made.files), null, "only Core");
	// Versions published before the files were indexed are found by walking back from the newest.
	const older = createMemoryBlobs();
	for (const key of blobs.keys().filter((key) => !key.startsWith("core-files/"))) await older.put(key, await blobs.get(key));
	const fresh = createVersionStore({ blobs: older });
	assert.equal(await fresh.coreVersionWith("core/add", await hashesOf(first["core/add"])), first["core/add"]);
});

test("a Core version made before ADR 0036, its parent in its id, is still brought over", async () => {
	const files = { "add.js": "A" };
	const hashes = { "add.js": await sha256("A") };
	const parent = "a".repeat(64);
	const id = await sha256(JSON.stringify(["core/add", parent, "core", hashes]));
	const record = { id, component: "core/add", parent, author: "core", time: 5, files: hashes };
	const { store } = setup();
	assert.deepEqual(await store.importVersion(record, files), record);
	const ada = { ...record, author: "ada", id: await sha256(JSON.stringify(["ada", "core/add", hashes])) };
	await assert.rejects(setup().store.importVersion(ada, files), /does not match/, "only Core's id may leave out the parent");
});

test("the repo's own components publish as Core, each version holding its folder", async () => {
	const { store } = setup();
	const { readCoreFiles } = await import("../scripts/component-files.js");
	const core = await readCoreFiles(new URL("../components/", import.meta.url).pathname);
	const latest = await store.publishCore(core);
	assert.ok(latest["core/add"]);
	const add = await store.version(latest["core/add"]);
	assert.deepEqual(Object.keys(add.files).sort(), ["add/add.js", "add/add.svg", "add/arithmetic-display.js"]);
	assert.equal(await store.file(latest["core/add"], "add/add.js"), await readFile(new URL("../components/add/add.js", import.meta.url), "utf8"));
	assert.deepEqual(Object.keys((await store.version(latest["core/clamp"])).files), ["clamp.js"]);
	assert.equal(latest["core/preview"], undefined, "a folder of shared helpers is not a component");
});

// A version and a file are immutable, so a second read of either costs no blob get.
const counting = () => {
	const blobs = createMemoryBlobs();
	const gets = [];
	return { gets, blobs: { ...blobs, get: async (key) => (gets.push(key), blobs.get(key)), put: blobs.put, keys: blobs.keys } };
};

test("a version record and a file are read from the blob store once, then remembered", async () => {
	const { gets, blobs } = counting();
	const writer = createVersionStore({ blobs, now: () => 1000 });
	const made = await writer.makeVersion({ component: "core/add", parent: null, author: "core", files: { "add.js": "A" } });
	const reader = createVersionStore({ blobs, now: () => 1000 }); // another isolate: nothing remembered yet
	gets.length = 0;
	assert.deepEqual(await reader.version(made.id), made);
	assert.equal(await reader.file(made.id, "add.js"), "A");
	assert.equal(gets.length, 2, "one for the record, one for the file");
	for (let again = 0; again < 5; again++) {
		await reader.version(made.id);
		assert.equal(await reader.file(made.id, "add.js"), "A");
	}
	assert.equal(gets.length, 2, "repeat reads do no blob get");
});

test("a version that is not there yet is not remembered as missing", async () => {
	const { blobs } = counting();
	const reader = createVersionStore({ blobs, now: () => 1000 });
	const writer = createVersionStore({ blobs, now: () => 1000 });
	const made = await writer.makeVersion({ component: "core/add", parent: null, author: "core", files: { "add.js": "A" } });
	const other = createMemoryBlobs();
	const early = createVersionStore({ blobs: { get: (key) => other.get(key), put: (key, text) => other.put(key, text) } });
	assert.equal(await early.version(made.id), null);
	await other.put(`versions/${made.id}`, JSON.stringify(made));
	assert.deepEqual(await early.version(made.id), made, "found once it is there");
	assert.deepEqual(await reader.version(made.id), made);
});

test("publishCore given the hashes made at build time reads only heads/core when nothing changed", async () => {
	const { gets, blobs } = counting();
	const store = createVersionStore({ blobs, now: () => 1000 });
	const core = { add: { "add/add.js": "A" }, clamp: { "clamp.js": "C" } };
	const known = await coreHashes(core);
	const latest = await store.publishCore(core, known);
	gets.length = 0;
	assert.deepEqual(await store.publishCore(core, known), latest);
	assert.deepEqual(gets, ["heads/core"]);
	assert.deepEqual(await createVersionStore({ blobs, now: () => 1000 }).publishCore(core), latest, "hashing it here gives the same bundle");
});

test("a publish that stopped part-way is resumed: the components already made are not made again", async () => {
	const blobs = createMemoryBlobs();
	let failAfter = 3;
	const flaky = { ...blobs, put: async (key, text) => { if (key.startsWith("versions/") && failAfter-- <= 0) throw new Error("CPU limit"); return blobs.put(key, text); } };
	const core = { a: { "a.js": "A" }, b: { "b.js": "B" }, c: { "c.js": "C" }, d: { "d.js": "D" }, e: { "e.js": "E" } };
	await assert.rejects(createVersionStore({ blobs: flaky, now: () => 1000 }).publishCore(core), /CPU limit/);
	assert.equal(blobs.keys().filter((key) => key.startsWith("heads/core/")).length, 3, "three heads written before it stopped");
	assert.equal(await blobs.get("heads/core"), null);
	const versionsBefore = blobs.keys().filter((key) => key.startsWith("versions/")).length;
	const latest = await createVersionStore({ blobs, now: () => 1000 }).publishCore(core);
	assert.equal(Object.keys(latest).length, 5);
	assert.equal(blobs.keys().filter((key) => key.startsWith("versions/")).length, versionsBefore + 2, "only the missing two were made");
});
