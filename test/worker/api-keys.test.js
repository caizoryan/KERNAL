// API keys and the cloud MCP endpoint in the Worker, whole: wrangler's test harness runs wrangler.jsonc
// with MODE=cloud (Better Auth over a local D1); people sign in by the emailed link the Worker returns
// under DEV_EMAIL; agents come with `Authorization: Bearer lpk_...` over http and a real MCP client.
// What is under test: keys made, listed and revoked (only a hash kept); the MCP endpoint refusing
// anything without a valid key; an agent creating and editing at its Account's Role; every managing action
// refused for a key; and an agent never getting outputs or screenshots from another Account's tab.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const cloud = createTestHarness({
	workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }],
});
let url;

before(async () => {
	url = (await cloud.listen()).url;
	const { DB } = await cloud.getWorker().getEnv();
	for (const file of readdirSync("migrations").sort()) {
		const statements = readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((statement) => statement.trim()).filter(Boolean);
		for (const statement of statements) await DB.prepare(statement).run();
	}
});
after(async () => {
	await cloud.close();
});

const at = (path) => new URL(path, url);
const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// A person with a browser: the cookies they hold.
function person() {
	const cookies = new Map();
	const remember = (response) => {
		for (const line of response.headers.getSetCookie?.() ?? []) {
			const [pair] = line.split(";");
			const split = pair.indexOf("=");
			cookies.set(pair.slice(0, split), pair.slice(split + 1));
		}
		return response;
	};
	const cookie = () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
	const self = {
		cookie,
		fetch: async (path, init = {}) => remember(await fetch(at(path), { redirect: "manual", ...init, headers: { origin: url.origin, ...(cookies.size && { cookie: cookie() }), ...init.headers } })),
		async join(email, username) {
			const asked = await self.fetch("/api/auth/sign-in/magic-link", { method: "POST", ...json({ email, callbackURL: "/" }) });
			assert.equal(asked.status, 200);
			const { url: link } = await (await fetch(at(`/api/dev/last-link?email=${encodeURIComponent(email)}`))).json();
			await self.fetch(new URL(link).pathname + new URL(link).search);
			const chosen = await self.fetch("/api/account/username", { method: "POST", ...json({ username }) });
			assert.equal(chosen.status, 200, await chosen.text());
			return self;
		},
		json: async (path, init) => (await self.fetch(path, init)).json(),
		create: async (name) => (await self.json("/api/documents", { method: "POST", ...json({ name }) })).id,
		details: () => self.json("/api/documents/details"),
	};
	return self;
}

// A Viewer's websocket for a person: every message it receives, kept in order.
async function open(who, id, viewer = "tab-1") {
	const socket = new WebSocket(at(`/ws?document=${id}`).href.replace("http", "ws"), { headers: { cookie: who.cookie(), origin: url.origin } });
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket refused")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer }));
	return { socket, messages, send: (message) => socket.send(JSON.stringify(message)) };
}
async function until(find, what) {
	for (let tries = 0; tries < 100; tries++) {
		const found = find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`timed out waiting for ${what}`);
}


// A person's browser tab on a Document: it answers result requests, as the Board does.
async function tab(who, id, viewer = "tab-1") {
	const socket = new WebSocket(at(`/ws?document=${id}`).href.replace("http", "ws"), { headers: { cookie: who.cookie(), origin: url.origin } });
	const messages = [];
	socket.addEventListener("message", ({ data }) => {
		const message = JSON.parse(data);
		messages.push(message);
		if (message.type === "request") socket.send(JSON.stringify({ type: "response", id: message.id, result: { outputs: { value: 1 }, clock: 0, from: viewer } }));
	});
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket refused")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer }));
	await until(() => messages.find((message) => message.type === "document"), "the Document");
	return { close: () => socket.close() };
}

// Makes a key for a signed-in person; returns the key string.
const makeKey = async (who, name = "agent") => (await (await who.fetch("/api/keys", { method: "POST", ...json({ name }) })).json()).key;
const withKey = (key, init = {}) => ({ ...init, headers: { authorization: `Bearer ${key}`, ...init.headers } });
const keyFetch = (key, path, init) => fetch(at(path), withKey(key, init));

async function agent(key) {
	const client = new Client({ name: "test-agent", version: "0" });
	await client.connect(new StreamableHTTPClientTransport(at("/mcp"), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
	return {
		client,
		async call(name, args = {}) {
			const result = await client.callTool({ name, arguments: args });
			const text = result.content.find((part) => part.type === "text")?.text ?? "";
			if (result.isError) throw new Error(text);
			return { value: /^[\[{]|^null$/.test(text) ? JSON.parse(text) : text };
		},
		close: () => client.close(),
	};
}
const addNumber = (key) => ({ name: "add number", operations: [{ type: "insert", path: ["nodes", key], value: { component: "number", x: 0, y: 0, data: { value: 3 } } }] });

test("keys are made, listed and revoked in the Account; the key is shown once and only its hash is kept", async () => {
	const ada = await person().join("keys-ada@example.com", "keys-ada");
	const made = await ada.fetch("/api/keys", { method: "POST", ...json({ name: "laptop" }) });
	assert.equal(made.status, 201);
	const { id, key, prefix, name } = await made.json();
	assert.match(key, /^lpk_[A-Za-z0-9_-]{43}$/);
	assert.equal(name, "laptop");
	assert.ok(key.startsWith(prefix));

	const listed = await ada.json("/api/keys");
	assert.deepEqual(listed.map((entry) => [entry.id, entry.name, entry.prefix]), [[id, "laptop", prefix]]);
	assert.ok(!JSON.stringify(listed).includes(key), "the list never repeats the key");

	const { DB } = await cloud.getWorker().getEnv();
	const rows = (await DB.prepare("SELECT * FROM api_keys").all()).results;
	assert.ok(!JSON.stringify(rows).includes(key), "D1 holds no key");
	assert.match(rows.find((row) => row.id === id).hash, /^[0-9a-f]{64}$/);

	assert.equal((await ada.fetch("/api/keys", { method: "POST", ...json({ name: "  " }) })).status, 400);
	assert.equal((await keyFetch(key, "/api/account")).status, 200);
	assert.equal((await ada.fetch(`/api/keys/${id}`, { method: "DELETE" })).status, 200);
	assert.deepEqual(await ada.json("/api/keys"), []);
	assert.equal((await keyFetch(key, "/api/account")).status, 401, "a revoked key is refused at once");
	assert.equal((await ada.fetch(`/api/keys/${id}`, { method: "DELETE" })).status, 404);
});

test("keys belong to their Account: nobody lists or revokes another's, and a signed-out caller has none", async () => {
	const [ada, bea] = [await person().join("own-ada@example.com", "own-ada"), await person().join("own-bea@example.com", "own-bea")];
	await makeKey(ada);
	const [theirs] = await ada.json("/api/keys");
	assert.deepEqual(await bea.json("/api/keys"), []);
	assert.equal((await bea.fetch(`/api/keys/${theirs.id}`, { method: "DELETE" })).status, 404);
	assert.equal((await ada.json("/api/keys")).length, 1);
	assert.equal((await person().fetch("/api/keys")).status, 401);
});

test("the MCP endpoint refuses a request without a valid key, even a signed-in browser", async () => {
	const ada = await person().join("gate-ada@example.com", "gate-ada");
	const key = await makeKey(ada);
	const call = { method: "POST", ...json({ jsonrpc: "2.0", id: 1, method: "tools/list" }), headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } };
	assert.equal((await fetch(at("/mcp"), call)).status, 401, "no key");
	assert.equal((await ada.fetch("/mcp", call)).status, 401, "a session cookie is not a key");
	assert.equal((await keyFetch("lpk_" + "x".repeat(43), "/mcp", call)).status, 401, "a made-up key");
	assert.equal((await keyFetch(key, "/mcp", { ...call, headers: { ...call.headers, authorization: "Bearer not-a-key" } })).status, 401);
	assert.equal((await keyFetch(key, "/mcp", call)).status, 200);
	// a bad key is refused even with a good cookie: it is never a quiet fall-back
	assert.equal((await ada.fetch("/api/account", { headers: { authorization: `Bearer lpk_${"y".repeat(43)}` } })).status, 401);
});

test("an agent with a key creates a Document and edits it, as its Account, and the Document is its Account's", async () => {
	const ada = await person().join("do-ada@example.com", "do-ada");
	const mcp = await agent(await makeKey(ada));
	const tools = (await mcp.client.listTools()).tools.map((tool) => tool.name);
	assert.ok(tools.includes("create_document"));

	const { id } = (await mcp.call("create_document", { name: "from an agent" })).value;
	await mcp.call("apply_transaction", { document: id, ...addNumber("n1") });
	assert.equal((await mcp.call("get_document", { document: id })).value.nodes.n1.data.value, 3);
	assert.equal((await mcp.call("get_log", { document: id })).value[0].author, "do-ada", "the edit counts as the Account's");
	assert.ok((await mcp.call("list_documents")).value.some((entry) => entry.id === id && entry.name === "from an agent"));
	assert.ok((await ada.details()).some((entry) => entry.id === id), "the person sees it on the Documents page");
	await mcp.close();
});

test("a key edits what its Account may edit and no more: edit Role yes, view Role no, strangers' Documents are not there", async () => {
	const [owner, editor, viewer, stranger] = [
		await person().join("role-o@example.com", "role-owner"),
		await person().join("role-e@example.com", "role-editor"),
		await person().join("role-v@example.com", "role-viewer"),
		await person().join("role-s@example.com", "role-stranger"),
	];
	const id = await owner.create("shared");
	await owner.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "role-editor", role: "edit" }) });
	await owner.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "role-viewer", role: "view" }) });

	const asEditor = await agent(await makeKey(editor));
	await asEditor.call("apply_transaction", { document: id, ...addNumber("n1") });
	assert.equal((await asEditor.call("get_document", { document: id })).value.nodes.n1.data.value, 3);

	const asViewer = await agent(await makeKey(viewer));
	assert.equal((await asViewer.call("get_document", { document: id })).value.nodes.n1.data.value, 3);
	assert.deepEqual((await asViewer.call("get_document", { document: id, position: 0 })).value.nodes, {});
	await assert.rejects(asViewer.call("apply_transaction", { document: id, ...addNumber("n2") }), /view access/);
	await assert.rejects(asViewer.call("undo", { document: id }), /view access/);

	const asStranger = await agent(await makeKey(stranger));
	await assert.rejects(asStranger.call("get_document", { document: id }), /no such Document/);
	await assert.rejects(asStranger.call("get_document", { document: id, position: 0 }), /no such Document/);
	await assert.rejects(asStranger.call("apply_transaction", { document: id, ...addNumber("n3") }), /no such Document/);
	for (const mcp of [asEditor, asViewer, asStranger]) await mcp.close();
});

test("every managing action is refused for a key, even the Owner's", async () => {
	const owner = await person().join("mg-o@example.com", "mg-owner");
	await person().join("mg-p@example.com", "mg-pal");
	await person().join("mg-n@example.com", "mg-new");
	const id = await owner.create("mine");
	await owner.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "mg-pal", role: "view" }) });
	const key = await makeKey(owner);
	const [theirs] = await owner.json("/api/keys");

	// the same calls work signed in, so the refusals below are the key's doing
	assert.equal((await owner.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "mg-new", role: "view" }) })).status, 201);
	await owner.fetch(`/api/documents/${id}/people/mg-new`, { method: "DELETE" });

	const refused = [
		["add a person", `/api/documents/${id}/people`, { method: "POST", ...json({ who: "mg-new", role: "view" }) }],
		["change a Role", `/api/documents/${id}/people/mg-pal`, { method: "PATCH", ...json({ role: "edit" }) }],
		["remove a person", `/api/documents/${id}/people/mg-pal`, { method: "DELETE" }],
		["make a key", "/api/keys", { method: "POST", ...json({ name: "child" }) }],
		["revoke a key", `/api/keys/${theirs.id}`, { method: "DELETE" }],
	];
	for (const [what, path, init] of refused) {
		const response = await keyFetch(key, path, { ...init, headers: { "content-type": "application/json" } });
		assert.equal(response.status, 403, `a key must not ${what}`);
	}
	assert.deepEqual((await owner.json(`/api/documents/${id}/people`)).people.map((entry) => [entry.username, entry.role]), [["mg-pal", "view"]], "nothing changed");
	assert.equal((await owner.json("/api/keys")).length, 1);
	assert.equal((await keyFetch(key, "/api/account")).status, 200, "the key itself still works");
});

test("an agent gets outputs and screenshots from its own Account's tab, never another Account's", async () => {
	const ada = await person().join("tabs-ada@example.com", "tabs-ada");
	const bea = await person().join("tabs-bea@example.com", "tabs-bea");
	const id = await ada.create("both edit");
	await ada.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "tabs-bea", role: "edit" }) });
	const asAda = await agent(await makeKey(ada));
	const asBea = await agent(await makeKey(bea));
	await asAda.call("apply_transaction", { document: id, ...addNumber("n1") });

	// only Ada has the Document open
	const adasTab = await tab(ada, id, "ada-tab");
	assert.equal((await asAda.call("get_outputs", { document: id, node: "n1" })).value.from, "ada-tab");
	assert.deepEqual((await asAda.call("list_viewers", { document: id })).value.map((entry) => entry.viewer), ["ada-tab"]);
	await assert.rejects(asBea.call("get_outputs", { document: id, node: "n1" }), /no viewer connected/);
	await assert.rejects(asBea.call("screenshot", { document: id }), /no viewer connected/);
	assert.deepEqual((await asBea.call("list_viewers", { document: id })).value, []);
	await assert.rejects(asBea.call("get_outputs", { document: id, node: "n1", viewer: "ada-tab" }), /no viewer connected/, "naming the tab does not get past it");

	// Bea opens it too: now each agent hears from its own person's tab
	const beasTab = await tab(bea, id, "bea-tab");
	assert.equal((await asBea.call("get_outputs", { document: id, node: "n1" })).value.from, "bea-tab");
	assert.equal((await asAda.call("get_outputs", { document: id, node: "n1" })).value.from, "ada-tab");
	adasTab.close();
	beasTab.close();
	await asAda.close();
	await asBea.close();
});

test("a key never deletes, hands over, restores or lists the trash (those are managing)", async () => {
	const [ada, bea] = [await person().join("trash-ada@example.com", "trash-ada"), await person().join("trash-bea@example.com", "trash-bea")];
	const id = await ada.create("mine");
	const gone = await ada.create("trashed");
	await ada.fetch(`/api/documents/${id}/people`, { method: "POST", ...json({ who: "trash-bea", role: "edit" }) });
	assert.equal((await ada.fetch(`/api/documents/${gone}`, { method: "DELETE" })).status, 200);
	const key = await makeKey(ada);
	assert.equal((await keyFetch(key, `/api/documents/${id}`, { method: "DELETE" })).status, 403);
	assert.equal((await keyFetch(key, `/api/documents/${id}/hand-over`, { method: "POST", ...json({ to: "trash-bea" }) })).status, 403);
	assert.equal((await keyFetch(key, `/api/documents/${gone}/restore`, { method: "POST" })).status, 403);
	assert.equal((await keyFetch(key, "/api/documents/trash")).status, 403);
	assert.equal((await ada.json("/api/documents/trash")).length, 1, "still in the trash");
	assert.ok((await ada.details()).some((entry) => entry.id === id), "not deleted, not handed over");
	void bea;
});
