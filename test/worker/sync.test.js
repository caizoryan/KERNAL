// Two whole Workers in Miniflare, the first pointed at the second as its peer (PEER binding, no
// authentication yet): a Document made on the local Worker reaches the cloud one, and edits made on either
// side, while the other is not looking, converge.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";

// Both Workers run in one harness. The local one reaches the cloud one through a service binding
// called PEER (a Worker in Miniflare cannot open a websocket to another harness's URL; under
// `wrangler dev` PEER is the other Worker's URL, see worker-dev.test.js).
const base = { main: "worker/index.js", compatibility_date: "2026-11-15", assets: { directory: ".", binding: "ASSETS", html_handling: "none", not_found_handling: "none" }, durable_objects: { bindings: [{ name: "DOCUMENT", class_name: "DocumentObject" }, { name: "INDEX", class_name: "DocumentIndex" }] }, migrations: [{ tag: "v1", new_sqlite_classes: ["DocumentObject"] }, { tag: "v2", new_sqlite_classes: ["DocumentIndex"] }], r2_buckets: ["COMPONENT_FILES", "PREVIEWS", "FONTS"].map((binding) => ({ binding, bucket_name: binding.toLowerCase().replaceAll("_", "-") })) };
const server = createTestHarness({
	workers: [
		{ config: { ...base, name: "local", services: [{ binding: "PEER", service: "cloud" }] } },
		{ config: { ...base, name: "cloud", routes: ["cloud.localhost/*"] } },
	],
});
let localUrl;
let cloudUrl;
before(async () => {
	localUrl = (await server.listen()).url;
	cloudUrl = new URL(localUrl);
	cloudUrl.hostname = "cloud.localhost";
});
after(() => server.close());

async function tab(url, id, name) {
	const socket = new WebSocket(new URL(`/ws?document=${id}`, url.href.replace("http", "ws")));
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket failed")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer: name }));
	return {
		messages,
		send: (message) => socket.send(JSON.stringify(message)),
		close: () => socket.close(),
		entries: () => messages.filter((message) => message.type === "transaction").map((message) => message.entry),
	};
}

async function until(find, what) {
	for (let tries = 0; tries < 200; tries++) {
		const found = await find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`timed out waiting for ${what}`);
}

const add = (id, key) => ({ id, name: "add node", author: "t", operations: [{ type: "insert", path: ["nodes", key], value: { component: "core/number", x: 0, y: 0, data: {} } }] });

// A Document's nodes as a fresh tab on `url` sees them, or null if it has no such Document there.
async function nodes(url, id) {
	const viewer = await tab(url, id, "reader");
	try {
		await until(() => viewer.messages.length, "an answer");
		return viewer.messages.find((message) => message.type === "document")?.document.nodes ?? null;
	} finally {
		viewer.close();
	}
}

test("a Document made on the local Worker reaches its peer, and edits on either side reach the other", async () => {
	const { id } = await (await fetch(new URL("/api/documents", localUrl), { method: "POST", body: "{}" })).json();
	const here = await tab(localUrl, id, "a");
	await until(() => here.messages.some((message) => message.type === "document"), "the Document");
	here.send({ type: "transaction", transaction: add("t1", "fromLocal") });
	await until(() => here.entries().length, "the Transaction");

	await until(async () => (await nodes(cloudUrl, id))?.fromLocal, "the Document on the cloud Worker");

	const there = await tab(cloudUrl, id, "b");
	await until(() => there.messages.some((message) => message.type === "document"), "the cloud copy");
	there.send({ type: "transaction", transaction: add("t2", "fromCloud") });
	await until(() => there.entries().length, "the cloud Transaction");

	const merge = await until(() => here.entries().find((entry) => entry.name === "merge"), "the merge on the local tab");
	assert.deepEqual(merge.operations.map((operation) => operation.path), [["nodes", "fromCloud"]]);
	assert.equal((await nodes(localUrl, id)).fromCloud !== undefined, true);
	here.close();
	there.close();
});
