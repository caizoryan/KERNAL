// The Local server syncs Document previews with the cloud (ADR 0022), in Miniflare: a cloud Worker, a Local Worker with an
// API key, and a gate between them that can cut the connection (as in library-sync.test.js).
//
// Under test: a preview saved in the cloud appears here with the same bytes and time; one saved here reaches the cloud; with
// both present the newer wins in both directions; a preview made offline arrives after reconnecting; a view-only shared
// Document's local preview is not pushed, and nothing breaks.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";

const KEY = "lpk_" + "p".repeat(43);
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
let bea;

before(async () => {
	cloudUrl = (await server.listen()).url;
	[localUrl, gateUrl] = ["local", "gate"].map((host) => Object.assign(new URL(cloudUrl), { hostname: `${host}.localhost` }));
	const { DB } = await server.getWorker("local-publisher").getEnv();
	for (const file of readdirSync("migrations").sort()) {
		const statements = readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((statement) => statement.trim()).filter(Boolean);
		for (const statement of statements) await DB.prepare(statement).run();
	}
	await person().join("prev-ada@example.com", "prev-ada");
	bea = await person().join("prev-bea@example.com", "prev-bea");
	const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(KEY)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
	const account = (await DB.prepare('SELECT id FROM "user" WHERE email = ?').bind("prev-ada@example.com").first()).id;
	await DB.prepare("INSERT INTO api_keys (id, account, name, prefix, hash, created) VALUES (?, ?, ?, ?, ?, ?)").bind("k1", account, "laptop", KEY.slice(0, 8), hash, new Date().toISOString()).run();
});
after(() => server.close());

const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const at = (base, path) => new URL(path, base);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const connection = (online) => fetch(at(gateUrl, `/__gate?online=${online ? 1 : 0}`));
const syncNow = async () => (await fetch(at(localUrl, "/api/sync"), { method: "POST" })).json();
const cloudApi = (path, init) => fetch(at(cloudUrl, path), { ...init, headers: { authorization: `Bearer ${KEY}`, ...init?.headers } });

async function until(find, what, tries = 100) {
	for (let attempt = 0; attempt < tries; attempt++) {
		const found = await find();
		if (found) return found;
		await sleep(50);
	}
	throw new Error(`timed out waiting for ${what}`);
}

function person() {
	const cookies = new Map();
	const cookie = () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
	const self = {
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
		create: async (name) => (await (await self.fetch("/api/documents", { method: "POST", ...json({ name }) })).json()).id,
	};
	return self;
}

// A tiny valid PNG: the signature, then `tag` so each one is told apart.
const png = (tag) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(tag)]);
const hex = (bytes) => Buffer.from(bytes).toString("hex");

// A Document made on the cloud (as Ada, through her key) and known to the Local server.
async function document(name) {
	const made = await cloudApi("/api/documents", { method: "POST", ...json({ name }) });
	const id = (await made.json()).id;
	await syncNow();
	await until(async () => (await (await fetch(at(localUrl, "/api/documents/details"))).json()).some((entry) => entry.id === id), "the Document here");
	return id;
}
const put = (base, id, tag, time) => (base === cloudUrl ? cloudApi : (path, init) => fetch(at(localUrl, path), init))(`/api/documents/${id}/preview`, { method: "POST", headers: time === undefined ? {} : { "x-preview-time": String(time) }, body: png(tag) });
const get = async (base, id) => {
	const response = await (base === cloudUrl ? cloudApi(`/api/documents/${id}/preview`) : fetch(at(localUrl, `/api/documents/${id}/preview`)));
	return response.ok ? { bytes: hex(new Uint8Array(await response.arrayBuffer())), time: Number(response.headers.get("x-preview-time")) } : null;
};

test("a preview saved in the cloud appears here with the same bytes and time", async () => {
	const id = await document("from the cloud");
	assert.equal((await put(cloudUrl, id, "cloud-one", 1_000_000)).status, 204);
	await syncNow();
	assert.deepEqual(await get(localUrl, id), { bytes: hex(png("cloud-one")), time: 1_000_000 });
	await syncNow();
	assert.equal((await get(cloudUrl, id)).time, 1_000_000, "nothing changed in the cloud");
});

test("a preview saved here reaches the cloud, with its time", async () => {
	const id = await document("from here");
	assert.equal((await put(localUrl, id, "local-one", 2_000_000)).status, 204);
	await syncNow();
	assert.deepEqual(await get(cloudUrl, id), { bytes: hex(png("local-one")), time: 2_000_000 });
});

test("with both present, the newer wins in both directions", async () => {
	const id = await document("both");
	await put(cloudUrl, id, "cloud-old", 3_000_000);
	await put(localUrl, id, "local-new", 4_000_000);
	await syncNow();
	assert.deepEqual(await get(cloudUrl, id), { bytes: hex(png("local-new")), time: 4_000_000 });
	assert.deepEqual(await get(localUrl, id), { bytes: hex(png("local-new")), time: 4_000_000 });

	await put(cloudUrl, id, "cloud-newer", 5_000_000);
	await syncNow();
	assert.deepEqual(await get(localUrl, id), { bytes: hex(png("cloud-newer")), time: 5_000_000 });
	assert.equal((await get(cloudUrl, id)).bytes, hex(png("cloud-newer")));

	await put(localUrl, id, "local-older", 4_500_000);
	await syncNow();
	assert.equal((await get(localUrl, id)).bytes, hex(png("cloud-newer")), "an older preview does not win");
});

test("the previews listing is { id: time } for what the caller can see, without sign-in on a Local server", async () => {
	const id = await document("listed");
	await put(cloudUrl, id, "listed", 6_000_000);
	const cloudList = await (await cloudApi("/api/documents/previews")).json();
	assert.equal(cloudList[id], 6_000_000);
	const localList = await (await fetch(at(localUrl, "/api/documents/previews"))).json();
	assert.equal(typeof localList, "object");
	assert.equal((await put(cloudUrl, id, "bad", "soon")).status, 400);
});

test("a preview made offline arrives after reconnecting", async () => {
	const id = await document("offline");
	await connection(false);
	assert.equal((await put(localUrl, id, "offline-one", 7_000_000)).status, 204);
	await syncNow();
	await connection(true);
	await syncNow();
	assert.deepEqual(await get(cloudUrl, id), { bytes: hex(png("offline-one")), time: 7_000_000 });
});

test("a view-only shared Document's local preview is not pushed, and nothing breaks", async () => {
	const shared = await bea.create("bea's");
	assert.equal((await bea.fetch(`/api/documents/${shared}/people`, { method: "POST", ...json({ who: "prev-ada", role: "view" }) })).status, 201);
	await syncNow();
	// Opened here (a tab asks for it), so this server holds it.
	await until(async () => {
		const socket = new WebSocket(at(localUrl, `/ws?document=${shared}`).href.replace("http", "ws"));
		const open = await new Promise((resolve) => {
			socket.addEventListener("open", () => resolve(true));
			socket.addEventListener("error", () => resolve(false));
		});
		socket.close();
		return open && (await (await fetch(at(localUrl, "/api/documents/details"))).json()).some((entry) => entry.id === shared);
	}, "the shared Document here", 200);
	const other = await document("a plain one");
	assert.equal((await put(localUrl, shared, "view-only", 8_000_000)).status, 204);
	await put(localUrl, other, "plain", 8_000_000);
	await syncNow();
	assert.equal((await bea.fetch(`/api/documents/${shared}/preview`)).status, 404, "not pushed");
	assert.equal((await get(cloudUrl, other)).time, 8_000_000, "the others went on");
	assert.equal((await get(localUrl, shared)).bytes, hex(png("view-only")), "kept here");
});
