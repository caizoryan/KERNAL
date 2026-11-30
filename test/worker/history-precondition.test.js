import { test } from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";
import * as Automerge from "@automerge/automerge";

async function waitFor(find) {
	for (let tries = 0; tries < 200; tries++) {
		const value = find();
		if (value) return value;
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	throw new Error("timed out waiting for Document room");
}

const insert = (key, value) => ({ type: "insert", path: ["variables", key], value });

test("history mutations cannot reuse a Log position after an offline peer inserts an earlier edit", async (t) => {
	const server = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
	t.after(() => server.close());
	const { url } = await server.listen();
	const at = (path) => new URL(path, url);
	const post = (path, body) => fetch(at(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	const { id } = await (await post("/api/documents", { name: "History preconditions" })).json();
	const path = `/api/documents/${id}`;
	const { DOCUMENT } = await server.getWorker().getEnv();
	const room = DOCUMENT.get(DOCUMENT.idFromName(id));
	const copy = await room.fetch("http://document/copy");
	const base = Automerge.load(new Uint8Array(await copy.arrayBuffer()));
	const offline = { name: "offline edit", author: "peer", operations: [insert("offline", 3)] };
	let peer = Automerge.change(base, { time: 1, message: JSON.stringify(offline) }, (draft) => { draft.variables.offline = 3; });

	const socket = (route) => {
		const address = at(`${route}?document=${id}`);
		address.protocol = "ws:";
		const ws = new WebSocket(address);
		t.after(() => ws.close());
		return ws;
	};
	const viewer = socket("/ws");
	const messages = [];
	viewer.addEventListener("message", (event) => messages.push(JSON.parse(event.data)));
	await new Promise((resolve, reject) => {
		viewer.addEventListener("open", resolve, { once: true });
		viewer.addEventListener("error", reject, { once: true });
	});
	const send = (value) => viewer.send(JSON.stringify(value));
	send({ type: "subscribe", viewer: "editor" });
	await waitFor(() => messages.find((message) => message.type === "document"));
	for (const key of ["first", "second"]) {
		send({ type: "transaction", transaction: { id: key, name: key, author: "editor", operations: [insert(key, 1)] } });
		await waitFor(() => messages.find((message) => message.entry?.id === key));
	}
	async function snapshot(position, id) {
		send({ type: "history", position, id });
		const snapshot = await waitFor(() => messages.find((message) => message.id === id));
		assert.equal(snapshot.type, "history");
		return snapshot;
	}
	const old = await snapshot(1, "old");
	assert.deepEqual(old.document.variables, { first: 1 });

	const sync = socket("/sync");
	sync.binaryType = "arraybuffer";
	let state = Automerge.initSyncState();
	sync.addEventListener("message", (event) => {
		[peer, state] = Automerge.receiveSyncMessage(peer, state, new Uint8Array(event.data));
		const [next, reply] = Automerge.generateSyncMessage(peer, state);
		state = next;
		if (reply) sync.send(reply);
	});
	await waitFor(() => messages.find((message) => message.timeline && message.entry?.position === 3));
	const moved = await snapshot(1, "moved");
	assert.deepEqual(moved.document.variables, { offline: 3 });
	assert.notDeepEqual(old.heads, moved.heads);

	const stale = { position: 1, expectedHeads: old.heads };
	for (const [endpoint, extra] of [
		["restore-history", {}], ["restore-history", { node: "missing" }],
		["branches", { name: "stale branch" }], ["named-versions", { name: "stale name" }],
	]) {
		const response = await post(`${path}/${endpoint}`, { ...stale, ...extra });
		assert.equal(response.status, 409, `${endpoint}: ${await response.clone().text()}`);
		assert.match(await response.text(), /refresh/i);
	}
	assert.deepEqual(await (await fetch(at(`${path}/named-versions`))).json(), []);
	assert.equal((await (await fetch(at(`${path}/branches`))).json()).branches.length, 1);
	const tip = await snapshot(3, "tip");
	assert.deepEqual(tip.document.variables, { first: 1, second: 1, offline: 3 });

	const interleaved = await snapshot(2, "interleaved");
	assert.equal(interleaved.heads.length, 2);
	const branch = (heads, name) => post(`${path}/branches`, { position: 2, expectedHeads: heads, name });
	assert.equal((await branch(interleaved.heads.slice(0, 1), "subset")).status, 409);
	assert.equal((await branch([...interleaved.heads, ...old.heads.filter((head) => !interleaved.heads.includes(head)), ...tip.heads.filter((head) => !interleaved.heads.includes(head))], "superset")).status, 409);
	assert.equal((await branch(interleaved.heads.toReversed(), "same heads")).status, 201);

	const named = await post(`${path}/named-versions`, { name: "now" });
	assert.equal(named.status, 200);
	assert.deepEqual(await named.json(), [{ name: "now", position: 3 }]);
	const fresh = await post(`${path}/restore-history`, { position: 1, expectedHeads: moved.heads });
	assert.equal(fresh.status, 200, await fresh.clone().text());
	assert.deepEqual((await snapshot(5, "restored")).document.variables, { offline: 3 });
});
