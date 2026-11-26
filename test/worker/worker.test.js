// The Worker, whole: wrangler's test harness runs wrangler.jsonc as is (assets, Durable Object,
// SQLite storage) and these tests talk to it over http and real websockets.
// Restart survival under the real `wrangler dev` is in worker-dev.test.js.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";

const server = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
let url;
before(async () => (url = (await server.listen()).url));
after(() => server.close());

const create = async () => (await (await fetch(new URL("/api/documents", url), { method: "POST", body: "{}" })).json()).id;

test("a new Document gets a random id and the Board is served at its URL", async () => {
	const created = await fetch(new URL("/api/documents", url), { method: "POST", body: JSON.stringify({ name: "first" }) });
	assert.equal(created.status, 201);
	const { id } = await created.json();
	assert.match(id, /^[0-9a-f]{32}$/);
	assert.notEqual(id, await create());
	const board = await fetch(new URL(`/d/${id}`, url));
	assert.equal(board.status, 200);
	assert.match(board.headers.get("content-type"), /text\/html/);
	assert.match(await board.text(), /<script/);
	assert.equal((await fetch(new URL("/d/not-an-id", url))).status, 404);
});

test("only allowlisted repository files are served", async () => {
	const [component] = await (await fetch(new URL("/api/components", url))).json();
	for (const path of ["/app/main.js", "/core/operations.js", `/components/${component}`]) {
		assert.equal((await fetch(new URL(path, url))).status, 200, path);
	}
	for (const path of ["/package.json", "/wrangler.jsonc", "/worker/index.js", "/documents/", "/docs/reference/old-board/overview.jpg", "/.git/HEAD"]) {
		assert.equal((await fetch(new URL(path, url))).status, 404, path);
	}
});

test("the manual and its public assets are served by the Worker", async () => {
	const home = await fetch(new URL("/docs", url));
	assert.equal(home.status, 200);
	assert.match(await home.text(), /Local Publisher\.<\/h1>/);
	const source = await fetch(new URL("/GLOSSARY.md", url), { redirect: "manual" });
	assert.equal(source.status, 308);
	assert.equal(source.headers.get("location"), new URL("/docs/glossary", url).href);
	for (const path of ["/app/docs/reader.css", "/app/docs/diagram.svg", "/fonts/Lora-Variable.ttf", "/docs/functions.html"]) {
		assert.equal((await fetch(new URL(path, url))).status, 200, path);
	}
});

const versions = async () => (await fetch(new URL("/api/component-versions", url))).json();

test("the Core components are offered as versions of core/<name>, each with its main file", async () => {
	const offered = await versions();
	assert.match(offered["core/add"].id, /^[0-9a-f]{64}$/);
	assert.equal(offered["core/add"].main, "add/add.js");
	assert.equal(offered["core/clamp"].main, "clamp.js");
	assert.deepEqual(await versions(), offered, "asking again makes no new versions");
	assert.equal(offered["core/preview"], undefined, "a folder of shared helpers is not a component");
});

test("a version's module is the repo's file, its helpers imported from their one URL, served under a URL that never changes and is cached for good", async () => {
	const { id } = (await versions())["core/add"];
	const repo = await (await fetch(new URL("/components/add/add.js", url))).text();
	assert.match(repo, /from "(\.\.\/)+core\//, "the repo's file imports a helper by relative path");
	for (const prefix of ["versions", "modules"]) {
		const served = await fetch(new URL(`/${prefix}/${id}/components/add/add.js`, url));
		assert.equal(served.status, 200);
		assert.match(served.headers.get("content-type"), /javascript/);
		assert.match(served.headers.get("cache-control"), /immutable/);
		assert.equal(await served.text(), repo.replace(/from "(\.\.\/)+core\//g, 'from "/core/'));
	}
	const icon = await fetch(new URL(`/versions/${id}/components/add/add.svg`, url));
	assert.match(icon.headers.get("content-type"), /svg/);
});

test("what a version does not hold (the app and core files its modules import) comes from the app, kept briefly and revalidated", async () => {
	const { id } = (await versions())["core/add"];
	const helper = await fetch(new URL(`/modules/${id}/core/display.js`, url));
	assert.equal(helper.status, 200);
	assert.equal(helper.headers.get("cache-control"), "public, max-age=300, must-revalidate");
	assert.equal(await helper.text(), await (await fetch(new URL("/core/display.js", url))).text());
	// Any version id gets the same file: nothing is looked up for it.
	const other = await fetch(new URL(`/modules/${"0".repeat(64)}/core/display.js`, url));
	assert.equal(other.status, 200);
	assert.equal(other.headers.get("cache-control"), "public, max-age=300, must-revalidate");
	// A conditional request is answered 304 when the ETag the app sent still matches.
	const etag = helper.headers.get("etag");
	if (etag) assert.equal((await fetch(new URL(`/modules/${id}/core/display.js`, url), { headers: { "if-none-match": etag } })).status, 304);
});

test("a version's record says where it came from, and unknown versions are not found", async () => {
	const { id } = (await versions())["core/add"];
	const record = await (await fetch(new URL(`/api/versions/${id}`, url))).json();
	assert.equal(record.id, id);
	assert.equal(record.component, "core/add");
	assert.equal(record.author, "core");
	assert.ok("parent" in record && "time" in record);
	assert.equal(record.main, "add/add.js");
	assert.deepEqual(Object.keys(record.files).sort(), ["add/add.js", "add/add.svg", "add/arithmetic-display.js"]);
	for (const path of [`/api/versions/${"0".repeat(64)}`, `/modules/${"0".repeat(64)}/components/add/add.js`, "/modules/g1-abc/components/add/add.js", "/api/versions/nope"]) {
		assert.equal((await fetch(new URL(path, url))).status, 404, path);
	}
});

// A Viewer's websocket: every message it receives, kept in order.
async function viewer(id, name) {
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
		// Resolves with the first message of `type` seen after skipping `skip` of them.
		async next(type, skip = 0) {
			return until(() => messages.filter((message) => message.type === type)[skip], `${type} #${skip}; got ${messages.map((m) => m.type)}`);
		},
	};
}

async function until(find, what) {
	for (let tries = 0; tries < 100; tries++) {
		const found = find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`timed out waiting for ${what}`);
}

const addNode = (id, key) => ({ id, name: "add node", author: "test", operations: [{ type: "insert", path: ["nodes", key], value: { kind: "text" } }] });

test("two Viewers see each other's Transactions, and undo and redo reach both", async () => {
	const id = await create();
	const [a, b] = [await viewer(id, "a"), await viewer(id, "b")];
	assert.deepEqual((await a.next("document")).document.nodes, {});
	await b.next("document");

	a.send({ type: "transaction", transaction: addNode("t1", "n1") });
	for (const side of [a, b]) assert.deepEqual((await until(() => side.entries()[0], "the Transaction")).operations[0].path, ["nodes", "n1"]);

	b.send({ type: "undo", author: "b" });
	for (const side of [a, b]) await until(() => side.entries()[1], "the undo");
	a.send({ type: "redo", author: "a" });
	for (const side of [a, b]) await until(() => side.entries()[2], "the redo");
	for (const side of [a, b]) assert.deepEqual(side.entries().map((entry) => entry.name), ["add node", "undo add node", "redo add node"]);

	const late = await viewer(id, "late");
	assert.ok((await late.next("document")).document.nodes.n1, "a Viewer joining later is sent the Document as it stands");
	for (const side of [a, b, late]) side.close();
});

test("a Transaction that fails is rejected to its sender only", async () => {
	const id = await create();
	const [a, b] = [await viewer(id, "a"), await viewer(id, "b")];
	await a.next("document");
	await b.next("document");
	a.send({ type: "transaction", transaction: { id: "bad", name: "bad", author: "a", operations: [{ type: "set", path: ["nodes", "nope", "x"], value: 1 }] } });
	assert.equal((await a.next("rejected")).id, "bad");
	a.send({ type: "transaction", transaction: addNode("t2", "n2") });
	await until(() => b.entries()[0], "the next Transaction");
	assert.equal(b.messages.some((message) => message.type === "rejected"), false);
	a.close();
	b.close();
});

test("a websocket for a Document that was never created is refused", async () => {
	const stranger = await viewer("0".repeat(32), "a");
	assert.match((await stranger.next("rejected")).message, /no Document/);
	stranger.close();
});

test("reloading components asks every tab on the Document and collects their answers", async () => {
	const id = await create();
	const tab = await viewer(id, "a");
	await tab.next("document");
	const reloaded = fetch(new URL(`/api/documents/${id}/reload-components`, url), { method: "POST" });
	const request = await tab.next("request");
	assert.equal(request.method, "reload_components");
	tab.send({ type: "response", id: request.id, result: { loaded: 3 } });
	assert.deepEqual(await (await reloaded).json(), { viewers: [{ viewer: "a", document: "document", loaded: 3 }] });
	tab.close();
});
