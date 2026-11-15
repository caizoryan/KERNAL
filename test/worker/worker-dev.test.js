// `wrangler dev` itself, as `npm run worker` runs it: a Document survives stopping and restarting it
// (on-disk persistence), and an edited component file is served afresh without a restart.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const PORT = Number(process.env.WORKER_DEV_PORT ?? 8791);
const base = `http://127.0.0.1:${PORT}`;

// Starts `wrangler dev` persisting to `state`; resolves with a stop function once it is serving.
async function wrangler(state) {
	const child = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", state, "--inspector-port", "0"], { cwd: root, stdio: "ignore", detached: true });
	const stop = () => new Promise((resolve) => {
		child.once("exit", resolve);
		try { process.kill(-child.pid, "SIGTERM"); } catch { resolve(); }
	});
	for (let tries = 0; tries < 300; tries++) {
		try {
			if ((await fetch(`${base}/api/components`)).ok) return stop;
		} catch {}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	await stop();
	throw new Error("wrangler dev did not start");
}

async function open(id) {
	const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws?document=${id}`);
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve) => socket.addEventListener("open", resolve));
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer: "t" }));
	for (let tries = 0; tries < 100 && !messages.some((message) => message.type === "document"); tries++) await new Promise((resolve) => setTimeout(resolve, 50));
	return { messages, socket };
}

test("a Document survives stopping and restarting wrangler dev; edited components are served live", async () => {
	const state = await mkdtemp(join(tmpdir(), "worker-state-"));
	const fixture = join(root, "components", "zz-fixture", "helper.js");
	await mkdir(join(root, "components", "zz-fixture"), { recursive: true });
	let stop = await wrangler(state);
	try {
		const { id } = await (await fetch(`${base}/api/documents`, { method: "POST", body: "{}" })).json();
		const first = await open(id);
		first.socket.send(JSON.stringify({ type: "transaction", transaction: { id: "t1", name: "add node", author: "t", operations: [{ type: "insert", path: ["nodes", "n1"], value: { kind: "text" } }] } }));
		for (let tries = 0; tries < 100 && !first.messages.some((message) => message.type === "transaction"); tries++) await new Promise((resolve) => setTimeout(resolve, 50));
		assert.ok(first.messages.some((message) => message.type === "transaction"), "the Transaction was applied");
		first.socket.send(JSON.stringify({ type: "undo", author: "t" }));
		for (let tries = 0; tries < 100 && first.messages.filter((message) => message.type === "transaction").length < 2; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
		first.socket.send(JSON.stringify({ type: "redo", author: "t" }));
		for (let tries = 0; tries < 100 && first.messages.filter((message) => message.type === "transaction").length < 3; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
		first.socket.send(JSON.stringify({ type: "undo", author: "t" }));
		for (let tries = 0; tries < 100 && first.messages.filter((message) => message.type === "transaction").length < 4; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(first.messages.filter((message) => message.type === "transaction").length, 4, "edit, undo, redo, undo");
		first.socket.close();

		await writeFile(fixture, "export const version = 1;\n");
		let served = "";
		for (let tries = 0; tries < 100 && !served.includes("version = 1"); tries++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			served = await (await fetch(`${base}/modules/g1/components/zz-fixture/helper.js`)).text();
		}
		assert.match(served, /version = 1/, "a component file added while running is served");
		await writeFile(fixture, "export const version = 2;\n");
		for (let tries = 0; tries < 100 && !served.includes("version = 2"); tries++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			served = await (await fetch(`${base}/modules/g2/components/zz-fixture/helper.js`)).text();
		}
		assert.match(served, /version = 2/, "an edited component file is served afresh");

		await stop();
		stop = await wrangler(state);
		const again = await open(id);
		const document = again.messages.find((message) => message.type === "document");
		assert.equal(document.document.nodes.n1, undefined, "the Document came back as left, with the last undo applied");
		assert.deepEqual(document.log.map(({ name, author }) => [name, author]), [["add node", "t"], ["undo add node", "t"], ["redo add node", "t"], ["undo add node", "t"]], "the Log came back from the Automerge copy");
		again.socket.send(JSON.stringify({ type: "redo", author: "t" })); // the redo order came back too
		for (let tries = 0; tries < 100 && !again.messages.some((message) => message.type === "transaction"); tries++) await new Promise((resolve) => setTimeout(resolve, 50));
		assert.ok(again.messages.find((message) => message.type === "transaction")?.entry.operations.length, "redo after the restart applied");
		again.socket.close();
	} finally {
		await stop();
		await rm(join(root, "components", "zz-fixture"), { recursive: true, force: true });
		await rm(state, { recursive: true, force: true });
	}
});
