import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { createTestHarness } from "wrangler";
import { createVersionStore } from "../../library/version-store.js";
import { createR2Blobs } from "../../worker/r2-blobs.js";
import { applyTransaction } from "../../core/operations.js";

const cloud = createTestHarness({ workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }] });
let url, store;
before(async () => {
	url = (await cloud.listen()).url;
	const { DB, COMPONENT_FILES } = await cloud.getWorker().getEnv();
	store = createVersionStore({ blobs: createR2Blobs(COMPONENT_FILES) });
	for (const name of (await readdir("migrations")).sort()) {
		const sql = await readFile(`migrations/${name}`, "utf8");
		for (const statement of sql.split(/;\s*\n/).map((part) => part.trim()).filter(Boolean)) await DB.prepare(statement).run();
	}
});
after(() => cloud.close());

const post = (body, headers) => ({ method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const at = (path) => new URL(path, url);
async function person(username) {
	const email = `${username}@example.com`;
	const cookies = new Map();
	const cookie = () => [...cookies.values()].join("; ");
	const request = async (path, init) => {
		const response = await fetch(at(path), { redirect: "manual", ...init, headers: { origin: url.origin, cookie: cookie(), ...init?.headers } });
		for (const line of response.headers.getSetCookie()) cookies.set(line.split("=", 1)[0], line.split(";", 1)[0]);
		return response;
	};
	assert.equal((await request("/api/auth/sign-in/magic-link", post({ email, callbackURL: "/" }))).status, 200);
	const { url: link } = await (await request(`/api/dev/last-link?email=${encodeURIComponent(email)}`)).json();
	await request(new URL(link).pathname + new URL(link).search);
	assert.equal((await request("/api/account/username", post({ username }))).status, 200);
	return { request, cookie };
}

async function waitFor(find) {
	for (let tries = 0; tries < 160; tries++) {
		const item = find();
		if (item) return item;
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	throw new Error("timed out waiting for the Document room");
}

async function open(t, person, id) {
	const socket = new WebSocket(at(`/ws?document=${id}`).href.replace("http", "ws"), { headers: { cookie: person.cookie(), origin: url.origin } });
	t.after(() => socket.close());
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	const send = (message) => socket.send(JSON.stringify(message));
	send({ type: "subscribe", document: id, viewer: "tab" });
	const initial = await waitFor(() => messages.find((message) => message.type === "document"));
	const entries = () => messages.filter((message) => message.type === "transaction").map((message) => message.entry);
	return {
		entries, send,
		async apply(operations) {
			const id = crypto.randomUUID();
			send({ type: "transaction", transaction: { id, name: "edit", operations } });
			return waitFor(() => {
				const failure = messages.find((message) => message.type === "rejected" && message.id === id);
				if (failure) throw new Error(failure.message);
				return entries().find((entry) => entry.id === id);
			});
		},
		read: () => entries().reduce(applyTransaction, initial.document),
	};
}

const component = "restore-owner/shape";
const insert = (path, value) => ({ type: "insert", path, value });
const set = (path, value) => ({ type: "set", path, value });
const remove = (path) => ({ type: "remove", path });
const wire = (node, input) => ({ from: { node: "source", output: "marks" }, to: { node, input } });

test("the Restore endpoint requires edit, restores a deleted node at the held version, and can be undone by its editor", async (t) => {
	const owner = await person("restore-owner");
	const viewer = await person("restore-viewer");
	const outsider = await person("restore-outsider");
	const { id } = await (await owner.request("/api/documents", post({ name: "Restore me" }))).json();
	const path = `/api/documents/${id}/restore-history`;
	assert.equal((await owner.request(`/api/documents/${id}/people`, post({ who: "restore-viewer", role: "view" }))).status, 201);
	assert.equal((await viewer.request(path, post({ position: 0 }, { "x-account-username": "restore-owner" }))).status, 403);
	assert.equal((await outsider.request(path, post({ position: 0 }))).status, 404);
	assert.equal((await fetch(at(path), post({ position: 0 }))).status, 401);

	const make = async (source, parent = null) => (await store.makeVersion({ component, parent, author: "restore-owner", files: { "shape.js": source } })).id;
	const v1 = await make(`export const schema = { keep: {}, gone: {} }; export const inputs = { marks: {}, gone: {} };`);
	const v2 = await make(`throw new Error("must not execute on the server");
		const base = { "keep": { default: () => 1 } };
		const fields = { ...base, newField: {} };
		export { fields as schema };
		export const inputs = { marks: {} };`, v1);
	const tab = await open(t, owner, id);
	const source = { component, x: 5, y: 0, data: { keep: 1 } };
	const target = { component, x: 10, y: 0, data: { keep: 2, gone: 3 } };
	const historical = await tab.apply([
		insert(["components", component], v1), insert(["nodes", "source"], source), insert(["nodes", "target"], target),
		insert(["edges", "kept"], wire("target", "marks")), insert(["edges", "retired"], wire("target", "gone")),
	]);
	await tab.apply([
		set(["components", component], v2), remove(["nodes", "target"]), remove(["edges", "retired"]),
		// The old wire id now points elsewhere and must not be overwritten when target comes back.
		set(["edges", "kept", "to", "node"], "source"), set(["nodes", "source", "x"], 50),
	]);
	const beforeRestore = tab.read();
	assert.equal((await owner.request(path, post({ position: 200 }))).status, 400);
	assert.equal((await owner.request(path, post({ position: historical.position, node: "missing" }))).status, 404);
	assert.equal((await owner.request(path, post({ position: historical.position, node: [] }))).status, 400);
	const response = await owner.request(path, post({ position: historical.position, node: "target", author: "restore-outsider" }, { "x-account-username": "restore-outsider" }));
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), { dropped: ["gone"] });
	const restored = await waitFor(() => tab.entries()[2]);
	assert.match(restored.name, /^restore target to /);
	assert.equal(restored.author, "restore-owner");
	assert.deepEqual(tab.read().components, { [component]: v2 });
	assert.deepEqual(tab.read().nodes, { source: { ...source, x: 50 }, target: { ...target, data: { keep: 2 } } });
	assert.deepEqual(tab.read().edges.kept, wire("source", "marks"));
	assert.deepEqual(Object.values(tab.read().edges), [wire("source", "marks"), wire("target", "marks")]);
	tab.send({ type: "undo", author: "ignored" });
	const undo = await waitFor(() => tab.entries()[3]);
	assert.equal(undo.undoes, restored.position);
	assert.deepEqual(tab.read(), beforeRestore);

	const whole = await owner.request(path, post({ position: historical.position }));
	assert.equal(whole.status, 200);
	assert.deepEqual(await whole.json(), { dropped: [] });
	await waitFor(() => tab.entries()[4]);
	assert.deepEqual(tab.read().components, { [component]: v1 });
	assert.deepEqual(tab.read().nodes, { source, target });
	assert.deepEqual(tab.read().edges, { kept: wire("target", "marks"), retired: wire("target", "gone") });
});
