// Two Workers synchronize actual Automerge copies across HTTP and a live on-open peer link.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, wranglerDev } from "../support/wrangler-dev.js";
import { authFixture, sessionCookie } from "../support/auth.js";

const states = [];
const headers = { "content-type": "application/json" };
const ann = { cookie: sessionCookie("ann-sync") };
const bob = { cookie: sessionCookie("bob-sync") };
let local, cloud, id;
const request = (server, path, { body, method = body === undefined ? "GET" : "POST", auth = {} } = {}) =>
	fetch(server.url + path, { method, headers: { ...headers, ...auth }, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (response, status = 200) => {
	assert.equal(response.status, status, await response.clone().text());
	return response.json();
};
const add = (name) => ({ name: `Add ${name}`, operations: [{ type: "insert", path: ["nodes", name], value: { component: "core/number", data: { value: 1 } } }] });
const transaction = (server, auth, id, node) => request(server, `/api/documents/${id}/transactions`, { auth, body: add(node) }).then(json);
const sync = () => request(local, "/api/sync", { body: {} }).then(json);

function setup(prefix) {
	const state = mkdtempSync(join(tmpdir(), prefix));
	states.push(state);
	execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: root, stdio: "ignore" });
	return state;
}

before(async () => {
	const cloudState = setup("lp-sync-cloud-");
	const localState = setup("lp-sync-local-");
	const now = "2025-01-01T00:00:00.000Z";
	const seed = ["ann", "bob"].map((name) => `insert into "user" (id,name,email,emailVerified,createdAt,updatedAt,username) values ('${name}','${name}','${name}@example.test',1,'${now}','${now}','${name}'); insert into session values ('s-${name}','2999-01-01T00:00:00.000Z','${name}-sync','${now}','${now}',null,null,'${name}');`).join(" ");
	execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", cloudState, "--command", seed], { cwd: root, stdio: "ignore" });
	cloud = await wranglerDev(cloudState, { vars: authFixture });
	const { key } = await json(await request(cloud, "/api/keys", { auth: ann, body: { name: "Local sync" } }), 201);
	local = await wranglerDev(localState, { vars: { MODE: "local", CLOUD_URL: cloud.url, CLOUD_KEY: key } });
});

after(async () => {
	await local?.stop();
	await cloud?.stop();
	for (const state of states) rmSync(state, { recursive: true, force: true });
});

async function tab(server, id, auth = {}) {
	const socket = new WebSocket(`${server.url.replace("http", "ws")}/ws/${id}`, { headers: auth });
	const backlog = [];
	let notify;
	socket.onmessage = ({ data }) => { backlog.push(JSON.parse(data)); notify?.(); };
	await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
	return {
		close: () => socket.close(),
		next: async (matches, timeout = 6000) => {
			const end = Date.now() + timeout;
			while (Date.now() < end) {
				const at = backlog.findIndex(matches);
				if (at >= 0) return backlog.splice(at, 1)[0];
				await new Promise((resolve) => {
					const timer = setTimeout(resolve, end - Date.now());
					notify = () => { clearTimeout(timer); resolve(); };
				});
			}
			throw new Error(`no matching browser message; got ${backlog.map(({ type }) => type).join(", ")}`);
		},
	};
}

test("manual diff sync registers a local Document, and skips it when heads match", async () => {
	({ id } = await json(await request(local, "/api/documents", { body: { name: "Local poster" } }), 201));
	await transaction(local, {}, id, "localInitial");
	const first = await sync();
	assert.deepEqual(first.errors, []);
	assert.equal(first.synced, 1);
	assert.deepEqual((await json(await request(cloud, "/api/documents", { auth: ann }))).documents.map(({ id }) => id), [id]);
	const second = await sync();
	assert.equal(second.synced, 0);
	assert.equal(second.pulled, 0);
	const cloudTab = await tab(cloud, id, ann);
	try { assert.ok((await cloudTab.next(({ type }) => type === "document")).document.nodes.localInitial); }
	finally { cloudTab.close(); }
});

test("an open Local Document exchanges Automerge changes in both directions", async () => {
	await json(await request(local, `/api/bootstrap?document=${id}`));
	const localTab = await tab(local, id);
	const cloudTab = await tab(cloud, id, ann);
	try {
		await transaction(cloud, ann, id, "cloudLive");
		assert.ok((await localTab.next(({ type, document }) => type === "sync" && document.nodes.cloudLive)).document.nodes.localInitial);
		await transaction(local, {}, id, "localLive");
		assert.ok((await cloudTab.next(({ type, document }) => type === "sync" && document.nodes.localLive)).document.nodes.cloudLive);
	} finally { localTab.close(); cloudTab.close(); }
});

test("offline edits are merged while edit holds and forked before rebuilding after loss of edit", async () => {
	const shared = await json(await request(cloud, "/api/documents", { auth: bob, body: { name: "Shared poster" } }), 201);
	const path = `/api/documents/${shared.id}`;
	const role = (role) => request(cloud, `${path}/roles/ann`, { auth: bob, method: "PUT", body: { role } }).then(json);
	await role("edit");
	await json(await request(local, `/api/bootstrap?document=${shared.id}`));
	await transaction(local, {}, shared.id, "localOffline");
	await transaction(cloud, bob, shared.id, "cloudOffline");
	const merged = await sync();
	assert.deepEqual(merged.errors, []);
	assert.equal(merged.synced, 1);
	await transaction(local, {}, shared.id, "preserveMe");
	await role("view");
	const recovered = await sync();
	assert.deepEqual(recovered.errors, []);
	assert.equal(recovered.forks.length, 1);
	assert.match(recovered.forks[0].name, /Shared poster \(offline copy\)/);
	const fork = await tab(local, recovered.forks[0].id);
	const original = await tab(local, shared.id);
	try {
		assert.ok((await fork.next(({ type }) => type === "document")).document.nodes.preserveMe);
		const originalDoc = await original.next(({ type }) => type === "document");
		assert.equal(originalDoc.canEdit, false);
		assert.equal(originalDoc.document.nodes.preserveMe, undefined);
		assert.ok(originalDoc.document.nodes.localOffline);
		assert.ok(originalDoc.document.nodes.cloudOffline);
	} finally { fork.close(); original.close(); }
});

test("Library sync copies immutable versions and preserves simultaneous local edits", async () => {
	const component = "ann/testcard";
	const path = `${component}/testcard.js`;
	const write = (server, text, auth) => request(server, "/api/library/write", { auth, body: { path, text } }).then(json);
	const read = (server, path, auth) => request(server, `/api/library/read?path=${encodeURIComponent(path)}`, { auth }).then(json).then(({ result }) => result);
	await write(cloud, "export const revision = 1;", ann);
	const { result: published } = await json(await request(cloud, "/api/library/publish", { auth: ann, body: { name: component, manifest: { schema: {}, inputs: {}, outputs: {}, handles: false, time: false } } }));
	assert.deepEqual((await sync()).errors, []);
	assert.equal((await read(local, path)).text, "export const revision = 1;");
	assert.equal(await (await fetch(`${local.url}/versions/${published.id}/testcard.js`)).text(), "export const revision = 1;");
	await write(cloud, "export const revision = 2;", ann);
	await write(local, "export const revision = 3;");
	const conflict = await sync();
	assert.deepEqual(conflict.errors, []);
	assert.equal(conflict.conflicts, 1);
	assert.equal((await read(local, path)).text, "export const revision = 2;");
	const { result: listed } = await json(await request(local, `/api/library/ls?path=${encodeURIComponent(component)}`));
	const copy = listed.find(({ path }) => /testcard\.conflict-local-.+\.js$/.test(path));
	assert.ok(copy);
	assert.equal((await read(local, copy.path)).text, "export const revision = 3;");
	assert.equal((await sync()).conflicts, 0);
});

test("Sync All refreshes the cloud Account's Trust", async () => {
	await json(await request(cloud, "/api/trust", { auth: ann, body: { account: "bob" } }));
	await sync();
	const after = await json(await request(local, "/api/bootstrap"));
	assert.ok(after.trusted.includes("bob"));
});

test("opening a shared Document copies the other Account's pinned version", async () => {
	const name = "bob/shared-card";
	const entry = "shared-card.js";
	const source = "export const outputs = {};";
	await json(await request(cloud, "/api/library/write", { auth: bob, body: { path: `${name}/${entry}`, text: source } }));
	const { result: record } = await json(await request(cloud, "/api/library/publish", { auth: bob, body: { name, manifest: { schema: {}, inputs: {}, outputs: {}, handles: false, time: false } } }));
	const { id } = await json(await request(cloud, "/api/documents", { auth: bob, body: { name: "Shared card" } }), 201);
	const path = `/api/documents/${id}`;
	await json(await request(cloud, `${path}/components`, { auth: bob, body: { name, version: record.id } }));
	await json(await request(cloud, `${path}/roles/ann`, { auth: bob, method: "PUT", body: { role: "view" } }));
	assert.equal((await json(await request(local, `/api/bootstrap?document=${id}`))).document.role, "view");
	assert.equal(await (await fetch(`${local.url}/versions/${record.id}/${entry}`)).text(), source);
	const { components } = await json(await request(local, `${path}/components`));
	assert.equal(components[0].version, record.id);
	assert.equal(components[0].trusted, true);
});

test("a remotely deleted Document keeps unsynchronized local edits in a copy", async () => {
	const { id } = await json(await request(cloud, "/api/documents", { auth: ann, body: { name: "Deleted from cloud" } }), 201);
	const cloudPath = `/api/documents/${id}`;
	await json(await request(local, `/api/bootstrap?document=${id}`));
	await transaction(local, {}, id, "offlineAfterDelete");
	await json(await request(cloud, cloudPath, { auth: ann, method: "DELETE" }));
	const recovered = await sync();
	assert.deepEqual(recovered.errors, []);
	const saved = recovered.forks.find((fork) => fork.original === id);
	assert.ok(saved);
	const copy = await tab(local, saved.id);
	try {
		assert.ok((await copy.next(({ type }) => type === "document")).document.nodes.offlineAfterDelete);
		assert.equal((await json(await request(local, `/api/bootstrap?document=${id}`))).document, null);
	} finally {
		copy.close();
	}
});
