import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { createTestHarness } from "wrangler";

const cloud = createTestHarness({
	workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }],
});
let url;
before(async () => {
	url = (await cloud.listen()).url;
	const { DB } = await cloud.getWorker().getEnv();
	for (const file of (await readdir("migrations")).sort()) {
		const sql = await readFile(`migrations/${file}`, "utf8");
		for (const statement of sql.split(/;\s*\n/).map((part) => part.trim()).filter(Boolean)) await DB.prepare(statement).run();
	}
});
after(() => cloud.close());

const path = (id, action = "") => `/api/documents/${id}${action}`;
async function signedIn(username) {
	let cookie;
	const request = async (path, method = "GET", body) => {
		const headers = { origin: url.origin, ...(cookie && { cookie }), ...(body && { "content-type": "application/json" }) };
		const response = await fetch(new URL(path, url), { method, headers, redirect: "manual", ...(body && { body: JSON.stringify(body) }) });
		const cookies = response.headers.getSetCookie().map((line) => line.split(";")[0]);
		if (cookies.length) cookie = cookies.join("; ");
		return response;
	};
	const email = `${username}@example.com`;
	assert.equal((await request("/api/auth/sign-in/magic-link", "POST", { email, callbackURL: "/" })).status, 200);
	const { url: link } = await (await request(`/api/dev/last-link?email=${encodeURIComponent(email)}`)).json();
	await request(new URL(link).pathname + new URL(link).search);
	assert.equal((await request("/api/account/username", "POST", { username })).status, 200);
	return { username, request, cookie: () => cookie };
}

async function checked(response, status = 200) {
	const body = await response.text();
	assert.equal(response.status, status, body);
	return body ? JSON.parse(body) : undefined;
}

async function until(find) {
	for (let tries = 0; tries < 100; tries++) {
		const found = find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	assert.fail("no websocket reply");
}

async function tab(t, who, id) {
	const socket = new WebSocket(new URL(`/ws?document=${id}`, url.href.replace("http", "ws")), { headers: { origin: url.origin, cookie: who.cookie() } });
	t.after(() => socket.close());
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	const send = (message) => socket.send(JSON.stringify(message));
	send({ type: "subscribe", viewer: "merge-test" });
	const initial = await until(() => messages.find(({ type }) => type === "document"));
	return {
		initial, messages,
		async edit(...operations) {
			const id = crypto.randomUUID();
			send({ type: "transaction", transaction: { id, name: "edit", operations } });
			const reply = await until(() => messages.find((message) => message.entry?.id === id || message.id === id));
			assert.equal(reply.type, "transaction", JSON.stringify(reply));
		},
	};
}

const insert = (path, value) => ({ type: "insert", path, value });
const set = (path, value) => ({ type: "set", path, value });
const share = (owner, id, other, role) => owner.request(path(id, "/people"), "POST", { who: other.username, role });
const merge = (person, branch, direction, token) => person.request(path(branch, "/merge-history"), "POST", { direction, token });

async function fork(t, tag) {
	const owner = await signedIn(`${tag}-owner`);
	const designer = await signedIn(`${tag}-designer`);
	const { id: original } = await checked(await owner.request("/api/documents", "POST", { name: "Original" }), 201);
	const target = await tab(t, owner, original);
	await target.edit(insert(["nodes", "n"], { x: 0, y: 0 }), insert(["components", "owner/pen"], "base"));
	await checked(await share(owner, original, designer, "view"), 201);
	const { id: branch } = await checked(await designer.request(path(original, "/branches"), "POST", { name: "Experiment" }), 201);
	await checked(await share(designer, branch, owner, "view"), 201);
	return { owner, designer, original, branch, target, experiment: await tab(t, designer, branch) };
}

test("preview reports conflicts without changing either Document; accept persists and broadcasts the Automerge merge", async (t) => {
	const { owner, designer, original, branch, target, experiment } = await fork(t, "merging");
	await target.edit(set(["nodes", "n", "x"], 5), insert(["nodes", "same"], { x: 1 }), set(["components", "owner/pen"], "original"));
	await experiment.edit(set(["nodes", "n", "x"], 10), set(["nodes", "n", "y"], 20), insert(["nodes", "same"], { x: 2 }), set(["components", "owner/pen"], "branch"));
	assert.equal((await merge(designer, branch, "merge")).status, 403, "viewing the target is not enough");
	const preview = await checked(await merge(owner, branch, "merge"));
	assert.deepEqual(preview.conflicts.sort((a, b) => a.path.join().localeCompare(b.path.join())), [
		{ path: ["components", "owner/pen"], base: "base", source: "branch", target: "original" },
		{ path: ["nodes", "n", "x"], base: 0, source: 10, target: 5 },
		{ path: ["nodes", "same"], source: { x: 2 }, target: { x: 1 } },
	]);
	assert.deepEqual(preview.before.nodes.n, { x: 5, y: 0 });
	assert.equal(preview.after.nodes.n.y, 20);
	assert.deepEqual((await tab(t, owner, original)).initial.document, preview.before);
	assert.equal(target.messages.some(({ entry }) => entry?.name === "merge branch"), false);
	assert.deepEqual(await checked(await merge(owner, branch, "merge", preview.token)), { ok: true });
	const entry = (await until(() => target.messages.find(({ entry }) => entry?.name === "merge branch"))).entry;
	assert.ok(entry.operations.some(({ path, value }) => path.join() === "nodes,n,y" && value === 20));
	assert.equal(experiment.messages.some(({ entry }) => entry?.name === "merge branch"), false);
	const reopened = (await tab(t, owner, original)).initial;
	assert.deepEqual(reopened.document, preview.after);
	assert.equal(reopened.position, 3, "the two diverging edits are in the Log, not an extra merge Transaction");
});

test("update accepts with view-only source access, but rejects stale heads or revoked access", async (t) => {
	const { owner, designer, original, branch, target, experiment } = await fork(t, "updating");
	await target.edit(set(["nodes", "n", "x"], 5));
	const first = await checked(await merge(designer, branch, "update"));
	await target.edit(set(["nodes", "n", "y"], 10));
	assert.equal((await merge(designer, branch, "update", first.token)).status, 409, "source changed");
	const second = await checked(await merge(designer, branch, "update"));
	await experiment.edit(insert(["nodes", "experiment"], { x: 0 }));
	assert.equal((await merge(designer, branch, "update", second.token)).status, 409, "target changed");
	const third = await checked(await merge(designer, branch, "update"));
	assert.equal((await owner.request(path(original, `/people/${designer.username}`), "DELETE")).status, 200);
	assert.equal((await merge(designer, branch, "update", third.token)).status, 404, "source access was revoked");
	await checked(await share(owner, original, designer, "view"), 201);
	assert.deepEqual(await checked(await merge(designer, branch, "update", third.token)), { ok: true });
	assert.deepEqual((await tab(t, designer, branch)).initial.document.nodes, { n: { x: 5, y: 10 }, experiment: { x: 0 } });
	await target.edit(set(["nodes", "n", "x"], 6));
	const later = await checked(await merge(designer, branch, "update"));
	assert.deepEqual(later.conflicts, [], "the changes brought in by the first update are now shared history");
});
