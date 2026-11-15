// Accounts and sign-in in the Worker, whole: wrangler's test harness runs wrangler.jsonc with MODE=cloud
// (Better Auth over a local D1) and these tests talk to it over http and real websockets. Better Auth
// itself is not under test; what is: that the Worker turns its session into an Account, refuses a
// signed-out caller, keeps Documents with their Owner, and makes authors usernames on Log entries.
// Signing in uses the emailed link the Worker returns instead of sending when DEV_EMAIL is set.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";

const cloud = createTestHarness({
	workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }],
});
const local = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc", vars: { LOCAL_USERNAME: "someone" } }] });
let url;
let localUrl;

before(async () => {
	url = (await cloud.listen()).url;
	localUrl = (await local.listen()).url;
	const { DB } = await cloud.getWorker().getEnv();
	for (const file of readdirSync("migrations").sort()) {
		const statements = readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((statement) => statement.trim()).filter(Boolean);
		for (const statement of statements) await DB.prepare(statement).run();
	}
});
after(async () => {
	await cloud.close();
	await local.close();
});

const at = (path, base = url) => new URL(path, base);
const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// A person with a browser: the cookies they hold.
function person(base = url) {
	const cookies = new Map();
	const remember = (response) => {
		for (const line of response.headers.getSetCookie?.() ?? []) {
			const [pair] = line.split(";");
			const at = pair.indexOf("=");
			cookies.set(pair.slice(0, at), pair.slice(at + 1));
		}
		return response;
	};
	const cookie = () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
	const self = {
		cookie,
		fetch: async (path, init = {}) =>
			remember(await fetch(at(path, base), { redirect: "manual", ...init, headers: { origin: base.origin, ...(cookies.size && { cookie: cookie() }), ...init.headers } })),
		async signIn(email) {
			const asked = await self.fetch("/api/auth/sign-in/magic-link", { method: "POST", ...json({ email, callbackURL: "/" }) });
			assert.equal(asked.status, 200);
			const { url: link } = await (await fetch(at(`/api/dev/last-link?email=${encodeURIComponent(email)}`, base))).json();
			const verified = await self.fetch(new URL(link).pathname + new URL(link).search);
			assert.ok(verified.status === 302 || verified.status === 200, `verify gave ${verified.status}`);
			return self;
		},
		async join(email, username) {
			await self.signIn(email);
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

test("signed out, the Documents page and every Document are out of reach", async () => {
	const nobody = person();
	const page = await nobody.fetch("/");
	assert.equal(page.status, 302);
	assert.equal(new URL(page.headers.get("location")).pathname, "/sign-in");
	assert.equal((await nobody.fetch("/new")).status, 302);
	assert.equal((await nobody.fetch(`/d/${"a".repeat(32)}`)).status, 302);
	for (const [path, init] of [
		["/api/documents", undefined],
		["/api/documents/details", undefined],
		["/api/documents", { method: "POST", ...json({}) }],
		[`/api/documents/${"a".repeat(32)}`, { method: "PATCH", ...json({ name: "x" }) }],
		[`/api/documents/${"a".repeat(32)}/preview`, undefined],
		["/api/account", undefined],
		["/mcp", { method: "POST", ...json({}) }],
	]) {
		assert.equal((await nobody.fetch(path, init)).status, 401, path);
	}
	await assert.rejects(open(nobody, "a".repeat(32)), /refused/);
	assert.equal((await nobody.fetch("/sign-in")).status, 200);
});

test("signing in by emailed link makes an Account once a username is chosen", async () => {
	const ada = person();
	await ada.signIn("ada@example.com");
	assert.equal((await ada.json("/api/account")).username, null);
	assert.equal((await ada.fetch("/api/documents")).status, 403, "signed in but nobody yet");
	assert.equal((await ada.fetch("/")).status, 302);

	const chosen = await ada.fetch("/api/account/username", { method: "POST", ...json({ username: "ada" }) });
	assert.equal(chosen.status, 200);
	const account = await ada.json("/api/account");
	assert.equal(account.username, "ada");
	assert.equal((await ada.fetch("/api/documents")).status, 200);
	assert.equal((await ada.fetch("/")).status, 200);
});

test("usernames are lowercase letters, digits and hyphens, never core, and permanent", async () => {
	const bea = person();
	await bea.signIn("bea@example.com");
	for (const bad of ["Bea", "b e", "b_a", "", "core", "x".repeat(40)]) {
		const refused = await bea.fetch("/api/account/username", { method: "POST", ...json({ username: bad }) });
		assert.equal(refused.status, 400, JSON.stringify(bad));
	}
	assert.equal((await bea.json("/api/account")).username, null);
	assert.equal((await bea.fetch("/api/account/username", { method: "POST", ...json({ username: "bea-1" }) })).status, 200);
	assert.equal((await bea.fetch("/api/account/username", { method: "POST", ...json({ username: "bea-2" }) })).status, 409);
	assert.equal((await bea.json("/api/account")).username, "bea-1");
	// nor can Better Auth's own update endpoint rewrite it
	await bea.fetch("/api/auth/update-user", { method: "POST", ...json({ username: "bea-3" }) });
	assert.equal((await bea.json("/api/account")).username, "bea-1");
});

test("two people cannot share a username", async () => {
	await person().join("cy@example.com", "cy");
	const other = person();
	await other.signIn("cy-too@example.com");
	assert.equal((await other.fetch("/api/account/username", { method: "POST", ...json({ username: "cy" }) })).status, 409);
});

test("a Document is owned by the Account that made it, and listed only for them", async () => {
	const [dee, eli] = [await person().join("dee@example.com", "dee"), await person().join("eli@example.com", "eli")];
	const mine = await dee.create("Dee's poster");
	const his = await eli.create("Eli's sketch");

	assert.deepEqual((await dee.details()).map((entry) => entry.name), ["Dee's poster"]);
	assert.deepEqual((await eli.details()).map((entry) => entry.name), ["Eli's sketch"]);
	assert.deepEqual(await dee.json("/api/documents"), [mine]);

	assert.equal((await dee.fetch(`/d/${mine}`)).status, 200);
	for (const [who, id] of [[eli, mine], [dee, his]]) {
		assert.equal((await who.fetch(`/d/${id}`)).status, 404);
		assert.equal((await who.fetch(`/api/documents/${id}`, { method: "PATCH", ...json({ name: "mine now" }) })).status, 404);
		assert.equal((await who.fetch(`/api/documents/${id}/preview`)).status, 404);
		assert.equal((await who.fetch(`/api/documents/${id}/reload-components`, { method: "POST" })).status, 404);
	}
	assert.equal((await dee.details())[0].name, "Dee's poster");
	assert.equal((await dee.fetch("/new")).status, 302);
	assert.equal((await dee.details()).length, 2);
});

test("a session reaches a Document's room as its Account, and a stranger does not", async () => {
	const [fay, gus] = [await person().join("fay@example.com", "fay"), await person().join("gus@example.com", "gus")];
	const id = await fay.create("Room");
	const tab = await open(fay, id);
	await until(() => tab.messages.find((message) => message.type === "document"), "the Document");
	tab.socket.close();
	await assert.rejects(open(gus, id), /refused/);
	await assert.rejects(open(person(), id), /refused/);
});

test("authors become usernames on Log entries, whatever the tab claims", async () => {
	const hal = await person().join("hal@example.com", "hal");
	const id = await hal.create("Authored");
	const tab = await open(hal, id, "tab-abc");
	await until(() => tab.messages.find((message) => message.type === "document"), "the Document");
	tab.send({ type: "transaction", transaction: { id: "t1", name: "add", author: "tab-abc", operations: [{ type: "insert", path: ["nodes", "n1"], value: { kind: "text" } }] } });
	const entry = (await until(() => tab.messages.find((message) => message.type === "transaction"), "the entry")).entry;
	assert.equal(entry.author, "hal");
	tab.send({ type: "undo", author: "tab-abc" });
	const undone = (await until(() => tab.messages.filter((message) => message.type === "transaction")[1], "the undo")).entry;
	assert.equal(undone.author, "hal");
	tab.socket.close();

	const second = await open(hal, id, "tab-def");
	const document = await until(() => second.messages.find((message) => message.type === "document"), "the Document again");
	assert.deepEqual(document.log.map((logged) => logged.author), ["hal", "hal"]);
	second.socket.close();
});

test("local mode needs no sign-in and is one configured Account", async () => {
	const response = await fetch(at("/api/account", localUrl));
	assert.equal(response.status, 200);
	assert.equal((await response.json()).username, "someone");
	const created = await fetch(at("/api/documents", localUrl), { method: "POST", ...json({ name: "no sign-in" }) });
	assert.equal(created.status, 201);
	assert.equal((await fetch(at("/", localUrl))).status, 200);
	assert.equal((await fetch(at("/api/auth/get-session", localUrl))).status, 404);
});
