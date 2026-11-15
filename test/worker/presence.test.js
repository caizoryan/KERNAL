// Presence through the Worker: a signed-in Viewer's websocket is a person here, named by their Account
// (not by the tab's claim), and a Viewer who is signed out of it (local mode) is nobody. Who sees whom
// across Accounts waits on sharing (ticket 10); the room test (test/presence.test.js) covers the rest.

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
after(() => cloud.close());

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


test("a signed-in tab is a person here, named by their Account, once for two tabs", async () => {
	const ivy = await person().join("ivy@example.com", "ivy");
	const id = await ivy.create("Together");
	const first = await open(ivy, id, "tab-1");
	const presence = (tab) => tab.messages.filter((message) => message.type === "presence").at(-1)?.people;
	await until(() => presence(first)?.length === 1, "ivy here");
	assert.equal(presence(first)[0].username, "ivy");

	first.send({ type: "view", view: { selection: { nodes: ["n1"], edges: [], ties: [] }, pan: { x: 3, y: 4 } } });
	await until(() => presence(first)[0].selection.nodes.includes("n1"), "her selection");
	assert.equal("pan" in presence(first)[0], false);

	const second = await open(ivy, id, "tab-2");
	await until(() => presence(second)?.length === 1, "one person in two tabs");
	first.socket.close();
	second.socket.close();
});
