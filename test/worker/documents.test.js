// The Documents page's side of the Worker: list, create and rename Documents (a name is a label,
// the id is the address), previews in R2, and the fixed font list served from R2.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";
import { seedFonts } from "../../scripts/seed-fonts.js";

const server = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
let url;
before(async () => (url = (await server.listen()).url));
after(() => server.close());

const at = (path) => new URL(path, url);
const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const create = async (name) => (await (await fetch(at("/api/documents"), { method: "POST", ...json(name === undefined ? {} : { name }) })).json()).id;
const details = async () => (await fetch(at("/api/documents/details"))).json();
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test("a created Document is listed with its label and dates, and opens by id", async () => {
	const id = await create("Poster");
	const entry = (await details()).find((document) => document.id === id);
	assert.equal(entry.name, "Poster");
	assert.ok(Date.parse(entry.created) > 0);
	assert.ok(Date.parse(entry.updated) >= Date.parse(entry.created));
	assert.ok((await (await fetch(at("/api/documents"))).json()).includes(id));
	assert.equal((await fetch(at(`/d/${id}`))).status, 200);
});

test("a Document made without a name is called Untitled", async () => {
	const id = await create();
	assert.equal((await details()).find((document) => document.id === id).name, "Untitled");
});

test("renaming changes the label only: the URL keeps working and two Documents may share a name", async () => {
	const [first, second] = [await create("Same"), await create("Other")];
	const renamed = await fetch(at(`/api/documents/${second}`), { method: "PATCH", ...json({ name: "Same" }) });
	assert.equal(renamed.status, 200);
	const listed = await details();
	assert.deepEqual(listed.filter((document) => document.name === "Same").map((document) => document.id).sort(), [first, second].sort());
	assert.equal((await fetch(at(`/d/${second}`))).status, 200);
	assert.equal((await fetch(at(`/api/documents/${"0".repeat(32)}`), { method: "PATCH", ...json({ name: "x" }) })).status, 404);
	assert.equal((await fetch(at(`/api/documents/${first}`), { method: "PATCH", ...json({ name: "  " }) })).status, 400);
});

test("a Document's activity moves its updated date", async () => {
	const id = await create("Active");
	const before = (await details()).find((document) => document.id === id).updated;
	const socket = new WebSocket(at(`/ws?document=${id}`).href.replace("http", "ws"));
	await new Promise((resolve) => socket.addEventListener("open", resolve));
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer: "t" }));
	await new Promise((resolve) => setTimeout(resolve, 200));
	socket.send(JSON.stringify({ type: "transaction", transaction: { id: "t1", name: "add", author: "t", operations: [{ type: "insert", path: ["nodes", "n1"], value: { kind: "text" } }] } }));
	let updated = before;
	for (let tries = 0; tries < 300 && updated === before; tries++) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		updated = (await details()).find((document) => document.id === id).updated;
	}
	socket.close();
	assert.ok(Date.parse(updated) > Date.parse(before));
});

test("a preview is stored by Document id and replaced by the next", async () => {
	const id = await create("Previewed");
	assert.equal((await fetch(at(`/api/documents/${id}/preview`))).status, 404);
	const saved = await fetch(at(`/api/documents/${id}/preview`), { method: "POST", headers: { "content-type": "image/png" }, body: PNG });
	assert.equal(saved.status, 204);
	const read = await fetch(at(`/api/documents/${id}/preview`));
	assert.equal(read.headers.get("content-type"), "image/png");
	assert.deepEqual(new Uint8Array(await read.arrayBuffer()), PNG);
	const next = Uint8Array.from([...PNG, 9]);
	await fetch(at(`/api/documents/${id}/preview`), { method: "POST", body: next });
	assert.deepEqual(new Uint8Array(await (await fetch(at(`/api/documents/${id}/preview`))).arrayBuffer()), next);
});

test("a preview asked for at its time's URL is kept by the browser for good; without, it is asked about and answered 304 while unchanged", async () => {
	const id = await create();
	await fetch(at(`/api/documents/${id}/preview`), { method: "POST", body: PNG });
	const versioned = await fetch(at(`/api/documents/${id}/preview?v=123`));
	assert.equal(versioned.headers.get("cache-control"), "private, max-age=31536000, immutable");
	const plain = await fetch(at(`/api/documents/${id}/preview`));
	assert.equal(plain.headers.get("cache-control"), "private, no-cache");
	const again = await fetch(at(`/api/documents/${id}/preview`), { headers: { "if-none-match": plain.headers.get("etag") } });
	assert.equal(again.status, 304);
});

test("a preview must be a PNG of a Document that exists", async () => {
	const id = await create("Bad");
	assert.equal((await fetch(at(`/api/documents/${id}/preview`), { method: "POST", body: "not a png" })).status, 400);
	assert.equal((await fetch(at(`/api/documents/${"1".repeat(32)}/preview`), { method: "POST", body: PNG })).status, 404);
});

test("the font list is the prebaked one served from R2, and each font loads from /fonts", async () => {
	assert.deepEqual(await (await fetch(at("/api/fonts"))).json(), [], "nothing is offered until the list is seeded");
	await seedFonts((await server.getWorker().getEnv()).FONTS, new URL("../../fonts/", import.meta.url));
	const families = await (await fetch(at("/api/fonts"))).json();
	assert.ok(families.includes("Inter") && families.includes("Hermit"), families.join());
	assert.deepEqual(families, [...families].sort((a, b) => a.localeCompare(b)));
	const css = await (await fetch(at("/fonts.css"))).text();
	const [, file] = css.match(/font-family:\s*"Inter"[^}]*url\("([^"]+)"\)/);
	const font = await fetch(at(file));
	assert.equal(font.status, 200);
	assert.match(font.headers.get("content-type"), /font\//);
	assert.ok((await font.arrayBuffer()).byteLength > 10_000);
	assert.equal((await fetch(at("/fonts/manifest.json"))).status, 404, "only listed font files are served");
	assert.equal((await fetch(at("/fonts/nope.ttf"))).status, 404);
});

test("the Documents page is served at /", async () => {
	const page = await fetch(at("/"));
	assert.equal(page.status, 200);
	assert.match(await page.text(), /Documents/);
});
