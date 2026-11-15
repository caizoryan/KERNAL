// Two real `wrangler dev` instances, the second pointed at the first as its peer (--var PEER:<url>,
// no authentication): a Document made on the second reaches the first, edits on either side reach
// the other, and they catch up after either one was stopped, edited and restarted.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wranglerDev } from "../support/wrangler-dev.js";

async function tab(url, id, name) {
	const socket = new WebSocket(`${url.replace("http", "ws")}/ws?document=${id}`);
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket failed")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer: name }));
	return { messages, send: (message) => socket.send(JSON.stringify(message)), close: () => socket.close() };
}

async function until(find, what, tries = 900) {
	for (let attempt = 0; attempt < tries; attempt++) {
		const found = await find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`timed out waiting for ${what}`);
}

// The nodes a fresh tab on `url` is sent for the Document, or null while that server has no such Document.
async function nodes(url, id) {
	const viewer = await tab(url, id, "reader");
	try {
		const answer = await until(() => viewer.messages.find((message) => message.type === "document" || message.type === "rejected"), "an answer");
		return answer.document?.nodes ?? null;
	} finally {
		viewer.close();
	}
}

async function edit(url, id, key) {
	const viewer = await tab(url, id, "editor");
	try {
		await until(() => viewer.messages.some((message) => message.type === "document"), "the Document");
		viewer.send({ type: "transaction", transaction: { id: key, name: "add node", author: "t", operations: [{ type: "insert", path: ["nodes", key], value: { component: "number", x: 0, y: 0, data: {} } }] } });
		await until(() => viewer.messages.some((message) => message.type === "transaction"), "the Transaction");
	} finally {
		viewer.close();
	}
}

const has = (url, id, ...keys) =>
	until(async () => {
		const there = (await nodes(url, id)) ?? {};
		return keys.every((key) => key in there);
	}, `${keys} on ${url}`);

test("two wrangler dev instances sync a Document both ways, including after one was stopped, edited and restarted", async () => {
	const states = [await mkdtemp(join(tmpdir(), "cloud-state-")), await mkdtemp(join(tmpdir(), "local-state-"))];
	let cloud = await wranglerDev(states[0]);
	let local = await wranglerDev(states[1], { vars: { PEER: cloud.url } });
	try {
		const { id } = await (await fetch(`${local.url}/api/documents`, { method: "POST", body: "{}" })).json();
		await edit(local.url, id, "fromLocal");
		await has(cloud.url, id, "fromLocal");

		await edit(cloud.url, id, "fromCloud");
		await has(local.url, id, "fromCloud", "fromLocal");

		// The cloud stops; the local one is edited meanwhile; the cloud comes back on the same address.
		await cloud.stop();
		await edit(local.url, id, "whileCloudWasDown");
		cloud = await wranglerDev(states[0], { port: cloud.port });
		await has(cloud.url, id, "whileCloudWasDown");

		// The local one stops; the cloud is edited; the local one comes back and is asked for the Document.
		await local.stop();
		await edit(cloud.url, id, "whileLocalWasDown");
		local = await wranglerDev(states[1], { vars: { PEER: cloud.url }, port: local.port });
		await has(local.url, id, "whileLocalWasDown");
		await edit(local.url, id, "afterRestart");
		await has(cloud.url, id, "afterRestart");

		assert.deepEqual(Object.keys(await nodes(cloud.url, id)).sort(), Object.keys(await nodes(local.url, id)).sort());
	} finally {
		await local.stop();
		await cloud.stop();
		for (const state of states) await rm(state, { recursive: true, force: true });
	}
});
