// Trust in the Worker (ADR 0023): each Account's list of Accounts whose component versions it runs,
// kept in D1, changed only by a signed-in person in the cloud. The Local server's Worker has no D1
// Trust to change: it shows an empty copy and refuses changes.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";

const cloud = createTestHarness({
	workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }],
});
const local = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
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

const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function person(base = () => url) {
	const cookies = new Map();
	const self = {
		fetch: async (path, init = {}) => {
			const response = await fetch(new URL(path, base()), {
				redirect: "manual",
				...init,
				headers: { origin: base().origin, ...(cookies.size && { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") }), ...init.headers },
			});
			for (const line of response.headers.getSetCookie?.() ?? []) {
				const [pair] = line.split(";");
				cookies.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
			}
			return response;
		},
		async join(email, username) {
			await self.fetch("/api/auth/sign-in/magic-link", { method: "POST", ...json({ email, callbackURL: "/" }) });
			const { url: link } = await (await fetch(new URL(`/api/dev/last-link?email=${encodeURIComponent(email)}`, url))).json();
			await self.fetch(new URL(link).pathname + new URL(link).search);
			const chosen = await self.fetch("/api/account/username", { method: "POST", ...json({ username }) });
			assert.equal(chosen.status, 200, await chosen.text());
			return self;
		},
		trust: async () => (await self.fetch("/api/trust")).json(),
		agree: (account) => self.fetch(`/api/trust/${account}`, { method: "PUT" }),
		remove: (account) => self.fetch(`/api/trust/${account}`, { method: "DELETE" }),
	};
	return self;
}

test("a new Account trusts nobody, and can change that", async () => {
	const ann = await person().join("ann@example.com", "ann");
	assert.deepEqual(await ann.trust(), { trusted: [], canChange: true });
});

test("agreeing to run an Account's code is remembered, once however often it is said; removing forgets it", async () => {
	const ann = await person().join("ann2@example.com", "ann2");
	await person().join("bob2@example.com", "bob2");
	assert.equal((await ann.agree("bob2")).status, 204);
	assert.equal((await ann.agree("bob2")).status, 204);
	assert.deepEqual((await ann.trust()).trusted, ["bob2"]);
	assert.equal((await ann.remove("bob2")).status, 204);
	assert.deepEqual((await ann.trust()).trusted, []);
});

test("Trust is each Account's own: someone else's list is not mine", async () => {
	const cat = await person().join("cat@example.com", "cat");
	const dan = await person().join("dan@example.com", "dan");
	await person().join("eve@example.com", "eve");
	await cat.agree("eve");
	assert.deepEqual((await dan.trust()).trusted, []);
	assert.deepEqual((await cat.trust()).trusted, ["eve"]);
});

test("only an existing Account can be trusted, and Trust needs a signed-in person", async () => {
	const fay = await person().join("fay@example.com", "fay");
	assert.equal((await fay.agree("nobody-here")).status, 404);
	assert.equal((await fay.agree("Bad Name")).status, 400);
	const stranger = person();
	assert.equal((await stranger.fetch("/api/trust")).status, 401);
	assert.equal((await stranger.fetch("/api/trust/fay", { method: "PUT" })).status, 401);
	assert.equal((await stranger.fetch("/api/trust/fay", { method: "DELETE" })).status, 401);
});

test("the settings page is for signed-in people", async () => {
	assert.equal((await person().fetch("/settings")).status, 302);
	const gus = await person().join("gus@example.com", "gus");
	assert.equal((await gus.fetch("/settings")).status, 200);
});

test("the Local server (local mode) shows its copy of Trust and cannot change it", async () => {
	const me = person(() => localUrl);
	assert.deepEqual(await me.trust(), { trusted: [], canChange: false });
	assert.equal((await me.agree("bob")).status, 403);
	assert.equal((await me.remove("bob")).status, 403);
});

test("a real API key cannot change Trust: it reads (canChange false) but agree and remove are refused", async () => {
	const hal = await person().join("hal@example.com", "hal");
	await person().join("ivy@example.com", "ivy");
	await hal.agree("ivy");
	const { key } = await (await hal.fetch("/api/keys", { method: "POST", ...json({ name: "agent" }) })).json();
	const asKey = (path, init = {}) => fetch(new URL(path, url), { ...init, headers: { authorization: `Bearer ${key}`, ...init.headers } });
	assert.deepEqual(await (await asKey("/api/trust")).json(), { trusted: ["ivy"], canChange: false });
	assert.equal((await asKey("/api/trust/ivy", { method: "DELETE" })).status, 403);
	assert.equal((await asKey("/api/trust/hal", { method: "PUT" })).status, 403);
	assert.deepEqual((await hal.trust()).trusted, ["ivy"], "nothing changed");
	assert.equal((await hal.trust()).canChange, true);
});
