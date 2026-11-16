// The version tree in the Worker (ticket 18), whole, in the cloud: add, Duplicate, update offers, swap.
// (Harness as sharing.test.js: wrangler's test harness runs wrangler.jsonc with MODE=cloud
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


const ADD = (who, role) => ({ method: "POST", ...json({ who, role }) });
const accountOf = async (who) => (await who.json("/api/account")).id;
const libraryOf = async (who, username) => {
	const { LIBRARY } = await cloud.getWorker().getEnv();
	const stub = LIBRARY.get(LIBRARY.idFromName(await accountOf(who)));
	return new Proxy({}, { get: (_, command) => command === "then" ? undefined : (...args) => stub.run(username, command, args) });
};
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

const ready = (tab) => until(() => tab.messages.find((message) => message.type === "document"), "the Document");
const count = (tab, type) => tab.messages.filter((message) => message.type === type).length;
// A Document edited as a tab does (apply over the DO's RPC fails to cross the test harness), read by RPC.
const documentOf = async (id, who) => {
	const { DOCUMENT } = await cloud.getWorker().getEnv();
	const stub = DOCUMENT.get(DOCUMENT.idFromName(id));
	const tab = await open(who, id, "tab-1");
	await ready(tab);
	let n = 0;
	const read = async () => JSON.parse(JSON.stringify(await stub.read()));
	const settle = async (before) => {
		for (let tries = 0; tries < 60; tries++) {
			if (JSON.stringify(await read()) !== before) return;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		throw new Error("the Document did not change");
	};
	return {
		apply: async (operations, name = "edit") => {
			const before = JSON.stringify(await read());
			tab.send({ type: "transaction", transaction: { id: `t${++n}`, name, author: "x", operations } });
			await settle(before);
		},
		read,
		undo: async () => {
			const before = JSON.stringify(await read());
			tab.send({ type: "undo", author: "tab-1" });
			await settle(before);
		},
		close: () => tab.socket.close(),
	};
};
const post = (body) => ({ method: "POST", ...json(body) });

test("add, Duplicate, update offers and swap across three Accounts", async () => {
	const alice = await person().join("v-a@example.com", "v-alice");
	const bob = await person().join("v-b@example.com", "v-bob");
	const carol = await person().join("v-c@example.com", "v-carol");
	const id = await alice.create("Tree");
	await alice.fetch(`/api/documents/${id}/people`, ADD("v-bob", "edit"));
	await alice.fetch(`/api/documents/${id}/people`, ADD("v-carol", "view"));

	const aliceLib = await libraryOf(alice, "v-alice");
	await aliceLib.write("v-alice/ribbon/ribbon.js", "ONE");
	const v1 = (await aliceLib.take("v-alice/ribbon")).version;
	const doc = await documentOf(id, alice);
	await doc.apply([{ type: "insert", path: ["components", "v-alice/ribbon"], value: v1 }], "hold");
	await aliceLib.write("v-alice/ribbon/ribbon.js", "TWO");
	const v2 = (await aliceLib.take("v-alice/ribbon")).version;
	const held = async () => (await doc.read()).components["v-alice/ribbon"];

	// Bob adds it from the Document, keeping its name, then makes his own version: a sibling of v2.
	const added = await bob.json("/api/library/add", post({ document: id, component: "v-alice/ribbon" }));
	assert.deepEqual(added, { component: "v-alice/ribbon", version: v1, added: true });
	const bobLib = await libraryOf(bob, "v-bob");
	assert.equal(await bobLib.read("v-alice/ribbon/ribbon.js"), "ONE");
	await bobLib.write("v-alice/ribbon/ribbon.js", "BOBS");
	const b1 = (await bobLib.take("v-alice/ribbon")).version;

	// Alice is offered v2, never Bob's; Bob is offered his own; view is offered nothing and may not update.
	const offers = (who) => who.json(`/api/documents/${id}/component-offers`);
	assert.deepEqual((await offers(alice)).map((offer) => offer.to), [v2]);
	assert.deepEqual((await offers(bob)).map((offer) => offer.to), [b1]);
	assert.deepEqual(await offers(carol), []);
	const change = (who, version, mode) => who.fetch(`/api/documents/${id}/components/v-alice/ribbon`, post({ version, mode }));
	assert.equal((await change(carol, v2, "update")).status, 403, "view cannot edit");
	assert.equal((await carol.fetch(`/api/documents/${id}/component-offers/not-now`, post({ components: ["v-alice/ribbon"] }))).status, 403);
	assert.equal((await change(bob, v2, "update")).status, 404, "bob does not know v2 yet");

	// "Not now" is remembered for this Document.
	assert.equal((await alice.fetch(`/api/documents/${id}/component-offers/not-now`, post({ components: ["v-alice/ribbon"] }))).status, 200);
	assert.deepEqual(await offers(alice), []);

	// Updating is a Transaction by Alice and undoes; a sibling is a swap, not an update.
	assert.equal((await change(alice, v2, "update")).status, 200);
	assert.equal(await held(), v2);
	await doc.undo();
	assert.equal(await held(), v1);
	assert.equal((await change(bob, b1, "update")).status, 200);
	assert.equal(await held(), b1);
	assert.equal((await change(bob, v1, "update")).status, 400, "v1 does not descend from b1");
	await bob.json("/api/library/add", post({ document: id, component: "v-alice/ribbon" })); // now at b1, whose chain holds v1
	const tree = await bob.json(`/api/documents/${id}/components/v-alice/ribbon/versions`);
	assert.equal(tree.held, b1);
	assert.equal((await change(bob, v1, "swap")).status, 200);
	assert.equal(await held(), v1);

	// Duplicate: a new component under Bob's name, with no link back.
	const copy = await bob.json("/api/library/duplicate", post({ document: id, component: "v-alice/ribbon", name: "mine" }));
	assert.deepEqual(copy, { component: "v-bob/mine" });
	assert.equal(await bobLib.read("v-bob/mine/ribbon.js"), "ONE");
	assert.deepEqual(await bobLib.versions("v-bob/mine"), []);
	// Another Account's Document is not reachable.
	const other = await alice.create("Private");
	assert.equal((await carol.fetch("/api/library/add", post({ document: other, component: "v-alice/ribbon" }))).status, 404);
	assert.equal((await carol.fetch(`/api/documents/${other}/component-offers`)).status, 404);
	doc.close();
});

test("a real API key changes versions only at its Account's Role: edit Role yes, view Role no, link access never", async () => {
	const alice = await person().join("vk-a@example.com", "vk-alice");
	const bob = await person().join("vk-b@example.com", "vk-bob");
	const carol = await person().join("vk-c@example.com", "vk-carol");
	const dave = await person().join("vk-d@example.com", "vk-dave");
	const id = await alice.create("Keyed");
	await alice.fetch(`/api/documents/${id}/people`, ADD("vk-bob", "edit"));
	await alice.fetch(`/api/documents/${id}/people`, ADD("vk-carol", "view"));
	assert.equal((await alice.fetch(`/api/documents/${id}/link`, { method: "PUT", ...json({ link: "edit" }) })).status, 200);

	const aliceLib = await libraryOf(alice, "vk-alice");
	await aliceLib.write("vk-alice/ribbon/ribbon.js", "ONE");
	const v1 = (await aliceLib.take("vk-alice/ribbon")).version;
	const doc = await documentOf(id, alice);
	await doc.apply([{ type: "insert", path: ["components", "vk-alice/ribbon"], value: v1 }], "hold");
	await aliceLib.write("vk-alice/ribbon/ribbon.js", "TWO");
	const v2 = (await aliceLib.take("vk-alice/ribbon")).version;

	const keyOf = async (who) => (await (await who.fetch("/api/keys", { method: "POST", ...json({ name: "agent" }) })).json()).key;
	const [bobKey, carolKey, daveKey] = [await keyOf(bob), await keyOf(carol), await keyOf(dave)];
	const asKey = (key, path, init = {}) => fetch(at(path), { ...init, headers: { authorization: `Bearer ${key}`, ...init.headers } });
	const change = (key, version, mode) => asKey(key, `/api/documents/${id}/components/vk-alice/ribbon`, post({ version, mode }));
	const held = async () => (await doc.read()).components["vk-alice/ribbon"];

	// Dave has no Role, only the edit link: his browser edits, his key does not even see the Document.
	assert.equal((await dave.fetch(`/api/documents/${id}/access`)).status, 200);
	assert.equal((await change(daveKey, v2, "update")).status, 404);
	assert.equal((await asKey(daveKey, `/api/documents/${id}/component-offers`)).status, 404);
	assert.equal((await asKey(daveKey, "/api/library/add", post({ document: id, component: "vk-alice/ribbon" }))).status, 404);
	// Carol has view: her key reads and adds to her Library, but the edit link gives it no edit.
	assert.equal((await asKey(carolKey, `/api/documents/${id}/component-offers`)).status, 200);
	assert.equal((await change(carolKey, v2, "update")).status, 403);
	assert.equal((await asKey(carolKey, `/api/documents/${id}/component-offers/not-now`, post({ components: ["vk-alice/ribbon"] }))).status, 403);
	assert.equal(await held(), v1);
	// Bob has edit: his key may swap or update once the version is in his Library.
	const bobLib = await libraryOf(bob, "vk-bob");
	assert.equal((await asKey(bobKey, "/api/library/add", post({ document: id, component: "vk-alice/ribbon" }))).status, 200);
	await bobLib.write("vk-alice/ribbon/ribbon.js", "BOBS");
	const b1 = (await bobLib.take("vk-alice/ribbon")).version;
	assert.equal((await change(bobKey, b1, "update")).status, 200);
	assert.equal(await held(), b1);
	doc.close();
	void v2;
});
