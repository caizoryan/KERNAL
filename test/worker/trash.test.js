// Trash and handing over in the Worker, whole (as sharing.test.js drives it): only the Owner deletes, a deleted
// Document leaves every list and closes open tabs, restores within 30 days and is removed after, and a
// Document handed to someone with edit changes Owner while the old Owner keeps edit.

// removed or lowered Role takes effect in a connection that is already open.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";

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

const ADD = (who, role) => ({ method: "POST", ...json({ who, role }) });
const txn = (id, name = "n") => ({ type: "transaction", transaction: { id, name: "add", author: "x", operations: [{ type: "insert", path: ["nodes", name], value: { kind: "text" } }] } });
const people = (who, id) => who.json(`/api/documents/${id}/people`);
const closed = (tab) => until(() => tab.socket.readyState === WebSocket.CLOSED, "the connection to close");
const ready = (tab) => until(() => tab.messages.find((message) => message.type === "document"), "the Document");
const count = (tab, type) => tab.messages.filter((message) => message.type === type).length;

async function trio(tag) {
	const owner = await person().join(`${tag}-o@example.com`, `${tag}-owner`);
	const other = await person().join(`${tag}-p@example.com`, `${tag}-pal`);
	const third = await person().join(`${tag}-t@example.com`, `${tag}-third`);
	return { owner, other, third, id: await owner.create(`${tag} Document`) };
}

const DELETE = { method: "DELETE" };
const post = (body) => ({ method: "POST", ...json(body ?? {}) });
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

test("only the Owner deletes; it leaves every Documents page and closes open tabs", async () => {
	const { owner, other, third, id } = await trio("t1");
	await owner.fetch(`/api/documents/${id}/people`, ADD("t1-pal", "edit"));
	await owner.fetch(`/api/documents/${id}/people`, ADD("t1-third", "view"));
	assert.equal((await other.fetch(`/api/documents/${id}`, DELETE)).status, 403, "edit may not delete");
	assert.equal((await third.fetch(`/api/documents/${id}`, DELETE)).status, 403, "view may not delete");
	const stranger = await person().join("t1-s@example.com", "t1-stranger");
	assert.equal((await stranger.fetch(`/api/documents/${id}`, DELETE)).status, 404);

	const tab = await open(other, id);
	await ready(tab);
	assert.equal((await owner.fetch(`/api/documents/${id}`, DELETE)).status, 200);
	await closed(tab);
	assert.deepEqual(await owner.details(), []);
	assert.deepEqual(await other.json("/api/documents/shared"), []);
	assert.equal((await other.fetch(`/d/${id}`)).status, 404);
	assert.equal((await owner.fetch(`/d/${id}`)).status, 404);
	assert.equal((await other.fetch(`/api/documents/${id}/people`)).status, 404);
	assert.deepEqual((await owner.json("/api/documents/trash")).map((entry) => entry.id), [id]);
	assert.deepEqual(await other.json("/api/documents/trash"), [], "the trash is the Owner's");
});

test("the Owner restores it within 30 days, with its people; after that it is removed", async () => {
	const { owner, other, id } = await trio("t2");
	await owner.fetch(`/api/documents/${id}/people`, ADD("t2-pal", "view"));
	await owner.fetch(`/api/documents/${id}`, DELETE);
	assert.equal((await other.fetch(`/api/documents/${id}/restore`, post())).status, 404, "not theirs to restore");
	assert.equal((await owner.fetch(`/api/documents/${id}/restore`, post())).status, 200);
	assert.deepEqual((await owner.details()).map((entry) => entry.id), [id]);
	assert.equal((await other.json("/api/documents/shared")).length, 1);
	assert.deepEqual(await owner.json("/api/documents/trash"), []);

	// 29 days in: still there; 31 days in: gone for good
	const { DB } = await cloud.getWorker().getEnv();
	await owner.fetch(`/api/documents/${id}`, DELETE);
	await DB.prepare("UPDATE documents SET deleted_at = ? WHERE id = ?").bind(ago(29), id).run();
	assert.equal((await owner.json("/api/documents/trash")).length, 1);
	await DB.prepare("UPDATE documents SET deleted_at = ? WHERE id = ?").bind(ago(31), id).run();
	assert.deepEqual(await owner.json("/api/documents/trash"), []);
	assert.equal((await owner.fetch(`/api/documents/${id}/restore`, post())).status, 404);
	assert.equal(await DB.prepare("SELECT 1 FROM documents WHERE id = ?").bind(id).first(), null);
	assert.equal(await DB.prepare("SELECT 1 FROM roles WHERE document = ?").bind(id).first(), null);
});

test("the Owner hands a Document to someone with edit, and keeps edit", async () => {
	const { owner, other, third, id } = await trio("t3");
	await owner.fetch(`/api/documents/${id}/people`, ADD("t3-pal", "edit"));
	await owner.fetch(`/api/documents/${id}/people`, ADD("t3-third", "view"));
	assert.equal((await other.fetch(`/api/documents/${id}/hand-over`, post({ to: "t3-pal" }))).status, 403, "only the Owner");
	assert.equal((await owner.fetch(`/api/documents/${id}/hand-over`, post({ to: "t3-third" }))).status, 400, "view is not enough");
	assert.equal((await owner.fetch(`/api/documents/${id}/hand-over`, post({ to: "nobody" }))).status, 404);

	const mine = await open(owner, id, "tab-o");
	const theirs = await open(other, id, "tab-p");
	await ready(mine);
	await ready(theirs);
	assert.equal((await owner.fetch(`/api/documents/${id}/hand-over`, post({ to: "t3-pal" }))).status, 200);

	assert.deepEqual((await other.details()).map((entry) => entry.id), [id], "now theirs");
	assert.deepEqual(await owner.details(), []);
	assert.deepEqual((await owner.json("/api/documents/shared")).map(({ id: shared, role, owner: by }) => ({ id: shared, role, by })), [{ id, role: "edit", by: "t3-pal" }]);
	const now = await people(other, id);
	assert.equal(now.owner, "t3-pal");
	assert.equal(now.you.role, "owner");
	assert.deepEqual(now.people.map((entry) => [entry.username, entry.role]).sort(), [["t3-owner", "edit"], ["t3-third", "view"]]);
	assert.equal((await owner.fetch(`/api/documents/${id}`, DELETE)).status, 403, "the old Owner may no longer delete");
	assert.equal((await owner.fetch(`/api/documents/${id}/people/t3-third`, { method: "DELETE" })).status, 403);

	// the open tabs are untouched and both may still edit
	mine.send(txn("h1", "a"));
	theirs.send(txn("h2", "b"));
	await until(() => count(mine, "transaction") === 2 && count(theirs, "transaction") === 2, "both edits");
	assert.equal(count(mine, "rejected") + count(theirs, "rejected"), 0);
	assert.equal((await other.fetch(`/api/documents/${id}`, DELETE)).status, 200, "the new Owner deletes");
	mine.socket.close();
	theirs.socket.close();
	assert.equal((await third.fetch(`/d/${id}`)).status, 404);
});
