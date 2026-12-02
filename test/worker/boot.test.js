import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, wranglerDev } from "../support/wrangler-dev.js";

let state, server;

before(async () => {
	state = mkdtempSync(join(tmpdir(), "lp-boot-"));
	execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: root, stdio: "ignore" });
	server = await wranglerDev(state);
});

after(async () => {
	await server?.stop();
	rmSync(state, { recursive: true, force: true });
});

test("/api/health queries D1", async () => {
	const res = await fetch(`${server.url}/api/health`);
	assert.equal(res.status, 200);
	const body = await res.json();
	assert.equal(body.ok, true);
	assert.equal(body.count, 0);
});

test("/ serves the shell with an import map", async () => {
	const res = await fetch(`${server.url}/`);
	assert.equal(res.status, 200);
	assert.match(res.headers.get("content-type"), /text\/html/);
	const html = await res.text();
	assert.match(html, /<script type="importmap">/);
	assert.match(html, /@ui-sdk\/web/);
});

test("vendored web.js is JavaScript", async () => {
	const res = await fetch(`${server.url}/vendor/ui-sdk/web.js`);
	assert.equal(res.status, 200);
	assert.match(res.headers.get("content-type"), /javascript/);
});
