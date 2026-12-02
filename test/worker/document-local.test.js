import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, wranglerDev } from "../support/wrangler-dev.js";

let state, server;

before(async () => {
	state = mkdtempSync(join(tmpdir(), "lp-local-"));
	execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: root, stdio: "ignore" });
	server = await wranglerDev(state); // MODE=local, as configured: one Account, no sign-in
});

after(async () => {
	await server?.stop();
	rmSync(state, { recursive: true, force: true });
});

const post = (path, body, headers = {}) => fetch(`${server.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const open = (id, headers) => new Promise((resolve) => {
	const socket = new WebSocket(`${server.url.replace("http", "ws")}/ws/${id}`, { headers });
	socket.onopen = () => resolve(socket);
	socket.onerror = () => resolve(null);
});

test("local mode needs no sign-in: create, list and connect", async () => {
	const { id } = await (await post("/api/documents", { name: "Local" })).json();
	assert.equal((await (await fetch(`${server.url}/api/documents`)).json()).documents[0].name, "Local");
	const socket = await open(id);
	assert.ok(socket);
	socket.close();
});

test("a page on another site cannot open a socket or post text", async () => {
	const { id } = await (await post("/api/documents", { name: "Guarded" })).json();
	assert.equal(await open(id, { origin: "http://evil.example" }), null);
	const same = await open(id, { origin: server.url });
	assert.ok(same);
	same.close();
	const text = await fetch(`${server.url}/api/documents/${id}/transactions`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
	assert.equal(text.status, 415);
});
