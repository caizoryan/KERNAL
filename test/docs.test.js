import test from "node:test";
import assert from "node:assert/strict";
import { readDocs } from "../scripts/docs-manifest.js";
import { docsRoute } from "../worker/docs.js";

const catalog = await readDocs();
const request = (path, method = "GET") => docsRoute(new Request(`https://example.test${path}`, { method }), catalog);
const read = async (path) => {
	const response = request(path);
	assert.equal(response.status, 200);
	assert.match(response.headers.get("content-type"), /^text\/html/);
	return response.text();
};

test("the overview links to guides, the glossary, and the decision index", async () => {
	const html = await read("/docs");
	assert.match(html, /<h1>Local Publisher\.<\/h1>/);
	assert.match(html, /href="\/docs" aria-current="page"/);
	assert.match(html, /<a href="\/docs\/principles">Goals and principles<\/a>/);
	assert.match(html, /<a href="\/docs\/glossary">Glossary<\/a>/);
	assert.match(html, /<a href="\/docs\/adr">Architecture decisions<\/a>/);
	assert.match(html, /href="#a-map-of-the-repository"/);
	assert.match(html, /id="a-map-of-the-repository"/);
});

test("glossary terms and sections have distinct anchors", async () => {
	const html = await read("/docs/glossary");
	assert.match(html, /<p id="document"><strong>Document<\/strong>:/);
	assert.match(html, /<h3 id="the-graph"/);
	const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
	assert.equal(ids.length, new Set(ids).size);
});

test("the ADR index includes every record, and superseded ADRs link to replacements", async () => {
	const index = await read("/docs/adr");
	for (const record of catalog.records) assert.ok(index.includes(`href="${record.url}"><span class="record-id">${record.id}`));
	const superseded = await read(catalog.records.find(({ id }) => id === "0003").url);
	for (const id of ["0015", "0021"]) {
		const replacement = catalog.records.find((record) => record.id === id);
		assert.ok(superseded.includes(`<a href="${replacement.url}">ADR-${id}</a>`));
	}
	assert.match(superseded, /<p class="status">superseded by/);
	assert.doesNotMatch(superseded, /<p>Status:/);
});

test("the Architecture sidebar holds all ADRs in a collapsible list", async () => {
	const overview = await read("/docs");
	const list = overview.match(/<details class="adr-chapters">([\s\S]*?)<\/details>/)?.[1];
	assert.ok(list);
	assert.ok(list.includes(`<summary>All ${catalog.records.length} decisions</summary>`));
	assert.equal((list.match(/<li>/g) ?? []).length, catalog.records.length);
	for (const record of catalog.records) assert.ok(list.includes(`href="${record.url}"`));

	const oldest = catalog.records[0];
	const record = await read(oldest.url);
	assert.match(record, /<details class="adr-chapters" open>/);
	assert.ok(record.includes(`href="${oldest.url}" aria-current="page"`));
});

test("source and trailing-slash URLs redirect without losing the query", async () => {
	for (const [path, canonical] of [["/docs/", "/docs"], ["/GLOSSARY.md", "/docs/glossary"], ["/docs/mcp.md?x=1", "/docs/mcp?x=1"]]) {
		const response = request(path);
		assert.equal(response.status, 308);
		assert.equal(response.headers.get("location"), `https://example.test${canonical}`);
	}
	const head = request("/docs", "HEAD");
	assert.equal(head.status, 200);
	assert.equal(await head.text(), "");
	assert.equal(request("/docs/missing"), null);
	assert.equal(request("/docs", "POST"), null);
});
