import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVersions, versionIdOf } from "../../server/versions.js";
import { zip } from "../../server/zip.js";
import { buildCoreBundle } from "../../scripts/core-manifest.js";
import { memoryBucket } from "../support/memory-bucket.js";

const manifest = { schema: {}, inputs: {}, outputs: { value: { kind: "number" } }, handles: false, time: false };
const sha = (text) => createHash("sha256").update(text).digest("hex");

test("a version id is the hash of its name and its sorted paths and file hashes, whatever the order or the parent", async () => {
	const expected = sha(JSON.stringify(["ann/x", [["a.js", sha("one")], ["b/c.svg", sha("two")]]]));
	assert.equal(await versionIdOf("ann/x", { "a.js": "one", "b/c.svg": "two" }), expected);
	assert.equal(await versionIdOf("ann/x", { "b/c.svg": "two", "a.js": new TextEncoder().encode("one") }), expected);
	assert.notEqual(await versionIdOf("ann/y", { "a.js": "one", "b/c.svg": "two" }), expected);
	assert.notEqual(await versionIdOf("ann/x", { "a.js": "one", "b/d.svg": "two" }), expected);
	assert.notEqual(await versionIdOf("ann/x", { "a.js": "one", "b/c.svg": "twp" }), expected);

	const files = { "x.js": "export {}" };
	const [one, other] = [createVersions(memoryBucket()), createVersions(memoryBucket())];
	const first = await one.publish({ name: "ann/x", files, manifest });
	assert.equal((await other.publish({ name: "ann/x", files, manifest, parent: first.id })).id, first.id, "the same files as the same component, on another server");
});

test("publishing another Account's files under your own name makes your own version, not theirs", async () => {
	const versions = createVersions(memoryBucket());
	const files = { "x.js": "export const outputs = {};" };
	const alice = await versions.publish({ name: "alice/x", files, manifest });
	const bob = await versions.publish({ name: "bob/x", files, manifest: { ...manifest, time: true } });
	assert.notEqual(bob.id, alice.id);
	assert.equal(bob.name, "bob/x");
	assert.equal(bob.manifest.time, true);
	assert.equal((await versions.get(alice.id)).name, "alice/x");
});

test("publishing stores each file once, keeps the first record, and refuses bad input", async () => {
	const bucket = memoryBucket();
	const versions = createVersions(bucket);
	const first = await versions.publish({ name: "ann/x", files: { "x.js": "a", "x.svg": "b" }, manifest });
	assert.deepEqual(first.manifest, manifest);
	assert.equal(new TextDecoder().decode(await versions.file(first.id, "x.svg")), "b");
	assert.equal(await versions.file(first.id, "nope.js"), null);
	assert.equal(await versions.file(first.id, "constructor"), null);
	const puts = bucket.puts;
	assert.deepEqual(await versions.publish({ name: "ann/x", files: { "x.js": "a", "x.svg": "b" }, manifest }), first);
	assert.equal(bucket.puts, puts);

	const png = new Uint8Array([0x89, 0x50, 0xff, 0x00, 0xfe]);
	const withImage = await versions.publish({ name: "ann/img", files: { "img.js": "a", "img.png": png }, manifest });
	assert.deepEqual([...(await versions.file(withImage.id, "img.png"))], [...png]);

	const next = await versions.publish({ name: "ann/x", files: { "x.js": "a2", "x.svg": "b" }, manifest, parent: first.id });
	const last = await versions.publish({ name: "ann/x", files: { "x.js": "a3" }, manifest, parent: next.id });
	assert.deepEqual((await versions.descendants(first.id)).map((record) => record.id), [next.id, last.id]);

	const bad = (change) => versions.publish({ name: "ann/x", files: { "x.js": "a" }, manifest, ...change });
	await assert.rejects(bad({ name: "ann" }), /owner\/name/);
	await assert.rejects(bad({ files: {} }), /at least one file/);
	await assert.rejects(bad({ files: { "../x.js": "a" } }), /bad file path/);
	await assert.rejects(bad({ files: { "x.js": 1 } }), /not text or bytes/);
	await assert.rejects(bad({ files: { "x.js": "é".repeat(600_000) } }), /too large/, "size counts bytes");
	await assert.rejects(bad({ files: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`f${i}.js`, "a"])) }), /at most/);
	await assert.rejects(bad({ manifest: { ...manifest, schema: { big: "x".repeat(70_000) } } }), /too large/);
	await assert.rejects(bad({ manifest: { ...manifest, time: "no" } }), /manifest\.time/);
	await assert.rejects(bad({ parent: "nope" }), /parent/);
});

test("Core publishes from the files and manifests the build script read, with the same ids on every server", async () => {
	const bundle = await buildCoreBundle(new URL("../fixtures/core", import.meta.url).pathname);
	assert.deepEqual(Object.keys(bundle), ["core/clamp", "core/ping"]);
	assert.deepEqual(bundle["core/ping"].manifest, { schema: {}, inputs: {}, outputs: { value: { kind: "number" } }, handles: true, time: true });
	assert.deepEqual(Object.keys(bundle["core/ping"].files), ["ping.js", "ping.svg"]);

	const [local, cloud] = [memoryBucket(), memoryBucket()];
	const ids = await createVersions(local).publishCore(bundle);
	assert.deepEqual(await createVersions(cloud).publishCore(bundle), ids);
	assert.equal(ids["core/clamp"], await versionIdOf("core/clamp", bundle["core/clamp"].files));

	const puts = local.puts;
	assert.deepEqual(await createVersions(local).publishCore(bundle), ids);
	assert.equal(local.puts, puts, "an unchanged Core writes nothing");

	const edited = { ...bundle, "core/clamp": { ...bundle["core/clamp"], files: { "clamp.js": "export const outputs = {};" } } };
	const store = createVersions(local);
	const updated = await store.publishCore(edited);
	assert.notEqual(updated["core/clamp"], ids["core/clamp"]);
	assert.equal(updated["core/ping"], ids["core/ping"]);
	assert.equal((await store.get(updated["core/clamp"])).parent, ids["core/clamp"]);
	assert.deepEqual(await store.coreHeads(), updated);
});

test("Core cannot be poisoned by pre-publishing its files under another name, and overlapping publishes agree", async () => {
	const bundle = await buildCoreBundle(new URL("../fixtures/core", import.meta.url).pathname);
	const bucket = memoryBucket();
	const versions = createVersions(bucket);
	const squat = await versions.publish({ name: "mallory/clamp", files: bundle["core/clamp"].files, manifest: { ...bundle["core/clamp"].manifest, time: true } });
	const ids = await versions.publishCore(bundle);
	assert.notEqual(ids["core/clamp"], squat.id);
	assert.equal((await versions.get(ids["core/clamp"])).name, "core/clamp");
	assert.equal((await versions.get(ids["core/clamp"])).manifest.time, false);

	const other = memoryBucket();
	const [a, b] = await Promise.all([createVersions(other).publishCore(bundle), createVersions(other).publishCore(bundle)]);
	assert.deepEqual(a, b);
	assert.deepEqual(await createVersions(other).coreHeads(), a);
});

test("zip makes an archive a person's unzip reads", () => {
	const dir = mkdtempSync(join(tmpdir(), "lp-zip-"));
	const file = join(dir, "a.zip");
	writeFileSync(file, zip({ "ribbon.js": "export const x = 1;\n", "icons/ribbon.svg": "<svg/>" }));
	assert.equal(execFileSync("unzip", ["-p", file, "ribbon.js"], { encoding: "utf8" }), "export const x = 1;\n");
	assert.equal(execFileSync("unzip", ["-p", file, "icons/ribbon.svg"], { encoding: "utf8" }), "<svg/>");
	execFileSync("unzip", ["-tq", file]);
});
