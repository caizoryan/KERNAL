// Merging a Library between a Local server and the cloud (library/library-sync.js), pure: snapshots in, merged snapshot
// and what to write where out. Files merge one by one against the Draft files as of the last sync.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLibraries } from "../library/library-sync.js";

const NOW = Date.UTC(2026, 10, 15, 9, 8, 7);
const rec = (draft, extra = {}) => ({ draft, folders: [], versions: [], taken: null, ...extra });
// Versions a, b, c form a chain; x and y both come from a (siblings); each has a time.
const parents = { b: "a", c: "b", x: "a", y: "a" };
const times = { a: 10, b: 20, c: 30, x: 40, y: 50 };
const descends = async (id, ancestor) => {
	for (let at = id; at; at = parents[at]) if (at === ancestor) return true;
	return false;
};
const merge = (local, cloud, base = {}) => mergeLibraries({ local, cloud, base, now: NOW, descends, timeOf: async (id) => times[id] ?? 0 });
const files = (result, component) => result.merged[component]?.draft;

test("a file changed on one side only takes that side, each way", async () => {
	const base = { "a/x": { "x.js": "1", "y.js": "1" } };
	const fromLocal = await merge({ "a/x": rec({ "x.js": "2", "y.js": "1" }) }, { "a/x": rec({ "x.js": "1", "y.js": "1" }) }, base);
	assert.deepEqual(files(fromLocal, "a/x"), { "x.js": "2", "y.js": "1" });
	assert.deepEqual(fromLocal.changed, { local: [], cloud: ["a/x"] });
	assert.deepEqual(fromLocal.conflicts, []);
	const fromCloud = await merge({ "a/x": rec({ "x.js": "1", "y.js": "1" }) }, { "a/x": rec({ "x.js": "1", "y.js": "3" }) }, base);
	assert.deepEqual(files(fromCloud, "a/x"), { "x.js": "1", "y.js": "3" });
	assert.deepEqual(fromCloud.changed, { local: ["a/x"], cloud: [] });
});

test("different files changed on each side both survive, with no conflict", async () => {
	const base = { "a/x": { "x.js": "1", "y.js": "1" } };
	const result = await merge({ "a/x": rec({ "x.js": "L", "y.js": "1" }) }, { "a/x": rec({ "x.js": "1", "y.js": "C" }) }, base);
	assert.deepEqual(files(result, "a/x"), { "x.js": "L", "y.js": "C" });
	assert.deepEqual(result.changed, { local: ["a/x"], cloud: ["a/x"] });
	assert.deepEqual(result.conflicts, []);
});

test("both sides making the same change is no change and no conflict", async () => {
	const base = { "a/x": { "x.js": "1" } };
	const side = { "a/x": rec({ "x.js": "2", "new.js": "n" }) };
	const result = await merge(side, structuredClone(side), base);
	assert.deepEqual(files(result, "a/x"), { "x.js": "2", "new.js": "n" });
	assert.deepEqual(result.changed, { local: [], cloud: [] });
	assert.deepEqual(result.conflicts, []);
});

test("a file changed on both sides keeps the cloud's and saves the local one beside it", async () => {
	const base = { "a/ribbon": { "ribbon.js": "1", "lib/helper.js": "1" } };
	const result = await merge(
		{ "a/ribbon": rec({ "ribbon.js": "local text", "lib/helper.js": "local helper" }) },
		{ "a/ribbon": rec({ "ribbon.js": "cloud text", "lib/helper.js": "1" }) },
		base
	);
	assert.deepEqual(files(result, "a/ribbon"), {
		"ribbon.js": "cloud text",
		"ribbon.conflict-local-20261115-090807.js": "local text",
		"lib/helper.js": "local helper",
	});
	assert.deepEqual(result.conflicts, [{ component: "a/ribbon", path: "ribbon.js", copy: "ribbon.conflict-local-20261115-090807.js" }]);
	assert.deepEqual(result.changed, { local: ["a/ribbon"], cloud: ["a/ribbon"] });
});

test("a conflict copy sits in the file's folder, fits the path rules, and is kept clear of names in use", async () => {
	const base = { "a/x": { "deep/er/Makefile": "1", ".hidden": "1", "deep/er/n.v2.js": "1" } };
	const side = (text, extra = {}) => ({ "a/x": rec({ "deep/er/Makefile": text, ".hidden": text, "deep/er/n.v2.js": text, ...extra }) });
	const result = await merge(side("L"), side("C", { "deep/er/n.v2.conflict-local-20261115-090807.js": "taken" }), base);
	const copies = result.conflicts.map((conflict) => conflict.copy).sort();
	assert.deepEqual(copies, [".hidden.conflict-local-20261115-090807", "deep/er/Makefile.conflict-local-20261115-090807", "deep/er/n.v2.conflict-local-20261115-090807-2.js"]);
	for (const copy of copies) for (const segment of copy.split("/")) assert.match(segment, /^[A-Za-z0-9._@-]+$/);
	assert.equal(files(result, "a/x")["deep/er/n.v2.conflict-local-20261115-090807.js"], "taken");
});

test("deleted on one side and changed on the other keeps the change, without a copy", async () => {
	const base = { "a/x": { "x.js": "1", "y.js": "1" } };
	const deletedLocally = await merge({ "a/x": rec({ "y.js": "1" }) }, { "a/x": rec({ "x.js": "edited", "y.js": "1" }) }, base);
	assert.deepEqual(files(deletedLocally, "a/x"), { "x.js": "edited", "y.js": "1" });
	assert.deepEqual(deletedLocally.conflicts, []);
	const deletedInCloud = await merge({ "a/x": rec({ "x.js": "edited", "y.js": "1" }) }, { "a/x": rec({ "y.js": "1" }) }, base);
	assert.deepEqual(files(deletedInCloud, "a/x"), { "x.js": "edited", "y.js": "1" });
	assert.deepEqual(deletedInCloud.changed, { local: [], cloud: ["a/x"] });
	// Deleted on one side and untouched on the other is just deleted.
	const gone = await merge({ "a/x": rec({ "y.js": "1" }) }, { "a/x": rec({ "x.js": "1", "y.js": "1" }) }, base);
	assert.deepEqual(files(gone, "a/x"), { "y.js": "1" });
	assert.deepEqual(gone.changed, { local: [], cloud: ["a/x"] });
});

test("a component removed on one side is removed on the other if that side did not change it", async () => {
	const base = { "a/x": { "x.js": "1" } };
	const removedHere = await merge({}, { "a/x": rec({ "x.js": "1" }) }, base);
	assert.deepEqual(removedHere.merged, {});
	assert.deepEqual(removedHere.changed, { local: [], cloud: ["a/x"] });
	assert.deepEqual(removedHere.base, {});
	const removedThere = await merge({ "a/x": rec({ "x.js": "1" }) }, {}, base);
	assert.deepEqual(removedThere.changed, { local: ["a/x"], cloud: [] });
	// ...but a file changed on the surviving side keeps it (delete against edit).
	const edited = await merge({}, { "a/x": rec({ "x.js": "edited" }) }, base);
	assert.deepEqual(files(edited, "a/x"), { "x.js": "edited" });
	assert.deepEqual(edited.changed, { local: ["a/x"], cloud: [] });
});

test("a component made on either side reaches the other, and a first sync of different texts keeps both", async () => {
	const made = await merge({ "a/new": rec({ "new.js": "n" }, { folders: ["empty"] }) }, { "a/other": rec({ "other.js": "o" }) });
	assert.deepEqual(Object.keys(made.merged).sort(), ["a/new", "a/other"]);
	assert.deepEqual(made.merged["a/new"].folders, ["empty"]);
	assert.deepEqual(made.changed, { local: ["a/other"], cloud: ["a/new"] });
	assert.deepEqual(made.base, { "a/new": { "new.js": "n" }, "a/other": { "other.js": "o" } });
	// A component still without files, made here, is not lost.
	const empty = await merge({ "a/bare": rec({}, { folders: ["f"] }) }, {});
	assert.deepEqual(Object.keys(empty.merged), ["a/bare"]);
	assert.deepEqual(empty.changed, { local: [], cloud: ["a/bare"] });
	// Made on both sides with no base: same text merges, different text is a conflict.
	const both = await merge({ "a/x": rec({ "x.js": "L", "same.js": "s" }) }, { "a/x": rec({ "x.js": "C", "same.js": "s" }) });
	assert.equal(files(both, "a/x")["x.js"], "C");
	assert.equal(files(both, "a/x")["x.conflict-local-20261115-090807.js"], "L");
	assert.equal(both.conflicts.length, 1);
});

test("folders are the union, minus any that is now a file", async () => {
	const result = await merge(
		{ "a/x": rec({ "x.js": "1" }, { folders: ["media", "tmp"] }) },
		{ "a/x": rec({ "x.js": "1", tmp: "now a file" }, { folders: ["old"] }) },
		{ "a/x": { "x.js": "1" } }
	);
	assert.deepEqual(result.merged["a/x"].folders, ["media", "old"]);
	assert.equal(files(result, "a/x").tmp, "now a file");
});

test("versions are the union, oldest first", async () => {
	const result = await merge({ "a/x": rec({ "x.js": "1" }, { versions: ["b", "a"], taken: "b" }) }, { "a/x": rec({ "x.js": "1" }, { versions: ["a", "x"], taken: "a" }) }, { "a/x": { "x.js": "1" } });
	assert.deepEqual(result.merged["a/x"].versions, ["a", "b", "x"]);
	assert.deepEqual(result.changed, { local: ["a/x"], cloud: ["a/x"] });
});

test("taken is the one that descends from the other, else the newer", async () => {
	const taken = async (local, cloud) => {
		const side = (id) => ({ "a/x": rec({ "x.js": "1" }, { versions: id ? [id] : [], taken: id }) });
		return (await merge(side(local), side(cloud), { "a/x": { "x.js": "1" } })).merged["a/x"].taken;
	};
	assert.equal(await taken("c", "a"), "c");
	assert.equal(await taken("a", "c"), "c");
	assert.equal(await taken("b", "b"), "b");
	assert.equal(await taken(null, "a"), "a");
	assert.equal(await taken("a", null), "a");
	assert.equal(await taken(null, null), null);
	assert.equal(await taken("x", "y"), "y", "siblings: the newer");
	assert.equal(await taken("y", "x"), "y");
});

test("merging the result again, with its base, changes nothing", async () => {
	const base = { "a/x": { "x.js": "1", "y.js": "1" }, "a/gone": { "g.js": "1" } };
	const first = await merge(
		{ "a/x": rec({ "x.js": "L", "y.js": "1" }, { versions: ["a"], taken: "a" }), "a/mine": rec({ "m.js": "m" }) },
		{ "a/x": rec({ "x.js": "C", "y.js": "C" }, { versions: ["b"], taken: "b" }), "a/gone": rec({ "g.js": "edited" }) },
		base
	);
	assert.equal(first.conflicts.length, 1);
	const again = await merge(first.merged, structuredClone(first.merged), first.base);
	assert.deepEqual(again.merged, first.merged);
	assert.deepEqual(again.changed, { local: [], cloud: [] });
	assert.deepEqual(again.conflicts, []);
	assert.deepEqual(again.base, first.base);
});
