import { test } from "node:test";
import assert from "node:assert/strict";
import { createTestHarness } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { requestHistoryRestore } from "../../app/history-restore.js";

const component = "me/dynamic";
const node = "target";
const insert = (path, value) => ({ type: "insert", path, value });
const set = (path, value) => ({ type: "set", path, value });

test("dynamic Restore accepts only the held version's declarative keys, including after a version changes before retry", async (t) => {
	const worker = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc" }] });
	t.after(() => worker.close());
	const { url } = await worker.listen();
	const request = (path, options) => fetch(new URL(path, url), options);
	const client = new Client({ name: "restore-fixture", version: "0" });
	await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", url)));
	t.after(() => client.close());
	const { id } = await (await request("/api/documents", { method: "POST", body: "{}" })).json();
	async function tool(name, args = {}) {
		const { content, isError } = await client.callTool({ name, arguments: { document: id, ...args } });
		assert.ok(!isError, content[0]?.text);
		return JSON.parse(content[0].text);
	}
	const edit = (...operations) => tool("apply_transaction", { name: "edit", operations });
	const read = () => tool("get_document");
	async function hold(field) {
		await tool("write_file", { path: `${component}/dynamic.js`, text: `
			if (typeof window === "undefined") throw new Error("must not execute component code on server");
			export const schema = Object.fromEntries([[${JSON.stringify(field)}, {}]]);
			export const inputs = "ANY";` });
		return (await tool("reload_components")).updated[component];
	}
	await edit(insert(["nodes", node], { component, x: 0, y: 0, data: { keep: 1, gone: 2 } }));
	const historicalVersion = await hold("gone");
	const shown = await read();
	const { position } = (await tool("get_log")).at(-1);
	const oldLiveVersion = await hold("stale");
	await edit(set(["nodes", node, "data", "keep"], 9));
	const body = { position, node };
	let liveVersion;
	await assert.rejects(requestHistoryRestore(request, id, body, shown, async () => {
		liveVersion = await hold("keep");
		return { component, version: oldLiveVersion, fields: ["stale"], inputs: "ANY" };
	}), { status: 409 });
	assert.notEqual(liveVersion, historicalVersion);
	assert.equal((await read()).nodes[node].data.keep, 9);

	const logBefore = await tool("get_log");
	assert.deepEqual(await requestHistoryRestore(request, id, body, shown, async () => ({
		component, version: liveVersion, fields: ["keep"], inputs: "ANY",
	})), { dropped: ["gone"] });
	assert.deepEqual((await read()).nodes[node].data, { keep: 1 });
	assert.deepEqual((await read()).components, { [component]: liveVersion });
	const logAfter = await tool("get_log");
	assert.equal(logAfter.length, logBefore.length + 1);
	assert.match(logAfter.at(-1).name, /^restore target to /);
});
