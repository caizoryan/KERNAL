// The Library (seam): an Account's components as Drafts and versions, through the file commands
// and "take" / reload. In-memory storage and version store handed in; nothing else is touched.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createLibrary } from "../library/library.js";
import { createVersionStore } from "../library/version-store.js";
import { createMemoryBlobs } from "../library/memory-blobs.js";
import { deepFreeze as freeze } from "./support/freeze.js";

async function setup() {
	const versions = createVersionStore({ blobs: createMemoryBlobs(), now: () => 1000 });
	const latest = await versions.publishCore({ add: { "add/add.js": "export default 'add'", "add/add.svg": "<svg/>" }, clamp: { "clamp.js": "export default 'clamp'" } });
	const storage = createMemoryBlobs();
	const open = (account = "aaryan") => createLibrary({ account, storage, versions, core: async () => latest });
	return { versions, latest, storage, open, library: open() };
}
const names = (entries) => entries.map((entry) => entry.path);

test("a new Account's Library lists Core", async () => {
	const { library } = await setup();
	assert.deepEqual(await library.ls(""), [
		{ path: "core", type: "folder" },
	]);
	assert.deepEqual(names(await library.ls("core")), ["core/add", "core/clamp"]);
	assert.deepEqual(names(await library.ls("core/add")), ["core/add/add.js", "core/add/add.svg"]);
	assert.equal(await library.read("core/add/add.js"), "export default 'add'");
	// A single-file component reads under its own folder too.
	assert.equal(await library.read("core/clamp/clamp.js"), "export default 'clamp'");
});

test("Core is read-only in every Library", async () => {
	const { library } = await setup();
	await assert.rejects(library.write("core/add/add.js", "x"), /read-only/);
	await assert.rejects(library.rm("core/add/add.svg"), /read-only/);
	await assert.rejects(library.mkdir("core/add/more"), /read-only/);
	await assert.rejects(library.write("core/new/new.js", "x"), /read-only/);
});

test("write makes a component in the Account's own name and read gives it back", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	await library.write("aaryan/ribbon/ribbon.svg", "<svg/>");
	assert.equal(await library.read("aaryan/ribbon/ribbon.js"), "R");
	assert.deepEqual(names(await library.ls("")), ["aaryan", "core"].map((p) => p));
	assert.deepEqual(names(await library.ls("aaryan")), ["aaryan/ribbon"]);
	assert.deepEqual(names(await library.ls("aaryan/ribbon")), ["aaryan/ribbon/ribbon.js", "aaryan/ribbon/ribbon.svg"]);
	await assert.rejects(library.read("aaryan/ribbon/nope.js"), /no such file/);
});

test("a component cannot be made under someone else's name", async () => {
	const { library } = await setup();
	await assert.rejects(library.write("alice/ribbon/ribbon.js", "R"), /own/);
});

test("paths are checked", async () => {
	const { library } = await setup();
	for (const path of ["aaryan", "aaryan/ribbon/../x.js", "aaryan//ribbon/x.js", "aaryan/ri bbon/x.js", "/aaryan/ribbon/x.js"]) {
		await assert.rejects(library.write(path, "x"), /path/, path);
	}
});

test("folders: make folder, list, and files inside", async () => {
	const { library } = await setup();
	await library.mkdir("aaryan/ribbon/shaders");
	assert.deepEqual(await library.ls("aaryan/ribbon"), [{ path: "aaryan/ribbon/shaders", type: "folder" }]);
	await library.write("aaryan/ribbon/shaders/a.glsl", "A");
	await library.write("aaryan/ribbon/ribbon.js", "R");
	assert.deepEqual(await library.ls("aaryan/ribbon"), [
		{ path: "aaryan/ribbon/ribbon.js", type: "file" },
		{ path: "aaryan/ribbon/shaders", type: "folder" },
	]);
	await assert.rejects(library.write("aaryan/ribbon/shaders", "x"), /folder/);
	await assert.rejects(library.write("aaryan/ribbon/ribbon.js/inside", "x"), /file/);
});

test("find matches paths by glob, or by part of a path", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	await library.write("aaryan/ribbon/lib/util.js", "U");
	assert.deepEqual(await library.find("aaryan/**/*.js"), ["aaryan/ribbon/lib/util.js", "aaryan/ribbon/ribbon.js"]);
	assert.deepEqual(await library.find("util"), ["aaryan/ribbon/lib/util.js"]);
	assert.deepEqual(await library.find("*.svg", { path: "core" }), ["core/add/add.svg"]);
});

test("copy and move work within and across components; a component is not renamed by move", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	await library.write("aaryan/ribbon/lib/util.js", "U");
	await library.cp("aaryan/ribbon/ribbon.js", "aaryan/ribbon/copy.js");
	assert.equal(await library.read("aaryan/ribbon/copy.js"), "R");
	await library.mv("aaryan/ribbon/lib", "aaryan/ribbon/helpers");
	assert.equal(await library.read("aaryan/ribbon/helpers/util.js"), "U");
	await assert.rejects(library.read("aaryan/ribbon/lib/util.js"), /no such file/);
	// Copying a whole Core component makes a new component of one's own.
	await library.cp("core/add", "aaryan/plus");
	assert.deepEqual(names(await library.ls("aaryan/plus")), ["aaryan/plus/add.js", "aaryan/plus/add.svg"]);
	await assert.rejects(library.mv("aaryan/plus", "aaryan/plus2"), /new component/);
	await assert.rejects(library.mv("core/add/add.js", "aaryan/plus/x.js"), /read-only/);
});

test("remove deletes a file, a folder, or a whole component from the Library", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	await library.write("aaryan/ribbon/lib/util.js", "U");
	await library.rm("aaryan/ribbon/lib");
	assert.deepEqual(names(await library.ls("aaryan/ribbon")), ["aaryan/ribbon/ribbon.js"]);
	await library.rm("aaryan/ribbon");
	assert.deepEqual(names(await library.ls("")), ["core"]);
	await assert.rejects(library.rm("aaryan/ribbon/ribbon.js"), /no such/);
});

test("earlier versions are read-only and readable by id; the Draft stays writable", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "ONE");
	const { version } = await library.take("aaryan/ribbon");
	await library.write("aaryan/ribbon/ribbon.js", "TWO");
	const at = `aaryan/ribbon@${version}`;
	assert.equal(await library.read(`${at}/ribbon.js`), "ONE");
	assert.equal(await library.read("aaryan/ribbon/ribbon.js"), "TWO");
	assert.deepEqual(names(await library.ls(at)), [`${at}/ribbon.js`]);
	await assert.rejects(library.write(`${at}/ribbon.js`, "x"), /read-only/);
	await assert.rejects(library.rm(`${at}/ribbon.js`), /read-only/);
	await assert.rejects(library.mkdir(`${at}/f`), /read-only/);
	await assert.rejects(library.cp("aaryan/ribbon/ribbon.js", `${at}/new.js`), /read-only/);
	// Copying out of a version is how an agent recovers an earlier state.
	await library.cp(`${at}/ribbon.js`, "aaryan/ribbon/ribbon.js");
	assert.equal(await library.read("aaryan/ribbon/ribbon.js"), "ONE");
	await assert.rejects(library.read(`aaryan/ribbon@${"0".repeat(64)}/ribbon.js`), /unknown version/);
});

test("several writes then take make exactly one version; an unchanged Draft makes none", async () => {
	const { library, versions } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "A");
	await library.write("aaryan/ribbon/ribbon.js", "B");
	await library.write("aaryan/ribbon/ribbon.svg", "<svg/>");
	const first = await library.take("aaryan/ribbon");
	assert.equal(first.made, true);
	const record = await versions.version(first.version);
	assert.equal(record.component, "aaryan/ribbon");
	assert.equal(record.author, "aaryan");
	assert.equal(record.parent, null);
	assert.deepEqual(Object.keys(record.files), ["ribbon/ribbon.js", "ribbon/ribbon.svg"], "a folder component, laid out as components/ is");

	const again = await library.take("aaryan/ribbon");
	assert.deepEqual(again, { version: first.version, made: false });

	await library.write("aaryan/ribbon/ribbon.js", "C");
	await library.write("aaryan/ribbon/ribbon.js", "D");
	const second = await library.take("aaryan/ribbon");
	assert.equal(second.made, true);
	assert.equal((await versions.version(second.version)).parent, first.version);
	assert.deepEqual((await library.versions("aaryan/ribbon")).map((v) => v.id), [first.version, second.version]);

	// Writing the text back that the version already has is not a change.
	await library.write("aaryan/ribbon/ribbon.js", "D");
	assert.equal((await library.take("aaryan/ribbon")).made, false);
});

test("a component of one file is a single-file version", async () => {
	const { library, versions } = await setup();
	await library.write("aaryan/tiny/tiny.js", "T");
	const { version } = await library.take("aaryan/tiny");
	assert.deepEqual(Object.keys((await versions.version(version)).files), ["tiny.js"]);
	assert.equal(await library.read(`aaryan/tiny@${version}/tiny.js`), "T");
});

test("take refuses an empty Draft and Core", async () => {
	const { library } = await setup();
	await library.mkdir("aaryan/empty/f");
	await assert.rejects(library.take("aaryan/empty"), /no files/);
	await assert.rejects(library.take("aaryan/missing"), /no such component/);
	assert.deepEqual(await library.take("core/add"), { version: (await library.versions("core/add"))[0].id, made: false });
});

test("a Library keeps its Drafts and versions across reopening, and Accounts' Libraries are apart", async () => {
	const { storage, versions, latest } = await setup();
	const one = createLibrary({ account: "aaryan", storage, versions, core: async () => latest });
	await one.write("aaryan/ribbon/ribbon.js", "R");
	const { version } = await one.take("aaryan/ribbon");
	const reopened = createLibrary({ account: "aaryan", storage, versions, core: async () => latest });
	assert.equal(await reopened.read("aaryan/ribbon/ribbon.js"), "R");
	assert.deepEqual((await reopened.versions("aaryan/ribbon")).map((v) => v.id), [version]);
	const other = createLibrary({ account: "alice", storage: createMemoryBlobs(), versions, core: async () => latest });
	assert.deepEqual(names(await other.ls("")), ["core"]);
});

test("downloading a component folder gives its Draft's files", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	await library.write("aaryan/ribbon/lib/util.js", "U");
	assert.deepEqual(await library.download("aaryan/ribbon"), { name: "ribbon", files: { "ribbon.js": "R", "lib/util.js": "U" } });
	assert.deepEqual((await library.download("core/clamp")).files, { "clamp.js": "export default 'clamp'" });
	await assert.rejects(library.download("aaryan/missing"), /no such component/);
});

// --- reload components for a Document ---

const document = (components) => freeze({ nodes: {}, edges: {}, variables: {}, functions: {}, components });

test("reload turns each changed Draft a Document uses into one version and holds it", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "ONE");
	await library.write("aaryan/other/other.js", "O");
	const ribbon1 = (await library.take("aaryan/ribbon")).version;
	const other1 = (await library.take("aaryan/other")).version;
	await library.write("aaryan/ribbon/ribbon.js", "TWO");
	await library.write("aaryan/ribbon/ribbon.js", "THREE");
	await library.write("aaryan/other/other.js", "O2"); // not used by the Document

	const result = await library.reload(document({ "aaryan/ribbon": ribbon1, "core/add": "c" }));
	assert.deepEqual(Object.keys(result.updated), ["aaryan/ribbon"]);
	const ribbon2 = result.updated["aaryan/ribbon"];
	assert.notEqual(ribbon2, ribbon1);
	assert.deepEqual(result.operations, [{ type: "set", path: ["components", "aaryan/ribbon"], value: ribbon2 }]);
	assert.deepEqual((await library.versions("aaryan/ribbon")).map((v) => v.id), [ribbon1, ribbon2]);
	assert.deepEqual((await library.versions("aaryan/other")).map((v) => v.id), [other1], "components the Document does not use are left");

	// Reloading again, with the Document now holding it, changes nothing.
	const second = await library.reload(document({ "aaryan/ribbon": ribbon2 }));
	assert.deepEqual(second.operations, []);
	assert.deepEqual(second.updated, {});
});

test("reload brings a second Document up to a version the Draft already made, but not across siblings", async () => {
	const { library, versions } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "ONE");
	const v1 = (await library.take("aaryan/ribbon")).version;
	await library.write("aaryan/ribbon/ribbon.js", "TWO");
	const v2 = (await library.take("aaryan/ribbon")).version;
	const behind = await library.reload(document({ "aaryan/ribbon": v1 }));
	assert.deepEqual(behind.updated, { "aaryan/ribbon": v2 });
	assert.deepEqual(behind.made, [], "no new version: the Draft was unchanged");

	// A version someone else made from the same parent is a sibling: moving to it is a deliberate swap.
	const sibling = (await versions.makeVersion({ component: "aaryan/ribbon", parent: v1, author: "alice", files: { "ribbon/ribbon.js": "ALICE" } })).id;
	const result = await library.reload(document({ "aaryan/ribbon": sibling }));
	assert.deepEqual(result.updated, {});
	assert.equal(result.skipped[0].component, "aaryan/ribbon");
	assert.match(result.skipped[0].reason, /descend/);
});

test("reload skips a component the Library does not hold and one with nothing to take, and does the rest", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "ONE");
	await library.mkdir("aaryan/empty/f");
	const result = await library.reload(document({ "alice/lost": "a".repeat(64), "aaryan/empty": "b".repeat(64), "aaryan/ribbon": "c".repeat(64) }));
	assert.deepEqual(result.skipped.map((s) => s.component).sort(), ["aaryan/empty", "aaryan/ribbon", "alice/lost"]);
	const fresh = await library.reload(document(undefined));
	assert.deepEqual(fresh, { operations: [], updated: {}, made: [], skipped: [] }, "a Document with no section holds nothing to update");
});

test("reload holds, for the first time, a new component whose nodes the Document places", async () => {
	const { library } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	const doc = freeze({ nodes: { n1: { component: "aaryan/ribbon", x: 0, y: 0, data: {} }, n2: { component: "core/add", x: 0, y: 0, data: {} } }, edges: {}, variables: {}, functions: {} });
	const result = await library.reload(doc);
	const id = result.updated["aaryan/ribbon"];
	assert.match(id, /^[0-9a-f]{64}$/);
	assert.deepEqual(result.operations, [{ type: "insert", path: ["components"], value: { "aaryan/ribbon": id } }]);
	assert.deepEqual(result.made, ["aaryan/ribbon"]);
});
