// Sharing with Roles in the Worker, whole: wrangler's test harness runs wrangler.jsonc with MODE=cloud
// (Better Auth over a local D1), people sign in by the emailed link the Worker returns under DEV_EMAIL,
// and these tests talk to it over http and real websockets. What is under test: who may add, change and
// remove people, what shared Documents show, that a view-only Role is refused in the room, and that a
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

test("the Owner adds people by username or email, and the dialog shows each Role and who gave it", async () => {
	const { owner, other, third, id } = await trio("a");
	assert.equal((await owner.fetch(`/api/documents/${id}/people`, ADD("a-pal", "edit"))).status, 201);
	assert.equal((await owner.fetch(`/api/documents/${id}/people`, ADD("a-t@example.com", "view"))).status, 201);
	assert.deepEqual(await people(owner, id), {
		owner: "a-owner",
		you: { role: "owner" },
		link: "off",
		people: [
			{ username: "a-pal", role: "edit", givenBy: "a-owner" },
			{ username: "a-third", role: "view", givenBy: "a-owner" },
		],
	});
	// someone with edit adds too, and is recorded as the giver
	await person().join("a-f@example.com", "a-fourth");
	assert.equal((await other.fetch(`/api/documents/${id}/people`, ADD("a-fourth", "view"))).status, 201);
	assert.equal((await people(other, id)).people.find((entry) => entry.username === "a-fourth").givenBy, "a-pal");
	// view alone may not add, nor see who has access
	assert.equal((await third.fetch(`/api/documents/${id}/people`, ADD("a-fourth", "edit"))).status, 403);
	assert.equal((await third.fetch(`/api/documents/${id}/people`)).status, 403);
	// no such Account, bad Role, the Owner, someone already in
	assert.equal((await owner.fetch(`/api/documents/${id}/people`, ADD("nobody-here", "view"))).status, 404);
	assert.equal((await owner.fetch(`/api/documents/${id}/people`, ADD("a-fourth", "admin"))).status, 400);
	assert.equal((await other.fetch(`/api/documents/${id}/people`, ADD("a-owner", "edit"))).status, 400);
	assert.equal((await owner.fetch(`/api/documents/${id}/people`, ADD("a-pal", "view"))).status, 409);
});

test("only the Owner removes people or changes Roles", async () => {
	const { owner, other, third, id } = await trio("b");
	await owner.fetch(`/api/documents/${id}/people`, ADD("b-pal", "edit"));
	await owner.fetch(`/api/documents/${id}/people`, ADD("b-third", "view"));
	const change = (who, name, role) => who.fetch(`/api/documents/${id}/people/${name}`, { method: "PATCH", ...json({ role }) });
	assert.equal((await change(other, "b-third", "edit")).status, 403);
	assert.equal((await other.fetch(`/api/documents/${id}/people/b-third`, { method: "DELETE" })).status, 403);
	assert.equal((await third.fetch(`/api/documents/${id}/people/b-pal`, { method: "DELETE" })).status, 403);
	assert.equal((await change(owner, "b-third", "edit")).status, 200);
	assert.equal((await people(owner, id)).people.find((entry) => entry.username === "b-third").role, "edit");
	assert.equal((await owner.fetch(`/api/documents/${id}/people/b-third`, { method: "DELETE" })).status, 200);
	assert.deepEqual((await people(owner, id)).people.map((entry) => entry.username), ["b-pal"]);
});

test("Documents shared with me are listed and open, and are not mine to rename", async () => {
	const { owner, other, third, id } = await trio("c");
	await owner.fetch(`/api/documents/${id}/people`, ADD("c-pal", "view"));
	const shared = await other.json("/api/documents/shared");
	assert.deepEqual(shared.map(({ id, name, owner, role }) => ({ id, name, owner, role })), [{ id, name: "c Document", owner: "c-owner", role: "view" }]);
	assert.deepEqual(await other.details(), [], "not among my own Documents");
	assert.equal((await other.fetch(`/d/${id}`)).status, 200);
	assert.equal((await other.fetch(`/api/documents/${id}/preview`)).status, 404, "no preview yet, but no refusal");
	assert.equal((await other.fetch(`/api/documents/${id}`, { method: "PATCH", ...json({ name: "mine" }) })).status, 403);
	assert.deepEqual(await third.json("/api/documents/shared"), []);
	assert.equal((await third.fetch(`/d/${id}`)).status, 404);
	await owner.fetch(`/api/documents/${id}/people/c-pal`, { method: "DELETE" });
	assert.deepEqual(await other.json("/api/documents/shared"), []);
	assert.equal((await other.fetch(`/d/${id}`)).status, 404);
});

test("someone with view sees the Document and its edits, and their own edits are refused", async () => {
	const { owner, other, third, id } = await trio("d");
	await owner.fetch(`/api/documents/${id}/people`, ADD("d-pal", "view"));
	await owner.fetch(`/api/documents/${id}/people`, ADD("d-third", "edit"));
	const viewer = await open(other, id, "tab-v");
	const editor = await open(third, id, "tab-e");
	await ready(viewer);
	await ready(editor);

	viewer.send(txn("v1"));
	const refused = await until(() => viewer.messages.find((message) => message.type === "rejected"), "a refusal");
	assert.equal(refused.id, "v1");
	viewer.send({ type: "undo", author: "tab-v" });
	await until(() => count(viewer, "rejected") === 2, "undo refused");
	assert.equal(count(viewer, "transaction"), 0);

	editor.send(txn("e1"));
	await until(() => count(viewer, "transaction") === 1, "the editor's edit reaching the viewer");
	assert.equal(count(editor, "rejected"), 0);
	// moving around is still allowed: the viewer's view state is kept, not refused
	viewer.send({ type: "view", view: { zoom: 2 } });
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.equal(count(viewer, "rejected"), 2);
	editor.socket.close();
	viewer.socket.close();
});

test("lowering a Role takes effect at once in the open connection", async () => {
	const { owner, other, id } = await trio("e");
	await owner.fetch(`/api/documents/${id}/people`, ADD("e-pal", "edit"));
	const tab = await open(other, id);
	await ready(tab);
	tab.send(txn("t1", "one"));
	await until(() => count(tab, "transaction") === 1, "the edit");

	assert.equal((await owner.fetch(`/api/documents/${id}/people/e-pal`, { method: "PATCH", ...json({ role: "view" }) })).status, 200);
	tab.send(txn("t2", "two"));
	await until(() => count(tab, "rejected") === 1, "the refusal after lowering");
	assert.equal(count(tab, "transaction"), 1);
	assert.equal(tab.socket.readyState, WebSocket.OPEN, "still open to look around");

	// raised again, the same open tab may edit
	await owner.fetch(`/api/documents/${id}/people/e-pal`, { method: "PATCH", ...json({ role: "edit" }) });
	tab.send(txn("t3", "three"));
	await until(() => count(tab, "transaction") === 2, "the edit after raising");
	tab.socket.close();
});

test("removing a Role closes the person's open connections, and only theirs", async () => {
	const { owner, other, third, id } = await trio("f");
	await owner.fetch(`/api/documents/${id}/people`, ADD("f-pal", "edit"));
	await owner.fetch(`/api/documents/${id}/people`, ADD("f-third", "view"));
	const mine = [await open(other, id, "tab-1"), await open(other, id, "tab-2")];
	const theirs = await open(third, id);
	const home = await open(owner, id);
	for (const tab of [...mine, theirs, home]) await ready(tab);

	assert.equal((await owner.fetch(`/api/documents/${id}/people/f-pal`, { method: "DELETE" })).status, 200);
	await Promise.all(mine.map(closed));
	assert.equal(theirs.socket.readyState, WebSocket.OPEN);
	assert.equal(home.socket.readyState, WebSocket.OPEN);
	await assert.rejects(open(other, id), /refused/);
	theirs.socket.close();
	home.socket.close();
});
