import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createTestHarness } from "wrangler";

const cloud = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }] });
let url, env;
const now = new Date().toISOString();

before(async () => {
	url = (await cloud.listen()).url;
	env = await cloud.getWorker().getEnv();
	for (const file of readdirSync("migrations").sort()) {
		for (const statement of readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((part) => part.trim()).filter(Boolean)) {
			await env.DB.prepare(statement).run();
		}
	}
});
after(() => cloud.close());

async function account(username) {
	const key = "lpk_" + randomBytes(32).toString("base64url");
	await env.DB.prepare('INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, username) VALUES (?, ?, ?, 1, ?, ?, ?)')
		.bind(username, username, `${username}@example.com`, now, now, username).run();
	await env.DB.prepare("INSERT INTO api_keys (id, account, name, prefix, hash, created) VALUES (?, ?, 'test', ?, ?, ?)")
		.bind(username, username, key.slice(0, 8), createHash("sha256").update(key).digest("hex"), now).run();
	return key;
}

function request(path, key, body, headers) {
	return fetch(new URL(path, url), {
		method: body === undefined ? "GET" : "POST",
		headers: { ...(key && { authorization: `Bearer ${key}` }), ...(body !== undefined && { "content-type": "application/json" }), ...headers },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

async function expectJson(response, status) {
	const body = await response.text();
	assert.equal(response.status, status, body);
	return JSON.parse(body);
}

test("Named versions are shared with viewers, changed by editors, and authored by their Account", async () => {
	const [owner, viewer] = await Promise.all([account("version-owner"), account("version-viewer")]);
	const { id } = await expectJson(await request("/api/documents", owner, { name: "Named" }), 201);
	const path = `/api/documents/${id}/named-versions`;
	assert.equal((await request(path, viewer)).status, 404);
	assert.equal((await request(path)).status, 404);
	await env.DB.prepare("INSERT INTO roles (document, account, role, given_by, created) VALUES (?, 'version-viewer', 'view', 'version-owner', ?)").bind(id, now).run();
	assert.deepEqual(await expectJson(await request(path, viewer), 200), []);
	assert.equal((await request(path, viewer, { name: "Start", position: 0 })).status, 403);
	assert.equal((await request(path, owner, { name: "Start", position: 1 })).status, 400);
	const listed = [{ name: "Start", position: 0 }];
	assert.deepEqual(await expectJson(await request(path, owner, { name: " Start ", position: 0, author: "spoofed" }, { "x-account-username": "spoofed" }), 200), listed);
	assert.equal((await request(path, owner, { name: "Start", position: 0 })).status, 409);
	assert.deepEqual(await expectJson(await request(path, viewer), 200), listed);
	assert.equal((await request(path, viewer, { remove: "Start" })).status, 403);

	const { id: before } = await expectJson(await request(`/api/documents/${id}/branches`, owner, { name: "Before", position: 0 }), 201);
	const { id: inherited } = await expectJson(await request(`/api/documents/${id}/branches`, viewer, { name: "Inherited" }), 201);
	assert.deepEqual(await expectJson(await request(`/api/documents/${before}/named-versions`, owner), 200), []);
	assert.deepEqual(await expectJson(await request(`/api/documents/${inherited}/named-versions`, viewer), 200), listed);
	const details = await expectJson(await request("/api/documents/details", viewer), 200);
	const shared = await expectJson(await request("/api/documents/shared", viewer), 200);
	assert.equal(details.find((row) => row.id === inherited).branchedFrom.document, id);
	assert.equal(shared.find((row) => row.id === id).role, "view");
	await env.DB.prepare("UPDATE documents SET link = 'view' WHERE id = ?").bind(id).run();
	assert.deepEqual(await expectJson(await request(path), 200), listed);
	assert.equal((await request(path, undefined, { remove: "Start" })).status, 401);
	await env.DB.prepare("UPDATE roles SET role = 'edit' WHERE document = ? AND account = 'version-viewer'").bind(id).run();
	assert.deepEqual(await expectJson(await request(path, viewer, { remove: "Start" }), 200), []);
	assert.equal((await request(path, viewer, { remove: "Start" })).status, 404);

	const log = await env.DOCUMENT.get(env.DOCUMENT.idFromName(id)).log();
	assert.deepEqual(log.map(({ author }) => author), ["version-owner", "version-viewer"]);
});
