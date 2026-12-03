import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, wranglerDev } from "../support/wrangler-dev.js";
import { authFixture, sessionCookie } from "../support/auth.js";

let state, server;
const accounts = { ann: "ann-session", bob: "bob-session" };
const d1 = (sql) => execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", state, "--command", sql], { cwd: root, stdio: "ignore" });
const call = (name, path, body, method = body ? "POST" : "GET") => fetch(`${server.url}${path}`, { method, headers: { cookie: sessionCookie(accounts[name]), "content-type": "application/json" }, body: body && JSON.stringify(body) });
const library = async (name, command, args) => {
	const res = args ? await call(name, `/api/library/${command}`, args) : await call(name, `/api/library/${command}`);
	return { status: res.status, ...(await res.json()) };
};
const ls = async (name, path) => (await library(name, `ls?path=${path}`)).result;
const manifest = { schema: { amount: { kind: "number", default: 0 } }, inputs: {}, outputs: { value: { kind: "number" } }, handles: false, time: false };
const code = (n) => `export const outputs = { value: { kind: "number" } }; export const n = ${n};\n`;

before(async () => {
	state = mkdtempSync(join(tmpdir(), "lp-library-"));
	execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: root, stdio: "ignore" });
	d1(Object.keys(accounts).map((name) => `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt, username) values ('${name}', '${name}', '${name}@x', 1, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z', '${name}'); insert into session values ('s-${name}', '2999-01-01T00:00:00.000Z', '${accounts[name]}', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z', null, null, '${name}');`).join(" "));
	server = await wranglerDev(state, { vars: authFixture });
});

after(async () => {
	await server?.stop();
	rmSync(state, { recursive: true, force: true });
});

test("Draft files: write, ls, find, read, mkdir, cp, mv, rm", async () => {
	await library("ann", "write", { path: "ann/ribbon/ribbon.js", text: code(1) });
	await library("ann", "write", { path: "ann/ribbon/icons/ribbon.svg", text: "<svg/>" });
	await library("ann", "mkdir", { path: "ann/ribbon/empty" });
	assert.deepEqual(await ls("ann", "ann"), [{ path: "ann/ribbon", type: "component" }]);
	assert.deepEqual(await ls("ann", "ann/ribbon"), [{ path: "ann/ribbon/empty", type: "folder" }, { path: "ann/ribbon/icons", type: "folder" }, { path: "ann/ribbon/ribbon.js", type: "file" }]);
	assert.deepEqual((await library("ann", "find?pattern=*.svg&path=ann")).result, ["ann/ribbon/icons/ribbon.svg"]);
	assert.equal((await library("ann", "read?path=ann/ribbon/ribbon.js")).result.text, code(1));

	await library("ann", "cp", { from: "ann/ribbon/icons", to: "ann/ribbon/art" });
	await library("ann", "mv", { from: "ann/ribbon/art/ribbon.svg", to: "ann/ribbon/art/r.svg" });
	assert.deepEqual(await ls("ann", "ann/ribbon/art"), [{ path: "ann/ribbon/art/r.svg", type: "file" }]);
	await library("ann", "rm", { path: "ann/ribbon/art" });
	await library("ann", "rm", { path: "ann/ribbon/empty" });
	assert.equal((await library("ann", "read?path=ann/ribbon/art/r.svg")).status, 400);
	assert.equal((await ls("ann", "ann/ribbon")).length, 2);

	await library("ann", "mv", { from: "ann/ribbon", to: "ann/band" });
	assert.deepEqual(await ls("ann", "ann"), [{ path: "ann/band", type: "component" }]);
	await library("ann", "mv", { from: "ann/band", to: "ann/ribbon" });
});

test("a Library refuses writes to Core, to versions, to other Accounts, and file/folder clashes", async () => {
	const refused = async (command, args, pattern) => {
		const res = await library("ann", command, args);
		assert.equal(res.status, 400);
		assert.match(res.error, pattern);
	};
	await refused("write", { path: "core/add/add.js", text: "x" }, /core components are read-only/);
	await refused("write", { path: "bob/x/x.js", text: "x" }, /under your own name/);
	await refused("write", { path: "ann/ribbon/ribbon.js/deeper", text: "x" }, /is a file/);
	await refused("write", { path: "ann/ribbon/icons", text: "x" }, /is a folder/);
	await refused("write", { path: "ann/ribbon/../x", text: "x" }, /bad path/);
	await refused("write", { path: "ann/ribbon/x.js", text: 5 }, /must be text or bytes/);
	await refused("mv", { from: "ann/ribbon", to: "ann/ribbon/inside" }, /into itself/);
	assert.equal((await library("bob", "read?path=ann/ribbon/ribbon.js")).status, 400, "another Account's Draft is not readable");
	assert.equal((await call("ann", "/api/library/nope", { path: "x" })).status, 404);
});

test("publishing makes an immutable version served with its MIME type and cache headers", async () => {
	assert.equal((await library("ann", "publish", { name: "ann/ribbon", manifest: { ...manifest, time: "x" } })).status, 400);
	const first = (await library("ann", "publish", { name: "ann/ribbon", manifest })).result;
	assert.equal(first.name, "ann/ribbon");
	assert.deepEqual(first.manifest, manifest);
	assert.deepEqual(first.parent, null);
	assert.equal((await library("ann", "publish", { name: "ann/ribbon", manifest })).result.id, first.id, "unchanged files, same version");

	const served = await fetch(`${server.url}/versions/${first.id}/ribbon.js`);
	assert.equal(served.status, 200);
	assert.equal(await served.text(), code(1));
	assert.match(served.headers.get("content-type"), /^text\/javascript/);
	assert.match(served.headers.get("cache-control"), /immutable/);
	assert.match((await fetch(`${server.url}/versions/${first.id}/icons/ribbon.svg`)).headers.get("content-type"), /^image\/svg\+xml/);
	assert.equal((await fetch(`${server.url}/versions/${first.id}/nope.js`)).status, 404);
	assert.equal((await fetch(`${server.url}/versions/${"0".repeat(64)}/ribbon.js`)).status, 404);

	await library("ann", "write", { path: "ann/ribbon/ribbon.js", text: code(2) });
	const second = (await library("ann", "publish", { name: "ann/ribbon", manifest })).result;
	assert.notEqual(second.id, first.id);
	assert.equal(second.parent, first.id);
	assert.equal(await (await fetch(`${server.url}/versions/${first.id}/ribbon.js`)).text(), code(1), "the old version is untouched");

	assert.equal((await library("ann", `read?path=ann/ribbon@${first.id}/ribbon.js`)).result.text, code(1));
	assert.equal((await library("ann", "write", { path: `ann/ribbon@${first.id}/ribbon.js`, text: "x" })).status, 400);

	const zip = await call("ann", "/api/library/zip?path=ann/ribbon");
	assert.equal(zip.headers.get("content-type"), "application/zip");
	assert.deepEqual([...new Uint8Array(await zip.arrayBuffer()).slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
});

test("Duplicate copies a version into a new component that descends from it", async () => {
	const head = (await library("ann", "publish", { name: "ann/ribbon", manifest })).result;
	assert.equal((await library("bob", "duplicate", { source: `ann/ribbon@${head.id}`, name: "bob/ribbon" })).status, 200);
	assert.equal((await library("bob", "duplicate", { source: `ann/ribbon@${head.id}`, name: "bob/ribbon" })).status, 400);
	assert.equal((await library("bob", "read?path=bob/ribbon/ribbon.js")).result.text, code(2));
	const copy = (await library("bob", "publish", { name: "bob/ribbon", manifest })).result;
	assert.notEqual(copy.id, head.id, "the same files under another name are another version");
	assert.equal(copy.name, "bob/ribbon");
	assert.equal(copy.parent, head.id);
	await library("bob", "write", { path: "bob/ribbon/ribbon.js", text: code(3) });
	assert.equal((await library("bob", "publish", { name: "bob/ribbon", manifest })).result.parent, copy.id);
	assert.equal((await library("bob", "duplicate", { source: "core/missing", name: "bob/m" })).status, 400);
});

test("names that are Object.prototype keys are not commands, files or versions", async () => {
	assert.equal((await call("ann", "/api/library/constructor")).status, 404);
	assert.equal((await call("ann", "/api/library/toString", { path: "x" })).status, 404);
	assert.equal((await library("ann", "read?path=ann/ribbon/toString")).status, 400);
	const id = (await library("ann", "publish", { name: "ann/ribbon", manifest })).result.id;
	assert.equal((await fetch(`${server.url}/versions/${id}/constructor`)).status, 404);
	assert.equal((await fetch(`${server.url}/versions/${id}/__proto__`)).status, 404);
});

test("Drafts and versions hold binary files, served with their MIME type", async () => {
	const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe]);
	const base64 = Buffer.from(bytes).toString("base64");
	assert.equal((await library("ann", "write", { path: "ann/pic/pic.js", text: code(1) })).status, 200);
	assert.equal((await library("ann", "write", { path: "ann/pic/pic.png", base64 })).status, 200);
	assert.equal((await library("ann", "read?path=ann/pic/pic.png")).result.base64, base64);
	assert.equal((await library("ann", "write", { path: "ann/pic/bad.png", base64: "!!" })).status, 400);
	const id = (await library("ann", "publish", { name: "ann/pic", manifest })).result.id;
	const served = await fetch(`${server.url}/versions/${id}/pic.png`);
	assert.equal(served.headers.get("content-type"), "image/png");
	assert.deepEqual([...new Uint8Array(await served.arrayBuffer())], [...bytes]);
	await library("ann", "cp", { from: "ann/pic/pic.png", to: "ann/pic/copy.png" });
	assert.equal((await library("ann", "read?path=ann/pic/copy.png")).result.base64, base64);
});

test("limits count bytes and files; cp onto an existing folder fails; find cannot backtrack", async () => {
	const big = "é".repeat(600_000);
	assert.match((await library("ann", "write", { path: "ann/lim/big.txt", text: big })).error, /too large/);
	for (let i = 0; i < 200; i++) await library("ann", "write", { path: `ann/lim/f${i}.txt`, text: "x" });
	assert.match((await library("ann", "write", { path: "ann/lim/over.txt", text: "x" })).error, /at most 200/);
	assert.equal((await library("ann", "write", { path: "ann/lim/f0.txt", text: "y" })).status, 200, "replacing a file is not a new one");

	await library("ann", "write", { path: "ann/dst/dst.js", text: code(1) });
	assert.match((await library("ann", "cp", { from: "ann/lim", to: "ann/dst" })).error, /already exists/);
	await library("ann", "mkdir", { path: "ann/dst/sub" });
	assert.match((await library("ann", "cp", { from: "ann/lim/f1.txt", to: "ann/dst/sub" })).error, /is a folder/);
	assert.match((await library("ann", "duplicate", { source: "ann/lim", name: "ann/dst" })).error, /already exists/);
	assert.equal((await library("ann", "cp", { from: "ann/lim/f1.txt", to: "ann/dst/f.txt" })).status, 200);

	const started = Date.now();
	const res = await library("ann", `find?pattern=${encodeURIComponent("**".repeat(30) + "*a*".repeat(30) + "zzz")}`);
	assert.deepEqual(res.result, []);
	assert.ok(Date.now() - started < 3000);
	assert.deepEqual((await library("ann", "find?pattern=ann/**/f.txt")).result, ["ann/dst/f.txt"]);
	assert.deepEqual((await library("ann", "find?pattern=ann/dst/*.txt")).result, ["ann/dst/f.txt"]);
});

test("a Document takes a component and updates along its version tree, undoably", async () => {
	const doc = (await (await call("ann", "/api/documents", { name: "D" })).json()).id;
	const held = async (name) => (await (await call(name, `/api/documents/${doc}/components`)).json()).components;
	const take = async (body) => call("ann", `/api/documents/${doc}/components`, body);

	await library("ann", "write", { path: "ann/ribbon/ribbon.js", text: code(1) });
	const v1 = (await (await take({ name: "ann/ribbon", manifest })).json()).version;
	assert.deepEqual(await held("ann"), [{ name: "ann/ribbon", version: v1, owner: "ann", manifest, trusted: true }]);

	await library("ann", "write", { path: "ann/ribbon/ribbon.js", text: code(9) });
	const v2 = (await (await take({ name: "ann/ribbon", manifest })).json()).version;
	assert.notEqual(v2, v1);
	assert.equal((await held("ann"))[0].version, v2);

	const tree = await (await call("ann", `/api/documents/${doc}/components/ann/ribbon/versions`)).json();
	assert.equal(tree.held, v2);
	const back = await (await take({ name: "ann/ribbon", version: v1 })).json();
	assert.equal(back.version, v1);
	assert.deepEqual((await (await call("ann", `/api/documents/${doc}/components/ann/ribbon/versions`)).json()).descendants.map((one) => one.id).includes(v2), true);
	assert.equal((await take({ name: "ann/other", version: v1 })).status, 400, "a version of another component is refused");
	assert.equal((await call("ann", `/api/documents/${doc}/components/ann/none/versions`)).status, 404);

	assert.equal((await call("ann", `/api/documents/${doc}/undo`, {})).status, 200);
	assert.equal((await held("ann"))[0].version, v2, "the pin change undid");

	await call("ann", `/api/documents/${doc}/link`, { link: "view" }, "PUT");
	assert.equal((await take({ name: "ann/ribbon", version: v1 })).status, 200);
	const bob = (await held("bob"))[0];
	assert.deepEqual([bob.owner, bob.trusted], ["ann", false]);
});

test("Trust: another Account's versions are untrusted until trusted, per Account", async () => {
	const doc = (await (await call("ann", "/api/documents", { name: "T" })).json()).id;
	await call("ann", `/api/documents/${doc}/link`, { link: "view" }, "PUT");
	await library("ann", "write", { path: "ann/gate/gate.js", text: code(5) });
	await call("ann", `/api/documents/${doc}/components`, { name: "ann/gate", manifest });
	const trusted = async (name) => (await (await call(name, `/api/documents/${doc}/components`)).json()).components[0].trusted;

	assert.equal(await trusted("ann"), true);
	assert.equal(await trusted("bob"), false);
	assert.equal((await call("bob", "/api/trust", { account: "core" })).status, 400);
	assert.deepEqual(await (await call("bob", "/api/trust", { account: "ann" })).json(), { trusted: "ann" });
	await call("bob", "/api/trust", { account: "ann" });
	assert.deepEqual(await (await call("bob", "/api/trust")).json(), { trusted: ["ann"] });
	assert.equal(await trusted("bob"), true);
	assert.deepEqual(await (await call("ann", "/api/trust")).json(), { trusted: [] });
	await call("bob", "/api/trust/ann", undefined, "DELETE");
	assert.equal(await trusted("bob"), false);
});
