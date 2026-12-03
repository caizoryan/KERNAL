import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, wranglerDev } from "../support/wrangler-dev.js";
import { authFixture, sessionCookie } from "../support/auth.js";

let state, server, documentId;
const accounts = { ann: "ann-session", bob: "bob-session", cat: "cat-session", dan: "dan-session" };
const d1 = (sql) => execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", state, "--command", sql], { cwd: root, stdio: "ignore" });
const as = (name) => ({ cookie: sessionCookie(accounts[name]) });
const api = (name, path, body, method = body ? "POST" : "GET") => fetch(`${server.url}${path}`, { method, headers: { ...as(name), "content-type": "application/json" }, body: body && JSON.stringify(body) });

// A tab: a WebSocket that keeps what it received.
async function tab(name, viewer, id = documentId) {
	const socket = new WebSocket(`${server.url.replace("http", "ws")}/ws/${id}?viewer=${viewer}`, { headers: as(name) });
	const received = [];
	const waiting = [];
	socket.onmessage = ({ data }) => {
		received.push(JSON.parse(data));
		for (const wake of waiting.splice(0)) wake();
	};
	await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = () => reject(new Error("socket failed")))));
	return {
		socket,
		received,
		send: (message) => socket.send(JSON.stringify(message)),
		async next(type, matches = () => true) {
			for (;;) {
				const at = received.findIndex((message) => message.type === type && matches(message));
				if (at >= 0) return received.splice(at, 1)[0];
				await new Promise((resolve, reject) => (waiting.push(resolve), setTimeout(() => reject(new Error(`no ${type}`)), 8000)));
			}
		},
	};
}

before(async () => {
	state = mkdtempSync(join(tmpdir(), "lp-document-"));
	execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: root, stdio: "ignore" });
	const users = Object.keys(accounts).map((name) => `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt, username) values ('${name}', '${name}', '${name}@x', 1, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z', '${name}');`).join(" ");
	const sessions = Object.entries(accounts).map(([name, token]) => `insert into session values ('s-${name}', '2999-01-01T00:00:00.000Z', '${token}', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z', null, null, '${name}');`).join(" ");
	d1(users + sessions);
	server = await wranglerDev(state, { vars: authFixture });
	documentId = (await (await api("ann", "/api/documents", { name: "Test" })).json()).id;
	d1(`insert into roles values ('${documentId}', 'bob', 'edit', 'ann', 'now'); insert into roles values ('${documentId}', 'dan', 'view', 'ann', 'now');`);
});

after(async () => {
	await server?.stop();
	rmSync(state, { recursive: true, force: true });
});

const add = (id) => ({ name: `add ${id}`, operations: [{ type: "insert", path: ["nodes", id], value: { component: "t/num", x: 1, data: {} } }] });

test("a Transaction from one tab reaches the other, and an undo too", async () => {
	const ann = await tab("ann", "tab-ann");
	const bob = await tab("bob", "tab-bob");
	const opened = await ann.next("document");
	assert.deepEqual(opened.document, { nodes: {}, edges: {}, components: {} });
	assert.equal(opened.canEdit, true);

	ann.send({ type: "transaction", transaction: { id: "t1", ...add("n1") } });
	const seen = await bob.next("transaction");
	assert.equal(seen.entry.name, "add n1");
	assert.equal(seen.entry.author, "ann");
	assert.equal((await ann.next("transaction")).id, "t1");

	ann.send({ type: "undo" });
	const undone = await bob.next("transaction", ({ entry }) => entry.undoes);
	assert.equal(undone.entry.name, "undo add n1");
	assert.deepEqual((await api("ann", `/api/documents/${documentId}/transactions`, add("n2")).then((res) => res.json())).entry.operations[0].path, ["nodes", "n2"]);
	ann.socket.close();
	bob.socket.close();
});

test("presence and cursors reach the other tab", async () => {
	const ann = await tab("ann", "p-ann");
	const bob = await tab("bob", "p-bob");
	const people = await ann.next("presence", ({ people }) => people.length === 2);
	assert.deepEqual(people.people.map((person) => person.account), ["ann", "bob"]);
	bob.send({ type: "cursor", at: { x: 3, y: 4 } });
	assert.deepEqual((await ann.next("cursor")).at, { x: 3, y: 4 });
	bob.send({ type: "view", view: { mode: "tune", pan: { x: 1, y: 2 }, zoom: 2, selection: { nodes: ["n1"], edges: [] } } });
	assert.deepEqual((await ann.next("presence", ({ people }) => people[1]?.selection.nodes.length)).people[1].selection.nodes, ["n1"]);
	ann.send({ type: "follow", account: "bob" });
	assert.deepEqual((await ann.next("camera")).camera, { pan: { x: 1, y: 2 }, zoom: 2 });
	ann.socket.close();
	bob.socket.close();
});

test("a view-only Account sees the Document but its Transactions are rejected", async () => {
	const dan = await tab("dan", "d-dan");
	assert.equal((await dan.next("document")).canEdit, false);
	dan.send({ type: "transaction", transaction: { id: "t9", ...add("nope") } });
	assert.equal((await dan.next("rejected")).id, "t9");
	dan.socket.close();
});

test("a viewer RPC with no browser connected returns a clear error; with one, it is asked", async () => {
	const none = await api("ann", `/api/documents/${documentId}/outputs`);
	assert.equal(none.status, 400);
	assert.match((await none.json()).error, /no viewer connected/);

	const ann = await tab("ann", "r-ann");
	const pending = api("ann", `/api/documents/${documentId}/outputs`);
	const request = await ann.next("request");
	assert.equal(request.method, "getOutputs");
	ann.send({ type: "response", id: request.id, result: { n1: 1 } });
	assert.deepEqual(await (await pending).json(), { n1: 1 });
	ann.socket.close();
});

test("requests without permission are refused", async () => {
	assert.equal((await fetch(`${server.url}/api/documents`)).status, 401);
	assert.equal((await api("cat", `/api/documents/${documentId}/undo`, {})).status, 404);
	assert.equal((await api("dan", `/api/documents/${documentId}/transactions`, add("x"))).status, 403);
	assert.equal((await api("ann", `/api/documents/${documentId}/transactions`, { name: "bad", operations: [{ type: "remove", path: ["nodes", "ghost"] }] })).status, 400);
	await assert.rejects(tab("cat", "c-cat"));
	const listed = await (await api("cat", "/api/documents")).json();
	assert.deepEqual(listed.documents, []);
});

test("link access lets a signed-in Account in at the link's level", async () => {
	d1(`update documents set link = 'view' where id = '${documentId}'`);
	const cat = await tab("cat", "l-cat");
	assert.equal((await cat.next("document")).canEdit, false);
	cat.socket.close();
	assert.equal((await api("cat", `/api/documents/${documentId}/transactions`, add("y"))).status, 403);
});

test("changing a Role reaches open tabs: downgraded, then closed", async () => {
	assert.equal((await api("ann", `/api/documents/${documentId}/link`, { link: "off" }, "PUT")).status, 200);
	const bob = await tab("bob", "role-bob");
	assert.equal((await bob.next("document")).canEdit, true);
	const closed = new Promise((resolve) => (bob.socket.onclose = (event) => resolve(event.code)));
	const role = (value) => api("ann", `/api/documents/${documentId}/roles/bob`, { role: value }, "PUT");
	assert.equal((await role("view")).status, 200);
	assert.equal((await bob.next("access")).canEdit, false);
	bob.send({ type: "transaction", transaction: { id: "t8", ...add("denied") } });
	assert.equal((await bob.next("rejected")).id, "t8");
	assert.equal((await api("bob", `/api/documents/${documentId}/roles/bob`, { role: "edit" }, "PUT")).status, 403); // only the Owner
	assert.equal((await role(null)).status, 200);
	assert.equal(await closed, 4403);
	await role("edit");
});

test("a View state is only read with its own Account's tab id", async () => {
	const ann = await tab("ann", "shared-id");
	await ann.next("view");
	ann.send({ type: "view", view: { mode: "tune", pan: { x: 0, y: 0 }, zoom: 1 } });
	await ann.next("presence"); // the view was taken in
	const bob = await tab("bob", "shared-id");
	assert.equal((await bob.next("view")).view, null);
	bob.send({ type: "view", view: { mode: "graph", pan: { x: 5, y: 5 }, zoom: 1 } });
	const again = await tab("ann", "shared-id");
	assert.equal((await again.next("view")).view.mode, "tune");
	for (const open of [ann, bob, again]) open.socket.close();
});

test("a Transaction that breaks the Document's shape or comes as text/plain is refused", async () => {
	for (const operations of [[{ type: "insert", path: ["zzz"], value: 1 }], [{ type: "insert", path: ["edges", {}], value: 1 }], [{ type: "insert", path: ["nodes", "q"], value: { x: 1 } }]]) {
		assert.equal((await api("ann", `/api/documents/${documentId}/transactions`, { name: "bad", operations })).status, 400);
	}
	const text = await fetch(`${server.url}/api/documents/${documentId}/transactions`, { method: "POST", headers: { ...as("ann"), "content-type": "text/plain" }, body: JSON.stringify(add("t")) });
	assert.equal(text.status, 415);
});

test("commits update the Document's updated time in the list", async () => {
	for (let tries = 0; tries < 20; tries++) {
		const [listed] = (await (await api("ann", "/api/documents")).json()).documents;
		if (listed.updated !== listed.created) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert.fail("updated did not change");
});

test("the Document survives a restart, through compaction and a change larger than one chunk", async () => {
	for (let i = 0; i < 55; i++) await api("ann", `/api/documents/${documentId}/transactions`, add(`m${i}`));
	const big = { component: "t/big", x: 0, y: 0, data: { text: "x".repeat(2_500_000) } };
	const saved = await api("ann", `/api/documents/${documentId}/transactions`, { name: "big", operations: [{ type: "insert", path: ["nodes", "big"], value: big }] });
	assert.equal(saved.status, 200, saved.ok ? undefined : await saved.text());
	await server.stop();
	server = await wranglerDev(state, { vars: authFixture });
	const ann = await tab("ann", "after-restart");
	const { document, position } = await ann.next("document");
	assert.equal(Object.keys(document.nodes).filter((id) => id.startsWith("m")).length, 55);
	assert.equal(document.nodes.big.data.text.length, 2_500_000);
	assert.ok(position >= 56);
	ann.socket.close();
});
