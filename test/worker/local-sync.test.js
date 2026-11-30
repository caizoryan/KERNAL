// The Local server syncs your Account (ticket 14), whole, in Miniflare: a cloud Worker (MODE=cloud, D1, Better Auth,
// API keys), a Local Worker (MODE=local) that has the cloud's address and one of the Account's API keys, and a gate
// between them (test/support/gate-worker.js) that can cut the connection, so "offline" is real: open sockets close and
// requests fail until it is switched on again.
//
// Under test: a fresh Local server pulls the Account's Documents; edits made offline on both sides merge on reconnect;
// a Document made offline reaches the cloud; losing edit while offline saves the offline edits as a new Document the
// Account owns, rebuilds the original from the cloud and tells the person; a shared Document is synced once opened and
// dropped when access is removed; a Document deleted in the cloud (online or while offline, found by 404 / 4404 or by
// missing from the list) is dropped, keeping any changes the cloud never saw as a new Document; the Local MCP endpoint
// needs no key; everything goes through the API key (a request without one is refused by the cloud).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";
import * as Automerge from "@automerge/automerge";

const KEY = "lpk_" + "k".repeat(43);
const secrets = { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" };
const local = {
	name: "local",
	routes: ["local.localhost/*"],
	main: "worker/index.js",
	compatibility_date: "2026-11-15",
	compatibility_flags: ["nodejs_compat"],
	assets: { directory: ".", binding: "ASSETS", html_handling: "none", not_found_handling: "none" },
	durable_objects: { bindings: ["DOCUMENT:DocumentObject", "INDEX:DocumentIndex", "LIBRARY:LibraryObject", "SYNC:AccountSync"].map((pair) => ({ name: pair.split(":")[0], class_name: pair.split(":")[1] })) },
	migrations: [{ tag: "v1", new_sqlite_classes: ["DocumentObject"] }, { tag: "v2", new_sqlite_classes: ["DocumentIndex"] }, { tag: "v3", new_sqlite_classes: ["LibraryObject"] }, { tag: "v8", new_sqlite_classes: ["AccountSync"] }],
	r2_buckets: ["COMPONENT_FILES", "PREVIEWS", "FONTS"].map((binding) => ({ binding, bucket_name: binding.toLowerCase().replaceAll("_", "-") })),
	vars: { CLOUD_KEY: KEY, SYNC_GRACE_MS: "1500" },
	services: [{ binding: "PEER", service: "gate" }],
};
const server = createTestHarness({
	workers: [
		{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets },
		{ config: { name: "gate", routes: ["gate.localhost/*"], main: "test/support/gate-worker.js", compatibility_date: "2026-11-15", durable_objects: { bindings: [{ name: "GATE", class_name: "Gate" }] }, migrations: [{ tag: "v1", new_sqlite_classes: ["Gate"] }], services: [{ binding: "CLOUD", service: "local-publisher" }] } },
		{ config: local },
	],
});
let cloudUrl;
let localUrl;
let gateUrl;
let ada;
let bea;

before(async () => {
	cloudUrl = (await server.listen()).url;
	[localUrl, gateUrl] = ["local", "gate"].map((host) => Object.assign(new URL(cloudUrl), { hostname: `${host}.localhost` }));
	const { DB } = await server.getWorker("local-publisher").getEnv();
	for (const file of readdirSync("migrations").sort()) {
		const statements = readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((statement) => statement.trim()).filter(Boolean);
		for (const statement of statements) await DB.prepare(statement).run();
	}
	ada = await person().join("sync-ada@example.com", "sync-ada");
	bea = await person().join("sync-bea@example.com", "sync-bea");
	// Ada's API key, the one the Local server is configured with (only its hash is kept).
	const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(KEY)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
	const account = (await DB.prepare('SELECT id FROM "user" WHERE email = ?').bind("sync-ada@example.com").first()).id;
	await DB.prepare("INSERT INTO api_keys (id, account, name, prefix, hash, created) VALUES (?, ?, ?, ?, ?, ?)").bind("k1", account, "laptop", KEY.slice(0, 8), hash, new Date().toISOString()).run();
});
after(() => server.close());

const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const at = (base, path) => new URL(path, base);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(find, what, tries = 200) {
	for (let attempt = 0; attempt < tries; attempt++) {
		const found = await find();
		if (found) return found;
		await sleep(50);
	}
	throw new Error(`timed out waiting for ${what}`);
}

// A person with a browser on the cloud: the cookies they hold.
function person() {
	const cookies = new Map();
	const cookie = () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
	const self = {
		cookie,
		fetch: async (path, init = {}) => {
			const response = await fetch(at(cloudUrl, path), { redirect: "manual", ...init, headers: { origin: cloudUrl.origin, ...(cookies.size && { cookie: cookie() }), ...init.headers } });
			for (const line of response.headers.getSetCookie?.() ?? []) {
				const [pair] = line.split(";");
				cookies.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
			}
			return response;
		},
		async join(email, username) {
			assert.equal((await self.fetch("/api/auth/sign-in/magic-link", { method: "POST", ...json({ email, callbackURL: "/" }) })).status, 200);
			const { url: link } = await (await fetch(at(cloudUrl, `/api/dev/last-link?email=${encodeURIComponent(email)}`))).json();
			await self.fetch(new URL(link).pathname + new URL(link).search);
			assert.equal((await self.fetch("/api/account/username", { method: "POST", ...json({ username }) })).status, 200);
			return self;
		},
		json: async (path, init) => (await self.fetch(path, init)).json(),
		create: async (name) => (await self.json("/api/documents", { method: "POST", ...json({ name }) })).id,
	};
	return self;
}

// Cuts or restores the connection between the Local server and the cloud.
const connection = (online) => fetch(at(gateUrl, `/__gate?online=${online ? 1 : 0}`));
// Asks the Local server to sync now; returns its status.
const syncNow = async () => (await fetch(at(localUrl, "/api/sync"), { method: "POST" })).json();
const status = async () => (await fetch(at(localUrl, "/api/sync"))).json();
const localDocuments = async () => (await fetch(at(localUrl, "/api/documents/details"))).json();
const localHas = async (id) => (await localDocuments()).some((entry) => entry.id === id);

// A tab on a Document, on the cloud (as a person) or the Local server (no sign-in).
async function tab(base, id, who) {
	const socket = new WebSocket(at(base, `/ws?document=${id}`).href.replace("http", "ws"), who ? { headers: { cookie: who.cookie(), origin: cloudUrl.origin } } : undefined);
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket refused")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer: "t" }));
	return {
		messages,
		close: () => socket.close(),
		ready: () => until(() => messages.find((message) => message.type === "document" || message.type === "rejected"), "an answer"),
		send: (message) => socket.send(JSON.stringify(message)),
	};
}
const add = (key) => ({ id: `t-${key}`, name: "add node", author: "t", operations: [{ type: "insert", path: ["nodes", key], value: { component: "number", x: 0, y: 0, data: {} } }] });

// Adds a node through a tab and waits until the room confirmed it.
async function edit(base, id, key, who) {
	const viewer = await tab(base, id, who);
	try {
		assert.equal((await viewer.ready()).type, "document");
		viewer.send({ type: "transaction", transaction: add(key) });
		await until(() => viewer.messages.some((message) => message.type === "transaction" && message.entry.id === `t-${key}`), `the Transaction ${key}`);
	} finally {
		viewer.close();
	}
}
// The nodes a fresh tab is sent, or null while the server has no such Document.
async function nodes(base, id, who) {
	const viewer = await tab(base, id, who);
	try {
		return (await viewer.ready()).document?.nodes ?? null;
	} finally {
		viewer.close();
	}
}
const hasNodes = (base, id, who, ...keys) => until(async () => {
		const there = (await nodes(base, id, who)) ?? {};
		return keys.every((key) => key in there);
	}, `${keys} at ${base.hostname}`, 300);

test("a fresh Local server pulls down all the Account's Documents, and its MCP endpoint needs no key", async () => {
	assert.equal((await status()).configured, true);
	const [first, second] = [await ada.create("first"), await ada.create("second")];
	await edit(cloudUrl, first, "inFirst", ada);
	const done = await syncNow();
	assert.equal(done.state, "synced");
	assert.equal(done.username, "sync-ada");
	const here = await localDocuments();
	assert.deepEqual(here.filter((entry) => [first, second].includes(entry.id)).map((entry) => entry.name).sort(), ["first", "second"]);
	await hasNodes(localUrl, first, null, "inFirst");

	const call = { method: "POST", ...json({ jsonrpc: "2.0", id: 1, method: "tools/list" }), headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } };
	assert.equal((await fetch(at(localUrl, "/mcp"), call)).status, 200, "the Local MCP endpoint takes no key");
	assert.equal((await fetch(at(cloudUrl, "/mcp"), call)).status, 401, "the cloud's does");
	const refused = await new Promise((resolve) => {
		const socket = new WebSocket(at(cloudUrl, `/sync?document=${first}`).href.replace("http", "ws"));
		socket.addEventListener("open", () => resolve(false));
		socket.addEventListener("error", () => resolve(true));
	});
	assert.ok(refused, "the cloud's sync socket needs the key");
});

test("edits made offline, on both sides, merge on reconnect", async () => {
	const id = await ada.create("both");
	await syncNow();
	await until(async () => (await nodes(localUrl, id)) !== null, "the Document here", 300);
	await edit(localUrl, id, "seed");
	await hasNodes(cloudUrl, id, ada, "seed");

	await connection(false);
	await edit(localUrl, id, "offlineLocal");
	await edit(cloudUrl, id, "offlineCloud", ada);
	assert.equal((await nodes(cloudUrl, id, ada)).offlineLocal, undefined);
	assert.equal((await nodes(localUrl, id)).offlineCloud, undefined);
	await connection(true);
	assert.equal((await syncNow()).state, "synced");
	await hasNodes(cloudUrl, id, ada, "seed", "offlineLocal", "offlineCloud");
	await hasNodes(localUrl, id, null, "seed", "offlineLocal", "offlineCloud");
});

test("a Document created offline appears in the cloud on reconnect", async () => {
	await connection(false);
	const { id } = await (await fetch(at(localUrl, "/api/documents"), { method: "POST", ...json({ name: "made offline" }) })).json();
	await edit(localUrl, id, "offlineNode");
	assert.equal((await syncNow()).state, "offline");
	assert.equal((await ada.fetch(`/api/documents/${id}/preview`)).status, 404);
	assert.ok(!(await ada.json("/api/documents/details")).some((entry) => entry.id === id));
	await connection(true);
	await syncNow();
	const there = await until(async () => (await ada.json("/api/documents/details")).find((entry) => entry.id === id), "the Document in the cloud");
	assert.equal(there.name, "made offline");
	await hasNodes(cloudUrl, id, ada, "offlineNode");
});

const branchesPath = (id) => `/api/documents/${id}/branches`;
const branchWith = (name, position) => ({ method: "POST", ...json({ name, position }) });

test("a viewer can branch past history without inheriting ownership or sharing", async () => {
	const original = await bea.create("branch source");
	await edit(cloudUrl, original, "beforeBranch", bea);
	await edit(cloudUrl, original, "afterBranch", bea);
	assert.equal((await ada.fetch(branchesPath(original), branchWith("denied"))).status, 404);
	await bea.fetch(`/api/documents/${original}/link`, { method: "PUT", ...json({ link: "view" }) });
	assert.equal((await fetch(at(cloudUrl, branchesPath(original)), branchWith("signed out"))).status, 401);
	assert.equal((await ada.fetch(branchesPath(original), branchWith("bad", 99))).status, 400);
	const response = await ada.fetch(branchesPath(original), branchWith("experiment", 1));
	assert.equal(response.status, 201, await response.clone().text());
	const { id } = await response.json();
	const tree = await ada.json(branchesPath(id));
	const branch = tree.branches.find((entry) => entry.id === id);
	assert.equal(branch.name, "experiment");
	assert.equal(branch.canEdit, true);
	assert.equal(tree.branches.find((entry) => entry.id === original).canEdit, false);
	assert.equal(branch.branchedFrom.document, original);
	assert.equal(tree.branchPosition, 1);

	// A branch shares the original's actual Automerge changes, not just their plain Document.
	const { DOCUMENT } = await server.getWorker("local-publisher").getEnv();
	const copy = async (id) => Automerge.load(new Uint8Array(await (await DOCUMENT.get(DOCUMENT.idFromName(id)).fetch("http://document/copy")).arrayBuffer()));
	const originalCopy = await copy(original);
	const branchCopy = await copy(id);
	assert.deepEqual(Automerge.getHeads(branchCopy), branch.branchedFrom.heads);
	assert.equal(Automerge.getAllChanges(branchCopy).length, 2, "the seed and first Transaction only");
	assert.ok(Automerge.hasHeads(originalCopy, Automerge.getHeads(branchCopy)));
	assert.deepEqual(Object.keys(Automerge.merge(branchCopy, originalCopy).nodes).sort(), ["afterBranch", "beforeBranch"]);
	assert.deepEqual(Object.keys(await nodes(cloudUrl, id, ada)), ["beforeBranch"]);

	const { id: nested } = await ada.json(branchesPath(id), branchWith("nested"));
	assert.deepEqual(new Set((await ada.json(branchesPath(original))).branches.map(({ id }) => id)), new Set([original, id, nested]));
	assert.deepEqual((await bea.json(branchesPath(original))).branches.map(({ id }) => id), [original]);
	assert.deepEqual((await (await fetch(at(cloudUrl, branchesPath(original)))).json()).branches.map(({ id }) => id), [original]);
	await ada.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "sync-bea", role: "view" }) });
	const shared = (await bea.json("/api/documents/shared")).find((entry) => entry.id === id);
	assert.equal(shared.role, "view");
	assert.deepEqual(shared.branchedFrom, branch.branchedFrom);
	assert.deepEqual(new Set((await bea.json(branchesPath(original))).branches.map(({ id }) => id)), new Set([original, id]));
	await bea.fetch(`/api/documents/${original}/link`, { method: "PUT", ...json({ link: "off" }) });
	const hidden = await ada.json(branchesPath(id));
	assert.equal(hidden.branches.find((entry) => entry.id === id).parentUnavailable, true);
	assert.ok(!JSON.stringify(hidden).includes(original));
	assert.ok(!JSON.stringify(await ada.json("/api/documents/details")).includes(original));
	await bea.fetch(`/api/documents/${original}`, { method: "DELETE" });
	assert.deepEqual(Object.keys(await nodes(cloudUrl, id, ada)), ["beforeBranch"]);
	assert.equal((await ada.json(branchesPath(id))).branches.find((entry) => entry.id === id).parentUnavailable, true);
});

test("a Branch syncs its origin metadata and historical copy in both directions", async () => {
	const original = await ada.create("original for sync");
	await edit(cloudUrl, original, "common", ada);
	await edit(cloudUrl, original, "cloudTip", ada);
	const { id: pulled } = await ada.json(branchesPath(original), branchWith("cloud Branch", 1));
	assert.equal((await syncNow()).state, "synced");
	assert.equal((await localDocuments()).find((entry) => entry.id === pulled).branchedFrom.document, original);
	assert.deepEqual(Object.keys(await storedNodes(pulled)), ["common"]);
	assert.equal((await (await fetch(at(localUrl, branchesPath(pulled)))).json()).branchPosition, 1);

	let pushed;
	await connection(false);
	try {
		const response = await fetch(at(localUrl, branchesPath(original)), branchWith("offline Branch", 1));
		assert.equal(response.status, 201, await response.clone().text());
		pushed = (await response.json()).id;
		await edit(localUrl, pushed, "localBranchEdit");
		assert.ok(!(await ada.json("/api/documents/details")).some((entry) => entry.id === pushed));
	} finally {
		await connection(true);
	}
	assert.equal((await syncNow()).state, "synced");
	const saved = (await ada.json("/api/documents/details")).find((entry) => entry.id === pushed);
	assert.equal(saved.name, "offline Branch");
	assert.equal(saved.branchedFrom.document, original);
	assert.deepEqual(Object.keys(await nodes(cloudUrl, pushed, ada)).sort(), ["common", "localBranchEdit"]);
});

test("losing edit while offline saves the offline edits as a new Document, rebuilds the original from the cloud, and tells the person", async () => {
	const id = await bea.create("bea's board");
	assert.equal((await bea.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "sync-ada", role: "edit" }) })).status, 201);
	await edit(cloudUrl, id, "beasNode", bea);
	await syncNow();
	assert.ok((await (await fetch(at(localUrl, "/api/documents/shared"))).json()).some((entry) => entry.id === id), "the shared list is shown here");
	assert.ok(!(await localHas(id)), "a shared Document is not synced until opened");
	await hasNodes(localUrl, id, null, "beasNode"); // opening it fetches it
	assert.ok(await localHas(id));

	await connection(false);
	await edit(localUrl, id, "adasOfflineNode");
	assert.equal((await bea.fetch(`/api/documents/${id}/people/sync-ada`, { method: "PATCH", ...json({ role: "view" }) })).status, 200);
	await edit(cloudUrl, id, "beasLaterNode", bea);
	await connection(true);
	await syncNow();

	const notice = await until(async () => (await status()).notices.find((entry) => entry.original === id), "a notice", 300);
	assert.equal(notice.kind, "lost-edit");
	assert.match(notice.message, /no longer have edit access to "bea's board"/);
	const copy = (await localDocuments()).find((entry) => entry.id === notice.copy);
	assert.equal(copy.name, "bea's board (offline copy)");
	assert.ok("adasOfflineNode" in (await nodes(localUrl, copy.id)), "the offline edit is kept in the new Document");
	assert.ok("beasNode" in (await nodes(localUrl, copy.id)));
	const rebuilt = await until(async () => {
		const there = await nodes(localUrl, id);
		return there && "beasLaterNode" in there ? there : null;
	}, "the original rebuilt from the cloud", 300);
	assert.equal(rebuilt.adasOfflineNode, undefined, "the original matches the cloud");
	assert.deepEqual(Object.keys(rebuilt).sort(), Object.keys(await nodes(cloudUrl, id, bea)).sort());

	await syncNow();
	const mine = await until(async () => (await ada.json("/api/documents/details")).find((entry) => entry.id === copy.id), "the copy owned by the Account in the cloud");
	assert.equal(mine.name, copy.name);
	await hasNodes(cloudUrl, copy.id, ada, "adasOfflineNode");
	assert.equal((await fetch(at(localUrl, `/api/sync/notices/${notice.id}/dismiss`), { method: "POST" })).status, 204);
	assert.ok(!(await status()).notices.some((entry) => entry.id === notice.id));
});

test("a shared Document is synced once opened, and dropped when access is removed", async () => {
	const id = await bea.create("shared with ada");
	await edit(cloudUrl, id, "one", bea);
	await bea.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "sync-ada", role: "view" }) });
	await syncNow();
	assert.ok(!(await localHas(id)));
	await hasNodes(localUrl, id, null, "one");
	await edit(cloudUrl, id, "two", bea);
	await hasNodes(localUrl, id, null, "one", "two");

	assert.equal((await bea.fetch(`/api/documents/${id}/people/sync-ada`, { method: "DELETE" })).status, 200);
	await until(async () => !(await localHas(id)), "the copy dropped", 300);
	assert.equal(await nodes(localUrl, id), null, "nothing of it is left here");
});

test("a Document deleted in the cloud is dropped here: by its sync closing 4404, by 404, or by missing from the list; offline edits are kept as a new Document", async () => {
	const [online, offline, edited] = [await ada.create("deleted online"), await ada.create("deleted offline"), await ada.create("deleted with edits")];
	for (const id of [online, offline, edited]) await edit(cloudUrl, id, "n", ada);
	await syncNow();
	for (const id of [online, offline, edited]) await hasNodes(localUrl, id, null, "n");

	// Online: the cloud closes the sync socket with 4404.
	assert.equal((await ada.fetch(`/api/documents/${online}`, { method: "DELETE" })).status, 200);
	await until(async () => !(await localHas(online)), "the Document dropped", 300);
	assert.equal(await nodes(localUrl, online), null);

	// Offline: it is gone from the list by the time the Local server is back.
	await connection(false);
	assert.equal((await ada.fetch(`/api/documents/${offline}`, { method: "DELETE" })).status, 200);
	assert.equal((await ada.fetch(`/api/documents/${edited}`, { method: "DELETE" })).status, 200);
	await edit(localUrl, edited, "madeOffline");
	await connection(true);
	await syncNow();
	await until(async () => !(await localHas(offline)) && !(await localHas(edited)), "both dropped", 300);
	assert.equal(await nodes(localUrl, offline), null);

	const notice = (await status()).notices.find((entry) => entry.original === edited);
	assert.equal(notice.kind, "deleted");
	assert.ok(!(await status()).notices.some((entry) => entry.original === online || entry.original === offline), "nothing to keep, nothing to say");
	assert.equal((await localDocuments()).find((entry) => entry.id === notice.copy).name, "deleted with edits (offline copy)");
	assert.ok("madeOffline" in (await nodes(localUrl, notice.copy)) && "n" in (await nodes(localUrl, notice.copy)));
	const ids = (await localDocuments()).map((entry) => entry.id);
	assert.ok(![online, offline, edited].some((id) => ids.includes(id)));
});

// What a Document object says about itself (its /status), on the cloud or the Local server.
async function objectStatus(worker, id) {
	const { DOCUMENT } = await server.getWorker(worker).getEnv();
	return (await DOCUMENT.get(DOCUMENT.idFromName(id)).fetch(`http://document/status?document=${id}`)).json();
}
const cloudStatus = (id) => objectStatus("local-publisher", id);
const localStatus = (id) => objectStatus("local", id);
// The nodes of the Local server's stored copy, read without opening the Document (a tab would make it live).
async function storedNodes(id) {
	const { DOCUMENT } = await server.getWorker("local").getEnv();
	const response = await DOCUMENT.get(DOCUMENT.idFromName(id)).fetch(`http://document/copy?document=${id}`);
	return response.ok ? Automerge.toJS(Automerge.load(new Uint8Array(await response.arrayBuffer()))).nodes : null;
}

test("a Document not open here has no live socket to the cloud, and still syncs both ways on a round", async () => {
	const id = await ada.create("not open here");
	await edit(cloudUrl, id, "first", ada);
	await syncNow();
	await until(async () => (await storedNodes(id))?.first, "the first sync", 100);
	assert.equal((await cloudStatus(id)).peers, 0, "the cloud object holds no connection after the round");
	assert.equal((await localStatus(id)).linked, false);

	// A cloud edit made while nobody has it open here arrives on the next round, over a one-shot sync.
	await edit(cloudUrl, id, "fromCloud", ada);
	assert.equal((await storedNodes(id)).fromCloud, undefined, "not pushed: there is no live link");
	await syncNow();
	await until(async () => (await storedNodes(id))?.fromCloud, "the cloud edit here", 100);
	assert.equal((await cloudStatus(id)).peers, 0);

	// A local agent edit reaches the cloud: the agent counts as working on it, so the link comes up for the edit, and goes after the grace.
	const { DOCUMENT } = await server.getWorker("local").getEnv();
	await DOCUMENT.get(DOCUMENT.idFromName(id)).fetch(`http://document/status?document=${id}`);
	await DOCUMENT.get(DOCUMENT.idFromName(id)).apply(add("fromAgent"));
	await hasNodes(cloudUrl, id, ada, "fromAgent");
	await until(async () => (await cloudStatus(id)).peers === 0 && !(await localStatus(id)).linked, "the link dropped after the grace", 200);

	// An edit made here with no link up is found by the next round: it is reported, and synced once.
	await connection(false);
	await DOCUMENT.get(DOCUMENT.idFromName(id)).apply(add("offlineAgent"));
	await sleep(2000);
	await connection(true);
	await syncNow();
	await hasNodes(cloudUrl, id, ada, "offlineAgent");
});

test("opening a Document in a tab makes it live, and closing the tab drops the socket after the grace", async () => {
	const id = await ada.create("open in a tab");
	await edit(cloudUrl, id, "seed", ada);
	await syncNow();
	await until(async () => (await storedNodes(id))?.seed, "the Document here", 100);
	assert.equal((await cloudStatus(id)).peers, 0);

	const here = await tab(localUrl, id);
	await here.ready();
	await until(async () => (await cloudStatus(id)).peers === 1, "the live socket", 100);
	here.send({ type: "transaction", transaction: add("live") });
	await hasNodes(cloudUrl, id, ada, "live"); // within a second or two, with no round
	await edit(cloudUrl, id, "pushed", ada);
	await until(() => here.messages.some((message) => message.type === "transaction" && message.entry.name === "merge"), "the cloud edit in the open tab", 100);

	here.close();
	await until(async () => (await cloudStatus(id)).peers === 0, "the socket dropped after the grace", 200);
	assert.equal((await localStatus(id)).linked, false);
});

test("the cloud's Document object keeps who each socket is in its attachment, and answers after being evicted mid-session", async () => {
	const id = await ada.create("hibernation");
	await edit(cloudUrl, id, "seed", ada);
	await syncNow();
	await until(async () => (await storedNodes(id))?.seed, "the Document here", 100);
	const mine = await tab(cloudUrl, id, ada);
	await mine.ready();
	const here = await tab(localUrl, id); // a live peer socket as well
	await here.ready();
	await until(async () => (await cloudStatus(id)).peers === 1, "the live socket", 100);
	const before = await cloudStatus(id);
	assert.equal(before.viewers, 1);

	// Idle: no message, no request. The runtime evicts the object while both sockets stay open.
	await sleep(26_000); // the snapshot alarm runs 10 s after the edit; the object then idles 10 s more

	// The tab claims another author; the object knows who it is from the attachment, not from memory or the message.
	mine.send({ type: "transaction", transaction: { ...add("afterWake"), author: "someone else" } });
	const entry = (await until(() => mine.messages.find((message) => message.type === "transaction" && message.entry.id === "t-afterWake"), "the Transaction after the wake")).entry;
	assert.equal(entry.author, "sync-ada");
	const presence = mine.messages.filter((message) => message.type === "presence").at(-1).people;
	assert.deepEqual(presence.map((person) => person.username), ["sync-ada"]);
	assert.notEqual((await cloudStatus(id)).instance, before.instance, "it really was woken afresh");
	// The peer socket still syncs: the room reloaded from storage, the peer started from a fresh sync state.
	await until(() => here.messages.some((message) => message.type === "transaction" && message.entry.operations.some((operation) => operation.path[1] === "afterWake")), "the edit reaching the Local tab", 100);
	await edit(localUrl, id, "afterWakeLocal");
	await hasNodes(cloudUrl, id, ada, "afterWake", "afterWakeLocal");
	mine.close();
	here.close();
});

test("a tab moving its view (pan, zoom, selection) does not bump the Document's updated, nor wake the object for a snapshot", async () => {
	const id = await ada.create("only looked at");
	const updated = async () => (await ada.json("/api/documents/details")).find((entry) => entry.id === id).updated;
	const before = await updated();
	const mine = await tab(cloudUrl, id, ada);
	await mine.ready();
	for (const x of [1, 2, 3]) mine.send({ type: "view", view: { pan: { x, y: 0 }, selection: { nodes: [], edges: [], ties: [] } } });
	await sleep(11_000); // longer than the snapshot alarm
	assert.equal(await updated(), before);
	mine.close();
});
