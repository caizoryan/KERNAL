// The Library in the Worker, whole: an agent over MCP writes a component, reloads components for a
// Document and the Document holds a version the browser can load; a component folder downloads.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestHarness } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const server = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
let url;
before(async () => (url = (await server.listen()).url));
after(() => server.close());

async function agent() {
	const client = new Client({ name: "test-agent", version: "0" });
	await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", url)));
	return {
		client,
		async call(name, args = {}) {
			const result = await client.callTool({ name, arguments: args });
			const text = result.content.find((part) => part.type === "text")?.text ?? "";
			if (result.isError) throw new Error(text);
			return /^[\[{]|^null$/.test(text) ? JSON.parse(text) : text;
		},
	};
}
const create = async () => (await (await fetch(new URL("/api/documents", url), { method: "POST", body: "{}" })).json()).id;

test("a new Account's Library lists Core, and the file tools are offered", async () => {
	const mcp = await agent();
	const tools = (await mcp.client.listTools()).tools.map((tool) => tool.name);
	for (const name of ["list_files", "find_files", "read_file", "write_file", "make_folder", "copy_file", "move_file", "remove_file"]) assert.ok(tools.includes(name), name);
	assert.ok((await mcp.call("list_files", { path: "core" })).some((entry) => entry.path === "core/add"));
	assert.match(await mcp.call("read_file", { path: "core/add/add.js" }), /export/);
	await assert.rejects(mcp.call("write_file", { path: "core/add/add.js", text: "x" }), /read-only/);
	await mcp.client.close();
});

test("an agent writes a new component and reloads: the Document holds a version whose files are served", async () => {
	const id = await create();
	const mcp = await agent();
	await mcp.call("write_file", { path: "aaryan/hello/hello.js", text: "export const id = 'hello';\n" });
	await mcp.call("apply_transaction", { document: id, edit: "addNode", args: [{ id: "n1", component: "aaryan/hello", x: 0, y: 0 }] });

	const reloaded = await mcp.call("reload_components", { document: id });
	const held = (await mcp.call("get_document", { document: id })).components["aaryan/hello"];
	assert.match(held, /^[0-9a-f]{64}$/);
	assert.deepEqual(reloaded.updated, { "aaryan/hello": held });

	const record = await (await fetch(new URL(`/api/versions/${held}`, url))).json();
	assert.equal(record.main, "hello.js");
	assert.equal(record.author, "aaryan");
	assert.equal(await (await fetch(new URL(`/modules/${held}/components/hello.js`, url))).text(), "export const id = 'hello';\n");

	await mcp.call("undo", { document: id });
	assert.equal((await mcp.call("get_document", { document: id })).components["aaryan/hello"], undefined);
	await mcp.client.close();
});

test("a component folder downloads as a zip of its Draft's files", async () => {
	const mcp = await agent();
	await mcp.call("write_file", { path: "aaryan/zipped/zipped.js", text: "Z" });
	await mcp.call("write_file", { path: "aaryan/zipped/lib/util.js", text: "U" });
	const response = await fetch(new URL("/api/library/aaryan/zipped/download", url));
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("content-type"), "application/zip");
	const dir = await mkdtemp(join(tmpdir(), "download-"));
	await writeFile(join(dir, "z.zip"), new Uint8Array(await response.arrayBuffer()));
	execFileSync("unzip", ["-q", join(dir, "z.zip"), "-d", join(dir, "out")]);
	assert.equal(await readFile(join(dir, "out/zipped.js"), "utf8"), "Z");
	assert.equal(await readFile(join(dir, "out/lib/util.js"), "utf8"), "U");
	assert.equal((await fetch(new URL("/api/library/aaryan/missing/download", url))).status, 404);
	await mcp.client.close();
});
