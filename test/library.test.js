// The Library (seam): an Account's components as Drafts and versions, through the file commands
// and "take" / reload. In-memory storage and version store handed in; nothing else is touched.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createLibrary, fingerprint } from "../library/library.js";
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

// --- the version tree (ticket 18) ---

const held = (components) => freeze({ nodes: {}, edges: {}, variables: {}, functions: {}, components });
const ids = (list) => list.map((entry) => entry.id);

// Alice makes alice/ribbon (v1, then v2); a Document of hers holds v1.
async function shared() {
	const world = await setup();
	// Each Account has a Library of its own (its own storage) over the one version store.
	const libraries = new Map();
	const open = (account) => {
		if (!libraries.has(account)) libraries.set(account, createLibrary({ account, storage: createMemoryBlobs(), versions: world.versions, core: async () => world.latest }));
		return libraries.get(account);
	};
	const alice = open("alice");
	await alice.write("alice/ribbon/ribbon.js", "ONE");
	const v1 = (await alice.take("alice/ribbon")).version;
	await alice.write("alice/ribbon/ribbon.js", "TWO");
	const v2 = (await alice.take("alice/ribbon")).version;
	return { ...world, open, alice, v1, v2 };
}

test("add brings in a component from a Document, keeping owner/name, its Draft and the versions it came from", async () => {
	const { open, v1, v2 } = await shared();
	const bob = open("bob");
	const added = await bob.add("alice/ribbon", v2);
	assert.deepEqual(added, { component: "alice/ribbon", version: v2, added: true });
	assert.deepEqual(names(await bob.ls("alice")), ["alice/ribbon"]);
	assert.equal(await bob.read("alice/ribbon/ribbon.js"), "TWO");
	assert.deepEqual(ids(await bob.versions("alice/ribbon")), [v1, v2]);
	assert.equal(await bob.read(`alice/ribbon@${v1}/ribbon.js`), "ONE", "the earlier version reads");
	await assert.rejects(bob.add("alice/ribbon", "f".repeat(64)), /not a version/);
	await assert.rejects(bob.add("core/add", v2), /core/);
	// Adding again changes nothing; a reload with the Draft as added makes no new version.
	assert.equal((await bob.add("alice/ribbon", v2)).added, false);
	assert.deepEqual((await bob.reload(held({ "alice/ribbon": v2 }))).made, []);
});

test("someone who added a component can make versions of it, authored by them, descending from what they added", async () => {
	const { open, versions, v2 } = await shared();
	const bob = open("bob");
	await bob.add("alice/ribbon", v2);
	await bob.write("alice/ribbon/ribbon.js", "BOBS");
	const b1 = (await bob.take("alice/ribbon")).version;
	const record = await versions.version(b1);
	assert.equal(record.author, "bob");
	assert.equal(record.parent, v2);
	assert.equal(record.component, "alice/ribbon", "the name stays the owner's");
});

test("Duplicate makes a new component under the Account's own name with no link back", async () => {
	const { open, v1, v2 } = await shared();
	const bob = open("bob");
	await bob.duplicate(`alice/ribbon@${v1}`, "mine"); // a version held by a Document, never added
	assert.equal(await bob.read("bob/mine/ribbon.js"), "ONE");
	assert.deepEqual(await bob.versions("bob/mine"), [], "no versions, so no parent");
	await bob.write("bob/mine/ribbon.js", "BOB");
	const made = (await bob.take("bob/mine")).version;
	assert.equal((await bob.versions("bob/mine")).length, 1);
	assert.equal((await bob.offers(held({ "bob/mine": made }), { id: "d", canEdit: true })).length, 0);
	await assert.rejects(bob.duplicate("alice/ribbon@" + v2, "mine"), /exists/);
	await assert.rejects(bob.duplicate("alice/ribbon@" + v2, "../x"), /name/);
	await assert.rejects(bob.duplicate("alice/ribbon@" + "e".repeat(64), "other"), /unknown version/);
	await bob.duplicate("core/clamp", "clamp2");
	assert.equal(await bob.read("bob/clamp2/clamp.js"), "export default 'clamp'");
	// The original is untouched and bob/mine is not alice/ribbon: nothing offered to a Document holding alice's.
	assert.deepEqual(await bob.offers(held({ "alice/ribbon": v1 }), { id: "d", canEdit: true }), [], "bob does not hold alice/ribbon");
});

test("descendants and siblings in the version tree", async () => {
	const { open, alice, v1, v2 } = await shared();
	const bob = open("bob");
	await bob.add("alice/ribbon", v1);
	await bob.write("alice/ribbon/ribbon.js", "BOB");
	const b1 = (await bob.take("alice/ribbon")).version;
	assert.deepEqual(ids(await alice.descendants("alice/ribbon", v1)), [v2]);
	assert.deepEqual(ids(await alice.descendants("alice/ribbon", v2)), []);
	assert.deepEqual(ids(await bob.descendants("alice/ribbon", v1)), [b1]);
	assert.deepEqual(ids(await alice.siblings("alice/ribbon", v1)), [], "alice does not know bob's version");
	// A Library that knows both branches sees them as siblings, never as each other's descendants.
	await bob.add("alice/ribbon", v2);
	assert.deepEqual(ids(await bob.siblings("alice/ribbon", v2)), [b1]);
	assert.deepEqual(ids(await bob.siblings("alice/ribbon", b1)), [v2]);
	assert.deepEqual(ids(await bob.descendants("alice/ribbon", b1)), []);
	await assert.rejects(alice.descendants("alice/ribbon", "d".repeat(64)), /unknown version/);
});

test("an editor is offered an update only for a descending version, newest first, and not now stops it for that Document", async () => {
	const { alice, v1 } = await shared();
	await alice.write("alice/ribbon/ribbon.js", "THREE");
	const v3 = (await alice.take("alice/ribbon")).version;
	const doc = held({ "alice/ribbon": v1, "core/clamp": "0".repeat(64) });
	const [offer] = await alice.offers(doc, { id: "doc-1", canEdit: true });
	assert.deepEqual({ component: offer.component, from: offer.from, to: offer.to, author: offer.author }, { component: "alice/ribbon", from: v1, to: v3, author: "alice" });
	assert.deepEqual(await alice.offers(held({ "alice/ribbon": v3 }), { id: "doc-2", canEdit: true }), [], "already the newest");

	await alice.notNow("doc-1", ["alice/ribbon"]);
	assert.deepEqual(await alice.offers(doc, { id: "doc-1", canEdit: true }), []);
	assert.equal((await alice.offers(doc, { id: "doc-2", canEdit: true })).length, 1, "other Documents still offer it");
});

test("a Core version brought by a new release is offered like any other update", async () => {
	const world = await setup();
	const old = world.latest["core/clamp"];
	const next = (await world.versions.makeVersion({ component: "core/clamp", parent: old, author: "core", files: { "clamp.js": "new" } })).id;
	const newer = createLibrary({ account: "aaryan", storage: world.storage, versions: world.versions, core: async () => ({ ...world.latest, "core/clamp": next }) });
	const [offer] = await newer.offers(held({ "core/clamp": old }), { id: "d", canEdit: true });
	assert.equal(offer.to, next);
});

test("someone with view is never offered updates", async () => {
	const { alice, v1 } = await shared();
	assert.deepEqual(await alice.offers(held({ "alice/ribbon": v1 }), { id: "d", canEdit: false }), []);
	assert.deepEqual(await alice.offers(held({ "alice/ribbon": v1 }), { id: "d" }), []);
});

test("two Accounts each making a version of the same component get siblings, and neither is offered the other's", async () => {
	const { open, v1 } = await shared();
	const bob = open("bob");
	const carol = open("carol");
	for (const [who, text] of [[bob, "BOB"], [carol, "CAROL"]]) {
		await who.add("alice/ribbon", v1);
		await who.write("alice/ribbon/ribbon.js", text);
	}
	const b1 = (await bob.take("alice/ribbon")).version;
	const c1 = (await carol.take("alice/ribbon")).version;
	assert.notEqual(b1, c1);
	assert.deepEqual(await bob.offers(held({ "alice/ribbon": b1 }), { id: "d", canEdit: true }), []);
	assert.deepEqual(await carol.offers(held({ "alice/ribbon": c1 }), { id: "d", canEdit: true }), []);
	// Each is offered their own to a Document that holds the common parent.
	assert.equal((await bob.offers(held({ "alice/ribbon": v1 }), { id: "d", canEdit: true }))[0].to, b1);
	assert.equal((await carol.offers(held({ "alice/ribbon": v1 }), { id: "d", canEdit: true }))[0].to, c1);
	// Neither knows the other's, so a Document holding it offers nothing and swapping to it is refused until it is added.
	await assert.rejects(bob.swap(held({ "alice/ribbon": b1 }), "alice/ribbon", c1), /unknown version/);
});

test("update and swap give the operations that make the Document hold another version", async () => {
	const { open, v1, v2 } = await shared();
	const bob = open("bob");
	await bob.add("alice/ribbon", v1);
	await bob.write("alice/ribbon/ribbon.js", "BOB");
	const b1 = (await bob.take("alice/ribbon")).version;
	await bob.add("alice/ribbon", v2);
	const doc = held({ "alice/ribbon": v2 });
	assert.deepEqual(await bob.swap(doc, "alice/ribbon", b1), [{ type: "set", path: ["components", "alice/ribbon"], value: b1 }]);
	await assert.rejects(bob.update(doc, "alice/ribbon", b1), /descend/, "a sibling is not an update");
	assert.deepEqual(await bob.update(held({ "alice/ribbon": v1 }), "alice/ribbon", v2), [{ type: "set", path: ["components", "alice/ribbon"], value: v2 }]);
	await assert.rejects(bob.swap(doc, "alice/ribbon", v2), /already/);
	await assert.rejects(bob.swap(doc, "alice/other", v2), /does not hold/);
});

// --- sync (ticket 20) ---

test("drafts gives every component's record, and putDrafts replaces one only if it is still as it was read", async () => {
	const { library, versions } = await setup();
	await library.write("aaryan/ribbon/ribbon.js", "R");
	await library.mkdir("aaryan/ribbon/media");
	const made = (await library.take("aaryan/ribbon")).version;
	const all = await library.drafts();
	assert.deepEqual(Object.keys(all), ["aaryan/ribbon"]);
	assert.deepEqual(all["aaryan/ribbon"], { draft: { "ribbon.js": "R" }, folders: ["media"], versions: [made], taken: made });

	// Another Library (an empty one of the same Account) takes the record whose absence it fingerprinted.
	const other = createLibrary({ account: "aaryan", storage: createMemoryBlobs(), versions, core: async () => ({}) });
	assert.deepEqual(await other.putDrafts({ "aaryan/ribbon": all["aaryan/ribbon"] }, { "aaryan/ribbon": await fingerprint(null) }), { applied: ["aaryan/ribbon"], stale: [], rejected: {} });
	assert.equal(await other.read("aaryan/ribbon/ribbon.js"), "R");
	assert.deepEqual(await other.drafts(), all);
	assert.deepEqual((await other.versions("aaryan/ribbon")).map((found) => found.id), [made]);

	// Stale: the record changed after it was read.
	const read = await fingerprint((await other.drafts())["aaryan/ribbon"]);
	await other.write("aaryan/ribbon/ribbon.js", "changed meanwhile");
	const attempt = await other.putDrafts({ "aaryan/ribbon": { ...all["aaryan/ribbon"], draft: { "ribbon.js": "mine" } } }, { "aaryan/ribbon": read });
	assert.deepEqual(attempt, { applied: [], stale: ["aaryan/ribbon"], rejected: {} });
	assert.equal(await other.read("aaryan/ribbon/ribbon.js"), "changed meanwhile");

	// null removes it from the index; each component is dealt with on its own.
	const now = await fingerprint((await other.drafts())["aaryan/ribbon"]);
	const result = await other.putDrafts({ "aaryan/ribbon": null, "aaryan/fresh": { draft: { "fresh.js": "F" }, folders: [], versions: [], taken: null } }, { "aaryan/ribbon": now, "aaryan/fresh": "wrong" });
	assert.deepEqual(result, { applied: ["aaryan/ribbon"], stale: ["aaryan/fresh"], rejected: {} });
	assert.deepEqual(await other.drafts(), {});
});

test("putDrafts refuses what is not a record: bad paths, texts, unknown versions, someone else's component without versions", async () => {
	const { library, versions } = await setup();
	const none = await fingerprint(null);
	const rec = (extra) => ({ draft: { "x.js": "x" }, folders: [], versions: [], taken: null, ...extra });
	const put = async (component, value) => (await library.putDrafts({ [component]: value }, { [component]: none })).rejected[component];
	assert.match(await put("aaryan/x", rec({ draft: { "../x.js": "x" } })), /bad path/);
	assert.match(await put("aaryan/x", rec({ draft: { "x.js": 5 } })), /not text/);
	assert.match(await put("aaryan/x", rec({ folders: ["a b"] })), /bad path/);
	assert.match(await put("aaryan/x", rec({ draft: { a: "1", "a/b": "2" } })), /both a file and a folder/);
	assert.match(await put("aaryan/x", rec({ versions: ["0".repeat(64)] })), /unknown version/);
	assert.match(await put("core/add", rec()), /not a component/);
	assert.match(await put("aaryan/x/more", rec()), /not a component/);
	assert.match(await put("bea/x", rec()), /under your own name/);
	// Someone else's component is accepted when it has versions (it was added from them).
	const theirs = await versions.makeVersion({ component: "bea/x", parent: null, author: "bea", files: { "x.js": "x" } });
	assert.equal(await put("bea/x", rec({ versions: [theirs.id], taken: theirs.id })), undefined);
	assert.deepEqual(Object.keys(await library.drafts()), ["bea/x"]);
	// A version of another component is not one of this.
	assert.match(await put("aaryan/y", rec({ versions: [theirs.id] })), /unknown version/);
});

test("importVersion stores a version as it was made, refuses one that does not match its id, and is idempotent", async () => {
	const { versions } = await setup();
	let time = 5000;
	const maker = createVersionStore({ blobs: createMemoryBlobs(), now: () => time });
	const files = { "x/x.js": "X", "x/x.svg": "<svg/>" };
	const record = await maker.makeVersion({ component: "bea/x", parent: null, author: "bea", files });

	assert.deepEqual(await versions.importVersion(record, files), record);
	assert.deepEqual(await versions.version(record.id), record, "the record keeps its time");
	assert.equal(await versions.file(record.id, "x/x.js"), "X");
	time = 9000;
	assert.deepEqual(await versions.importVersion(record, files), record, "again changes nothing");
	assert.equal((await versions.makeVersion({ component: "bea/x", parent: null, author: "bea", files })).time, 5000, "making the same version is making it once");

	const { versions: fresh } = await setup();
	await assert.rejects(fresh.importVersion(record, { ...files, "x/x.js": "tampered" }), /do not match/);
	await assert.rejects(fresh.importVersion(record, { "x/x.js": "X" }), /do not match/);
	await assert.rejects(fresh.importVersion({ ...record, author: "aaryan" }, files), /id does not match/);
	await assert.rejects(fresh.importVersion({ ...record, parent: "nope" }, files), /parent/);
	assert.equal(await fresh.version(record.id), null, "nothing was stored by the refused ones");
});

test("offers walk the version chain once: asking again does no blob get", async () => {
	const blobs = createMemoryBlobs();
	const gets = [];
	const counted = { get: async (key) => (gets.push(key), blobs.get(key)), put: blobs.put, keys: blobs.keys };
	const writer = createVersionStore({ blobs, now: () => 1000 });
	const first = await writer.makeVersion({ component: "aaryan/mine", parent: null, author: "aaryan", files: { "mine.js": "1" } });
	const second = await writer.makeVersion({ component: "aaryan/mine", parent: first.id, author: "aaryan", files: { "mine.js": "2" } });
	const third = await writer.makeVersion({ component: "aaryan/mine", parent: second.id, author: "aaryan", files: { "mine.js": "3" } });
	const storage = createMemoryBlobs();
	await storage.put("library/c/aaryan/mine", JSON.stringify({ versions: [first.id, third.id], draft: {}, taken: third.id }));
	await storage.put("library/index", JSON.stringify(["aaryan/mine"]));
	const library = createLibrary({ account: "aaryan", storage, versions: createVersionStore({ blobs: counted, now: () => 1000 }), core: async () => ({}) });
	const document = { components: { "aaryan/mine": first.id } };
	const offered = await library.offers(document, { id: "d", canEdit: true });
	assert.equal(offered.length, 1, "the newest version that descends from the held one");
	assert.equal(offered[0].to, third.id);
	assert.ok(gets.length > 0);
	gets.length = 0;
	assert.deepEqual(await library.offers(document, { id: "d", canEdit: true }), offered);
	assert.deepEqual(gets, [], "the second walk read nothing from R2");
});

test("updating to a version whose Handles travel with its marks drops that component's Handle edges (ADR 0028)", async () => {
	const world = await setup();
	const old = world.latest["core/clamp"];
	const withPort = (await world.versions.makeVersion({ component: "core/clamp", parent: old, author: "core", files: { "clamp.js": 'export const outputs = { handle: { kind: "handle" } };' } })).id;
	const without = (await world.versions.makeVersion({ component: "core/clamp", parent: withPort, author: "core", files: { "clamp.js": "export const outputs = {};" } })).id;
	const library = createLibrary({ account: "aaryan", storage: world.storage, versions: world.versions, core: async () => ({ ...world.latest, "core/clamp": without }) });
	const doc = (version) =>
		freeze({
			nodes: { k: { component: "core/clamp" }, f: { component: "core/frame" } },
			edges: {
				h: { from: { node: "k", output: "handle" }, to: { node: "f", input: "handle" } },
				m: { from: { node: "k", output: "marks" }, to: { node: "f", input: "marks" } },
			},
			variables: {},
			functions: {},
			components: { "core/clamp": version },
		});
	const dropped = await library.update(doc(withPort), "core/clamp", without);
	assert.deepEqual(dropped, [
		{ type: "set", path: ["components", "core/clamp"], value: without },
		{ type: "remove", path: ["edges", "h"] },
	]);
	assert.deepEqual(await library.update(doc(old), "core/clamp", withPort), [{ type: "set", path: ["components", "core/clamp"], value: withPort }], "a version that still has a handle port keeps its edges");
});
