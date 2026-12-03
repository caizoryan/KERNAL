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

test("/api/bootstrap gives the account, trust, Core's offers and the Document list in one call", async () => {
	const { id } = await (await fetch(`${server.url}/api/documents`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Poster" }) })).json();
	const boot = await (await fetch(`${server.url}/api/bootstrap`)).json();
	assert.deepEqual(boot.account, { id: "local", name: "local" });
	assert.deepEqual(boot.trusted, []);
	assert.deepEqual(boot.documents.map((doc) => doc.id), [id]);
	for (const name of ["circle", "frame", "group", "map", "number", "path", "rect", "shader", "slider", "text"]) {
		assert.match(boot.core[`core/${name}`]?.version ?? "", /^[0-9a-f]{64}$/);
	}
	assert.match(boot.core["core/rect"].version, /^[0-9a-f]{64}$/);
	assert.deepEqual(Object.keys(boot.core["core/rect"].manifest.schema).sort(), ["cornerRadius", "fill", "height", "stroke", "strokeWeight", "width", "x", "y"]);
	assert.equal((await (await fetch(`${server.url}/versions/${boot.core["core/rect"].version}/rect.js`)).text()).includes("export const transform"), true);
});

test("/api/bootstrap?document names the Document and the Role, or null; /d/<id> serves the shell", async () => {
	const { id } = (await (await fetch(`${server.url}/api/bootstrap`)).json()).documents[0];
	const boot = await (await fetch(`${server.url}/api/bootstrap?document=${id}`)).json();
	assert.deepEqual(boot.document, { id, name: "Poster", role: "owner" });
	assert.equal(boot.documents, undefined);
	assert.equal((await (await fetch(`${server.url}/api/bootstrap?document=nope`)).json()).document, null);
	const page = await fetch(`${server.url}/d/${id}`);
	assert.match(page.headers.get("content-type"), /text\/html/);
	assert.match(await page.text(), /<script type="importmap">/);
});
