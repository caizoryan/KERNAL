// `wrangler dev` itself, as `npm run worker` runs it: a Document survives stopping and restarting it
// (on-disk persistence), and a changed Core component makes a new version, live or on restart.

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
const fixtureFile = "zz-fixture/zz-fixture.js";
const fixtureSource = (version) => `export const id = "zz-fixture";\nexport const version = ${version};\n`;

// Polls the offered Core versions until \`accept\` likes the one for \`component\`.
async function versionOf(component, accept) {
	for (let tries = 0; tries < 150; tries++) {
		const offered = (await (await fetch(`${base}/api/component-versions`)).json())[component];
		if (offered && accept(offered)) return offered;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`no matching version of ${component}`);
}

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

test("a Document survives stopping and restarting wrangler dev; a changed Core component makes a new version", async () => {
	const state = await mkdtemp(join(tmpdir(), "worker-state-"));
	const fixture = join(root, "components", "zz-fixture", "zz-fixture.js");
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

		await writeFile(fixture, fixtureSource(1));
		const initial = await versionOf("core/zz-fixture", () => true);
		assert.match(await (await fetch(`${base}/modules/${initial.id}/components/${fixtureFile}`)).text(), /version = 1/, "a component added while running becomes a Core version, served from its URL");
		await writeFile(fixture, fixtureSource(2));
		const second = await versionOf("core/zz-fixture", (offered) => offered.id !== initial.id);
		assert.equal((await (await fetch(`${base}/api/versions/${second.id}`)).json()).parent, initial.id, "a changed component makes a version whose parent is the previous one");
		assert.match(await (await fetch(`${base}/modules/${initial.id}/components/${fixtureFile}`)).text(), /version = 1/, "the earlier version is still served as it was");
		assert.equal((await versionOf("core/zz-fixture", () => true)).id, second.id, "an unchanged component makes no version");
		await stop();
		await writeFile(fixture, fixtureSource(3));

		stop = await wrangler(state);
		const third = (await (await fetch(`${base}/api/component-versions`)).json())["core/zz-fixture"];
		assert.notEqual(third.id, second.id);
		assert.equal((await (await fetch(`${base}/api/versions/${third.id}`)).json()).parent, second.id, "restarting with a changed Core component makes a version whose parent is the previous one");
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
