// Signs in through Better Auth and exercises the Worker with session cookies, API keys and MCP.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, wranglerDev } from "../support/wrangler-dev.js";
import { authFixture } from "../support/auth.js";

let state, server;
const sessions = {};
const bearer = (key) => ({ authorization: `Bearer ${key}` });
const request = (path, { method = "GET", headers, body } = {}) => fetch(server.url + path, {
	method,
	headers: { origin: server.url, ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
	body: body === undefined ? undefined : JSON.stringify(body),
});
const as = (name) => ({ cookie: sessions[name] });
const read = async (response, status = 200) => {
	assert.equal(response.status, status, await response.clone().text());
	return response.json();
};

before(async () => {
	state = mkdtempSync(join(tmpdir(), "lp-accounts-"));
	execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: root, stdio: "ignore" });
	server = await wranglerDev(state, { vars: authFixture });
});

after(async () => {
	await server?.stop();
	rmSync(state, { recursive: true, force: true });
});

async function signIn(name) {
	const email = `${name}@example.test`;
	await read(await request("/api/auth/sign-in/magic-link", { method: "POST", body: { email, callbackURL: "/account" } }));
	const { url } = await read(await request(`/api/dev/last-link?email=${email}`));
	const verification = await fetch(url, { redirect: "manual" });
	assert.equal(verification.status, 302, await verification.clone().text());
	const cookie = verification.headers.getSetCookie().find((cookie) => cookie.startsWith("better-auth.session_token="));
	assert.ok(cookie);
	sessions[name] = cookie.split(";")[0];
	const info = await read(await request("/api/account", { headers: as(name) }));
	assert.equal(info.account, null);
	assert.equal(info.signedIn, true);
	const chosen = await read(await request("/api/account", { method: "PUT", headers: as(name), body: { name } }));
	assert.equal(chosen.account.name, name);
	return chosen.account;
}

test("Better Auth verifies the signed cookie and a username is permanent", async () => {
	await signIn("ann");
	const forged = as("ann").cookie.replace(/\.[^;]+$/, ".signature");
	assert.equal((await request("/api/documents", { headers: { cookie: forged } })).status, 401);
	assert.equal((await request("/api/account", { method: "PUT", headers: as("ann"), body: { name: "other" } })).status, 409);
	assert.equal((await read(await request("/api/account", { headers: as("ann") }))).account.name, "ann");
	for (const path of ["/documents", "/account", "/settings", "/sign-in", "/docs"]) {
		const response = await request(path);
		assert.match(response.headers.get("content-type"), /text\/html/);
		assert.match(await response.text(), /@ui-sdk\/web/);
	}
});

test("a key edits at its Account's Role, cannot manage, cannot use link access, and is revoked immediately", async () => {
	const bob = await signIn("bob");
	const doc = await read(await request("/api/documents", { method: "POST", headers: as("ann"), body: { name: "Shared Doc" } }), 201);
	const path = `/api/documents/${doc.id}`;
	const made = await read(await request("/api/keys", { method: "POST", headers: as("bob"), body: { name: "MCP" } }), 201);
	assert.match(made.key, /^lpk_[\w-]{43}$/);
	const headers = bearer(made.key);
	const [listed] = (await read(await request("/api/keys", { headers: as("bob") }))).keys;
	assert.equal(listed.prefix, made.prefix);
	assert.equal(listed.key, undefined);
	assert.equal(listed.hash, undefined);
	await read(await request(`${path}/link`, { method: "PUT", headers: as("ann"), body: { link: "edit" } }));
	const boot = await read(await request(`/api/bootstrap?document=${doc.id}`));
	assert.equal(boot.document.role, "view");
	assert.equal((await request(`${path}/components`, { headers })).status, 404);
	await read(await request(`${path}/people`, { method: "POST", headers: as("ann"), body: { who: "bob", role: "edit" } }), 201);
	assert.equal((await read(await request("/api/documents", { headers }))).documents[0].role, "edit");
	await read(await request(`${path}/transactions`, { method: "POST", headers, body: { name: "Key transaction", operations: [] } }));
	for (const [route, method, body] of [
		["/api/keys", "GET"], ["/api/trust", "POST", { account: "ann" }], [path, "DELETE"],
		[`${path}/link`, "PUT", { link: "off" }], [`${path}/people`, "POST", { who: "ann", role: "view" }],
		[`${path}/roles/${bob.id}`, "PUT", { role: "view" }],
	]) assert.equal((await request(route, { method, body, headers })).status, 403);
	await read(await request(`${path}/hand-over`, { method: "POST", headers: as("ann"), body: { to: "bob" } }));
	assert.equal((await request(path, { method: "DELETE", headers })).status, 403);
	assert.equal((await request(path, { method: "DELETE", headers: as("ann") })).status, 403);
	await read(await request(path, { method: "DELETE", headers: as("bob") }));
	assert.equal((await read(await request(`/api/bootstrap?document=${doc.id}`))).document, null);
	assert.equal((await read(await request("/api/documents/trash", { headers: as("bob") }))).documents[0].id, doc.id);
	await read(await request(`${path}/restore`, { method: "POST", headers: as("bob"), body: {} }));
	await read(await request(`/api/keys/${made.id}`, { method: "DELETE", headers: as("bob") }));
	assert.equal((await request("/api/documents", { headers })).status, 401);
});

test("MCP reads, edits, undoes, and correlates screenshots to a Viewer of the caller's Account", async () => {
	const doc = await read(await request("/api/documents", { method: "POST", headers: as("ann"), body: { name: "MCP Doc" } }), 201);
	const { key } = await read(await request("/api/keys", { method: "POST", headers: as("ann"), body: { name: "Test MCP" } }), 201);
	const document = doc.id;
	const headers = { ...bearer(key), accept: "application/json, text/event-stream" };
	const call = async (name, args) => {
		const response = await read(await request("/mcp", { method: "POST", headers, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } }));
		assert.ok(response.result, JSON.stringify(response));
		return response.result;
	};
	const value = async (name, args) => JSON.parse((await call(name, args)).content[0].text);
	const node = { component: "core/number", x: 1, data: { value: 37 } };
	assert.deepEqual((await value("get_document", { document })).nodes, {});
	await value("apply_transaction", { document, operations: [{ type: "insert", path: ["nodes", "n1"], value: node }] });
	assert.deepEqual((await value("get_document", { document })).nodes.n1, node);
	await value("undo", { document });
	assert.deepEqual((await value("get_document", { document })).nodes, {});
	assert.ok((await value("list_components", {}))["core/number"].schema.value);
	await value("write_file", { path: "ann/sample/sample.js", text: "export const value = 37;" });
	assert.deepEqual(await value("read_file", { path: "ann/sample/sample.js" }), { text: "export const value = 37;" });
	const noViewer = await call("screenshot", { document });
	assert.equal(noViewer.isError, true);
	assert.match(noViewer.content[0].text, /no viewer connected/);

	const socket = new WebSocket(`${server.url.replace("http", "ws")}/ws/${document}?viewer=ann-viewer`, { headers: as("ann") });
	try {
		socket.addEventListener("message", ({ data }) => {
			const message = JSON.parse(data);
			if (message.type === "request" && message.method === "screenshot") socket.send(JSON.stringify({ type: "response", id: message.id, result: { format: "png", base64: "iVBORw0KGgo=" } }));
		});
		await new Promise((resolve, reject) => {
			socket.addEventListener("open", resolve, { once: true });
			socket.addEventListener("error", reject, { once: true });
		});
		const shot = await call("screenshot", { document, viewer: "ann-viewer" });
		assert.deepEqual(shot.content[0], { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" });
	} finally {
		socket.close();
	}
});
