// The Local server syncs the Account's Library (ticket 20), whole, in Miniflare: a cloud Worker (MODE=cloud, D1, Better Auth,
// API keys), a Local Worker (MODE=local) that has the cloud's address and one of the Account's API keys, and a gate between
// them (test/support/gate-worker.js) that can cut the connection. Components are written through each side's MCP endpoint
// (the cloud's takes the key), as an agent would.
//
// Under test: a Draft file written in the cloud reaches the Local server and one written here reaches the cloud; a version
// taken here is in the cloud under the same id; a file changed on both sides while apart keeps both texts on both sides and
// leaves a `conflict` notice; a version uploaded under someone else's name is refused; syncing again changes nothing.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const KEY = "lpk_" + "l".repeat(43);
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
	vars: { CLOUD_KEY: KEY },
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
let cloud; // agents on the cloud's and the Local server's MCP endpoints
let here;

before(async () => {
	cloudUrl = (await server.listen()).url;
	[localUrl, gateUrl] = ["local", "gate"].map((host) => Object.assign(new URL(cloudUrl), { hostname: `${host}.localhost` }));
	const { DB } = await server.getWorker("local-publisher").getEnv();
	for (const file of readdirSync("migrations").sort()) {
		const statements = readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((statement) => statement.trim()).filter(Boolean);
		for (const statement of statements) await DB.prepare(statement).run();
	}
	// Ada's account and her API key, the one the Local server is configured with (only its hash is kept).
	const cookies = new Map();
	const step = async (path, init = {}) => {
		const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
		const response = await fetch(at(cloudUrl, path), { redirect: "manual", ...init, headers: { origin: cloudUrl.origin, ...(cookie && { cookie }), ...init.headers } });
		for (const line of response.headers.getSetCookie?.() ?? []) {
			const [pair] = line.split(";");
			cookies.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
		}
		return response;
	};
	const email = "libsync-ada@example.com";
	assert.equal((await step("/api/auth/sign-in/magic-link", { method: "POST", ...json({ email, callbackURL: "/" }) })).status, 200);
	const { url: link } = await (await fetch(at(cloudUrl, `/api/dev/last-link?email=${encodeURIComponent(email)}`))).json();
	await step(new URL(link).pathname + new URL(link).search);
	assert.equal((await step("/api/account/username", { method: "POST", ...json({ username: "libsync-ada" }) })).status, 200);
	const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(KEY)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
	const account = (await DB.prepare('SELECT id FROM "user" WHERE email = ?').bind(email).first()).id;
	await DB.prepare("INSERT INTO api_keys (id, account, name, prefix, hash, created) VALUES (?, ?, ?, ?, ?, ?)").bind("k1", account, "laptop", KEY.slice(0, 8), hash, new Date().toISOString()).run();
	cloud = await agent(cloudUrl, KEY);
	assert.equal((await syncNow()).username, "libsync-ada"); // the Local server learns its Account's name before anything is written
	here = await agent(localUrl);
});
after(async () => {
	await cloud?.close();
	await here?.close();
	await server.close();
});

const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const at = (base, path) => new URL(path, base);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const connection = (online) => fetch(at(gateUrl, `/__gate?online=${online ? 1 : 0}`));
const syncNow = async () => (await fetch(at(localUrl, "/api/sync"), { method: "POST" })).json();
const status = async () => (await fetch(at(localUrl, "/api/sync"))).json();

async function until(find, what, tries = 100) {
	for (let attempt = 0; attempt < tries; attempt++) {
		const found = await find();
		if (found) return found;
		await sleep(50);
	}
	throw new Error(`timed out waiting for ${what}`);
}

// An agent on one of the servers' MCP endpoints (the cloud's needs the key).
async function agent(base, key) {
	const client = new Client({ name: "test-agent", version: "0" });
	await client.connect(new StreamableHTTPClientTransport(at(base, "/mcp"), key ? { requestInit: { headers: { authorization: `Bearer ${key}` } } } : undefined));
	const call = async (name, args = {}) => {
		const result = await client.callTool({ name, arguments: args });
		const text = result.content.find((part) => part.type === "text")?.text ?? "";
		if (result.isError) throw new Error(text);
		return /^[\[{]|^null$/.test(text) ? JSON.parse(text) : text;
	};
	return { call, close: () => client.close(), read: (path) => call("read_file", { path }).then((text) => (text.startsWith('"') ? JSON.parse(text) : text), () => null), /* a file is read as a JSON string */ list: async (path) => (await call("list_files", { path })).map((entry) => entry.path) };
}
const cloudApi = (path, init) => fetch(at(cloudUrl, path), { ...init, headers: { authorization: `Bearer ${KEY}`, ...init?.headers } });

test("a Draft file written in the cloud reaches the Local server, and one written here reaches the cloud", async () => {
	await cloud.call("write_file", { path: "libsync-ada/ribbon/ribbon.js", text: "from the cloud" });
	await cloud.call("write_file", { path: "libsync-ada/ribbon/media/notes.txt", text: "deep" });
	await syncNow();
	assert.equal(await here.read("libsync-ada/ribbon/ribbon.js"), "from the cloud");
	assert.equal(await here.read("libsync-ada/ribbon/media/notes.txt"), "deep");

	await here.call("write_file", { path: "libsync-ada/made-here/made-here.js", text: "from here" });
	await here.call("write_file", { path: "libsync-ada/ribbon/ribbon.js", text: "edited here" });
	await syncNow();
	assert.equal(await cloud.read("libsync-ada/made-here/made-here.js"), "from here");
	assert.equal(await cloud.read("libsync-ada/ribbon/ribbon.js"), "edited here");

	// Removing a file or a whole component is synced too.
	await cloud.call("remove_file", { path: "libsync-ada/ribbon/media/notes.txt" });
	await here.call("remove_file", { path: "libsync-ada/made-here" });
	await syncNow();
	assert.equal(await here.read("libsync-ada/ribbon/media/notes.txt"), null);
	assert.ok(!(await cloud.list("libsync-ada")).includes("libsync-ada/made-here"));
	assert.equal((await status()).notices.length, 0, "no conflicts so far");
});

test("a version taken here is in the cloud with the same id, and a version made there arrives here", async () => {
	await here.call("write_file", { path: "libsync-ada/taken/taken.js", text: "export const v = 1;\n" });
	const { id } = await (await fetch(at(localUrl, "/api/documents"), { method: "POST", ...json({ name: "uses taken" }) })).json();
	await here.call("apply_transaction", { document: id, edit: "addNode", args: [{ id: "n1", component: "libsync-ada/taken", x: 0, y: 0 }] });
	const reloaded = await here.call("reload_components", { document: id });
	const version = reloaded.updated["libsync-ada/taken"];
	assert.match(version, /^[0-9a-f]{64}$/);
	assert.equal((await cloudApi(`/api/library/versions/${version}`)).status, 404, "the cloud has not seen it yet");

	await syncNow();
	const there = await (await cloudApi(`/api/library/versions/${version}`)).json();
	assert.equal(there.record.id, version);
	assert.equal(there.record.author, "libsync-ada");
	assert.deepEqual(there.files, { "taken.js": "export const v = 1;\n" });
	const state = await (await cloudApi("/api/library/state")).json();
	assert.deepEqual(state.components["libsync-ada/taken"].versions, [version]);
	assert.equal(state.components["libsync-ada/taken"].taken, version);

	// A component given a version in the cloud: the version and the record reach here.
	await cloud.call("write_file", { path: "libsync-ada/cloudy/cloudy.js", text: "export const v = 2;\n" });
	const cloudDocument = (await (await cloudApi("/api/documents", { method: "POST", ...json({ name: "cloud uses cloudy" }) })).json()).id;
	await cloud.call("apply_transaction", { document: cloudDocument, edit: "addNode", args: [{ id: "n1", component: "libsync-ada/cloudy", x: 0, y: 0 }] });
	const made = (await cloud.call("reload_components", { document: cloudDocument })).updated["libsync-ada/cloudy"];
	await syncNow();
	const mine = await here.call("list_files", { path: "libsync-ada/cloudy" });
	assert.ok(mine.some((entry) => entry.path.endsWith("cloudy.js")));
	const record = await (await fetch(at(localUrl, `/api/versions/${made}`))).json();
	assert.equal(record.author, "libsync-ada", "the version is in this server's store");
});

test("a file changed on both sides while apart keeps both texts on both sides, and the person is told", async () => {
	await cloud.call("write_file", { path: "libsync-ada/shared/shared.js", text: "base" });
	await cloud.call("write_file", { path: "libsync-ada/shared/other.js", text: "other base" });
	await syncNow();
	assert.equal(await here.read("libsync-ada/shared/shared.js"), "base");

	await connection(false);
	await here.call("write_file", { path: "libsync-ada/shared/shared.js", text: "local text" });
	await here.call("write_file", { path: "libsync-ada/shared/other.js", text: "other changed here only" });
	await cloud.call("write_file", { path: "libsync-ada/shared/shared.js", text: "cloud text" });
	assert.equal((await syncNow()).state, "offline");
	assert.equal(await cloud.read("libsync-ada/shared/shared.js"), "cloud text", "nothing crossed while apart");
	await connection(true);
	assert.equal((await syncNow()).state, "synced");

	for (const side of [cloud, here]) {
		assert.equal(await side.read("libsync-ada/shared/shared.js"), "cloud text");
		assert.equal(await side.read("libsync-ada/shared/other.js"), "other changed here only");
		const copies = (await side.list("libsync-ada/shared")).filter((path) => /shared\.conflict-local-\d{8}-\d{6}\.js$/.test(path));
		assert.equal(copies.length, 1, "one copy beside the file");
		assert.equal(await side.read(copies[0]), "local text");
	}
	const notices = (await status()).notices.filter((notice) => notice.kind === "conflict");
	assert.equal(notices.length, 1);
	assert.equal(notices[0].original, "libsync-ada/shared");
	assert.equal(notices[0].name, "libsync-ada/shared/shared.js");
	assert.match(notices[0].copy, /^libsync-ada\/shared\/shared\.conflict-local-\d{8}-\d{6}\.js$/);
	assert.ok(notices[0].message.includes("libsync-ada/shared/shared.js") && notices[0].message.includes(notices[0].copy), notices[0].message);
	assert.equal((await fetch(at(localUrl, `/api/sync/notices/${notices[0].id}/dismiss`), { method: "POST" })).status, 204);

	// An agent resolves it with the file tools: write the text it wants, remove the copy; both sides follow.
	await here.call("write_file", { path: "libsync-ada/shared/shared.js", text: "resolved" });
	await here.call("remove_file", { path: notices[0].copy });
	await syncNow();
	for (const side of [cloud, here]) {
		assert.equal(await side.read("libsync-ada/shared/shared.js"), "resolved");
		assert.deepEqual((await side.list("libsync-ada/shared")).filter((path) => path.includes("conflict")), []);
	}
	assert.equal((await status()).notices.length, 0, "resolving it is no new conflict");
});

test("syncing again changes nothing: no new copies, no new notices", async () => {
	const before = await (await cloudApi("/api/library/state")).json();
	const files = await here.list("libsync-ada/shared");
	await syncNow();
	await syncNow();
	assert.deepEqual(await (await cloudApi("/api/library/state")).json(), before);
	assert.deepEqual(await here.list("libsync-ada/shared"), files);
	assert.equal((await status()).notices.length, 0);
});

test("a version uploaded under someone else's name is refused, and a made-up one is not stored", async () => {
	const post = (body) => cloudApi("/api/library/versions", { method: "POST", ...json(body) });
	const record = { id: "a".repeat(64), component: "libsync-bea/x", parent: null, author: "libsync-bea", time: 1, files: { "x.js": "b".repeat(64) } };
	assert.equal((await post({ record, files: { "x.js": "code" } })).status, 403, "not its author");
	assert.equal((await post({ record: { ...record, author: "libsync-ada" }, files: { "x.js": "code" } })).status, 400, "its content does not match its id");
	assert.equal((await cloudApi(`/api/library/versions/${record.id}`)).status, 404);
	assert.equal((await fetch(at(cloudUrl, "/api/library/state"))).status, 401, "no key, no Library");
	assert.equal((await fetch(at(cloudUrl, "/api/library/versions"), { method: "POST", ...json({ record, files: {} }) })).status, 401);
});

// ADR 0036: each server publishes Core from its own history, so a Core version a Document holds may be one only one side made.
const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
// `files` as a Core version of `component` whose id has a parent in it, as Core versions had before ADR 0036, stored on a side.
async function oldCoreVersion(side, component, files, parent) {
	const { createVersionStore } = await import("../../library/version-store.js");
	const { createR2Blobs } = await import("../../worker/r2-blobs.js");
	const hashes = {};
	for (const path of Object.keys(files).sort()) hashes[path] = await sha256(files[path]);
	const record = { id: await sha256(JSON.stringify([component, parent, "core", hashes])), component, parent, author: "core", time: 1, files: hashes };
	const { COMPONENT_FILES } = await server.getWorker(side).getEnv();
	await createVersionStore({ blobs: createR2Blobs(COMPONENT_FILES) }).importVersion(record, files);
	return record;
}
const coreFilesOf = async (base, component) => {
	const { id } = (await (await fetch(at(base, "/api/component-versions"))).json())[component];
	return (await (await cloudApi(`/api/library/versions/${id}`)).json()).files;
};

test("a Core version a Local Document holds reaches the cloud when the cloud has the same code, and one the cloud holds reaches here", async () => {
	const files = await coreFilesOf(cloudUrl, "core/add");
	const madeHere = await oldCoreVersion("local", "core/add", files, "b".repeat(64));
	assert.equal((await cloudApi(`/api/versions/${madeHere.id}`)).status, 404, "the cloud never made it");

	const { id } = await (await fetch(at(localUrl, "/api/documents"), { method: "POST", ...json({ name: "holds an old Core add" }) })).json();
	await here.call("apply_transaction", { document: id, edit: "addNode", args: [{ id: "n1", component: "core/add", x: 0, y: 0 }] });
	await here.call("apply_transaction", { document: id, operations: [{ type: "set", path: ["components", "core/add"], value: madeHere.id }] });
	await syncNow();
	await until(async () => (await cloudApi(`/api/versions/${madeHere.id}`)).ok, "the cloud to have the Local server's Core version");
	assert.deepEqual((await (await cloudApi(`/api/library/versions/${madeHere.id}`)).json()).files, files);

	// The other way: a cloud Document holds a Core version this server never made.
	const madeThere = await oldCoreVersion("local-publisher", "core/add", files, "c".repeat(64));
	const there = (await (await cloudApi("/api/documents", { method: "POST", ...json({ name: "cloud holds an old Core add" }) })).json()).id;
	await cloud.call("apply_transaction", { document: there, edit: "addNode", args: [{ id: "n1", component: "core/add", x: 0, y: 0 }] });
	await cloud.call("apply_transaction", { document: there, operations: [{ type: "set", path: ["components", "core/add"], value: madeThere.id }] });
	await syncNow();
	await until(async () => (await fetch(at(localUrl, `/api/versions/${madeThere.id}`))).ok, "this server to have the cloud's Core version");
});

test("a Core version whose code the cloud was never deployed with is refused", async () => {
	const files = { ...(await coreFilesOf(cloudUrl, "core/add")) };
	const main = Object.keys(files).find((path) => path.endsWith(".js"));
	files[main] += "\n// changed here only\n";
	const hashes = {};
	for (const path of Object.keys(files).sort()) hashes[path] = await sha256(files[path]);
	const record = { id: await sha256(JSON.stringify(["core", "core/add", hashes])), component: "core/add", parent: null, author: "core", time: 1, files: hashes };
	const sent = await cloudApi("/api/library/versions", { method: "POST", ...json({ record, files }) });
	assert.equal(sent.status, 403);
	assert.equal((await cloudApi(`/api/versions/${record.id}`)).status, 404);
});
