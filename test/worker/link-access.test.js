// Link access in the Worker, whole (harness as sharing.test.js): only the Owner sets it; signed-out visitors
// open view and edit links and see the Document but cannot edit; a signed-in visitor to an edit link edits
// without being added to the people list; turning it off or lowering it closes or restricts link visitors
// already connected. (An API key getting nothing by a link is Access's table, test/access.test.js.)

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTestHarness } from "wrangler";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const cloud = createTestHarness({
	workers: [{ configPath: "./wrangler.jsonc", vars: { MODE: "cloud", DEV_EMAIL: "1" }, secrets: { BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234" } }],
});
let url;

before(async () => {
	url = (await cloud.listen()).url;
	const { DB } = await cloud.getWorker().getEnv();
	for (const file of readdirSync("migrations").sort()) {
		const statements = readFileSync(`migrations/${file}`, "utf8").split(/;\s*\n/).map((statement) => statement.trim()).filter(Boolean);
		for (const statement of statements) await DB.prepare(statement).run();
	}
});
after(async () => {
	await cloud.close();
});

const at = (path) => new URL(path, url);
const json = (body) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// A person with a browser: the cookies they hold.
function person() {
	const cookies = new Map();
	const remember = (response) => {
		for (const line of response.headers.getSetCookie?.() ?? []) {
			const [pair] = line.split(";");
			const split = pair.indexOf("=");
			cookies.set(pair.slice(0, split), pair.slice(split + 1));
		}
		return response;
	};
	const cookie = () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
	const self = {
		cookie,
		fetch: async (path, init = {}) => remember(await fetch(at(path), { redirect: "manual", ...init, headers: { origin: url.origin, ...(cookies.size && { cookie: cookie() }), ...init.headers } })),
		async join(email, username) {
			const asked = await self.fetch("/api/auth/sign-in/magic-link", { method: "POST", ...json({ email, callbackURL: "/" }) });
			assert.equal(asked.status, 200);
			const { url: link } = await (await fetch(at(`/api/dev/last-link?email=${encodeURIComponent(email)}`))).json();
			await self.fetch(new URL(link).pathname + new URL(link).search);
			const chosen = await self.fetch("/api/account/username", { method: "POST", ...json({ username }) });
			assert.equal(chosen.status, 200, await chosen.text());
			return self;
		},
		json: async (path, init) => (await self.fetch(path, init)).json(),
		create: async (name) => (await self.json("/api/documents", { method: "POST", ...json({ name }) })).id,
		details: () => self.json("/api/documents/details"),
	};
	return self;
}

// A Viewer's websocket for a person: every message it receives, kept in order.
async function open(who, id, viewer = "tab-1") {
	const socket = new WebSocket(at(`/ws?document=${id}`).href.replace("http", "ws"), { headers: { cookie: who.cookie(), origin: url.origin } });
	const messages = [];
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(data)));
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve);
		socket.addEventListener("error", () => reject(new Error("websocket refused")));
	});
	socket.send(JSON.stringify({ type: "subscribe", document: id, viewer }));
	return { socket, messages, send: (message) => socket.send(JSON.stringify(message)) };
}
async function until(find, what) {
	for (let tries = 0; tries < 100; tries++) {
		const found = find();
		if (found) return found;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`timed out waiting for ${what}`);
}

const ADD = (who, role) => ({ method: "POST", ...json({ who, role }) });
const txn = (id, name = "n") => ({ type: "transaction", transaction: { id, name: "add", author: "x", operations: [{ type: "insert", path: ["nodes", name], value: { kind: "text" } }] } });
const people = (who, id) => who.json(`/api/documents/${id}/people`);
const closed = (tab) => until(() => tab.socket.readyState === WebSocket.CLOSED, "the connection to close");
const ready = (tab) => until(() => tab.messages.find((message) => message.type === "document"), "the Document");
const count = (tab, type) => tab.messages.filter((message) => message.type === type).length;

async function trio(tag) {
	const owner = await person().join(`${tag}-o@example.com`, `${tag}-owner`);
	const other = await person().join(`${tag}-p@example.com`, `${tag}-pal`);
	const third = await person().join(`${tag}-t@example.com`, `${tag}-third`);
	return { owner, other, third, id: await owner.create(`${tag} Document`) };
}
const LINK = (link) => ({ method: "PUT", ...json({ link }) });
const stranger = () => person(); // no sign-in: no cookies
const closedBy = (tab) => closed(tab).then(() => tab.socket);

test("only the Owner changes link access, and it starts off", async () => {
	const { owner, other, id } = await trio("la");
	assert.equal((await people(owner, id)).link, "off");
	assert.equal((await other.fetch(`/api/documents/${id}/link`, LINK("view"))).status, 404, "a stranger cannot even see the Document");
	await owner.fetch(`/api/documents/${id}/people`, ADD("la-pal", "edit"));
	assert.equal((await other.fetch(`/api/documents/${id}/link`, LINK("view"))).status, 403, "edit is not the Owner");
	assert.equal((await stranger().fetch(`/api/documents/${id}/link`, LINK("view"))).status, 401);
	assert.equal((await owner.fetch(`/api/documents/${id}/link`, LINK("anyone"))).status, 400);
	assert.equal((await owner.fetch(`/api/documents/${id}/link`, LINK("view"))).status, 200);
	assert.equal((await people(owner, id)).link, "view");
});

test("signed out, a view link opens the Board and the Document but takes no edits; with link off it asks to sign in", async () => {
	const { owner, id } = await trio("lb");
	const visitor = stranger();
	const off = await visitor.fetch(`/d/${id}`);
	assert.equal(off.status, 302);
	assert.match(off.headers.get("location"), /\/sign-in\?next=/);
	await assert.rejects(open(visitor, id), /refused/);

	await owner.fetch(`/api/documents/${id}/link`, LINK("view"));
	assert.equal((await visitor.fetch(`/d/${id}`)).status, 200);
	assert.deepEqual(await visitor.json(`/api/documents/${id}/access`), { link: "view", role: null, canEdit: false, signedIn: false });
	const tab = await open(visitor, id);
	await ready(tab);
	tab.send(txn("x1"));
	assert.equal((await until(() => tab.messages.find((message) => message.type === "rejected"), "a refusal")).id, "x1");
	assert.equal((await visitor.fetch(`/api/documents/${id}/people`)).status, 401, "nothing else opens");
	assert.equal((await visitor.fetch(`/api/documents/${id}/reload-components`, { method: "POST" })).status, 401);
});

test("a view-only visitor can read history without moving another tab off the live Document", async () => {
	const { owner, id } = await trio("hist");
	await owner.fetch(`/api/documents/${id}/link`, LINK("view"));
	const editor = await open(owner, id, "editor");
	const visitor = await open(stranger(), id, "visitor");
	const initial = await ready(visitor);
	await ready(editor);
	editor.send(txn("added"));
	await until(() => count(visitor, "transaction"), "the live edit");
	visitor.send({ type: "history", position: initial.position, id: "past" });
	const past = await until(() => visitor.messages.find((m) => m.id === "past"), "the past Document");
	const { heads, ...shown } = past;
	assert.deepEqual(shown, { type: "history", id: "past", position: initial.position, document: initial.document });
	assert.ok(Array.isArray(heads) && heads.length > 0, "the heads that position names");
	visitor.send({ type: "history", position: initial.position + 2, id: "invalid" });
	assert.equal((await until(() => visitor.messages.find((m) => m.id === "invalid"), "out of range")).type, "rejected");
	assert.equal(count(editor, "history"), 0);
});

test("signed out, an edit link shows the Document and says to sign in to edit", async () => {
	const { owner, id } = await trio("lc");
	await owner.fetch(`/api/documents/${id}/link`, LINK("edit"));
	const visitor = stranger();
	assert.deepEqual(await visitor.json(`/api/documents/${id}/access`), { link: "edit", role: null, canEdit: false, signedIn: false });
	const tab = await open(visitor, id);
	await ready(tab);
	tab.send(txn("x1"));
	await until(() => tab.messages.find((message) => message.type === "rejected"), "a refusal");
	assert.equal(count(tab, "transaction"), 0);
});

test("signed in, an edit link lets someone edit without joining the people list; a view link does not", async () => {
	const { owner, other, id } = await trio("ld");
	await owner.fetch(`/api/documents/${id}/link`, LINK("view"));
	const viewing = await open(other, id, "tab-v");
	await ready(viewing);
	viewing.send(txn("v1"));
	await until(() => viewing.messages.find((message) => message.type === "rejected"), "a refusal");

	await owner.fetch(`/api/documents/${id}/link`, LINK("edit"));
	assert.deepEqual(await other.json(`/api/documents/${id}/access`), { link: "edit", role: null, canEdit: true, signedIn: true });
	const tab = await open(other, id, "tab-e");
	await ready(tab);
	tab.send(txn("e1"));
	await until(() => count(tab, "transaction") === 1, "the edit");
	assert.equal(count(tab, "rejected"), 0);
	assert.deepEqual((await people(owner, id)).people, [], "not added to the people list");
	assert.deepEqual(await other.json("/api/documents/shared"), [], "nor listed as shared with them");
	assert.equal((await other.fetch(`/api/documents/${id}/people`, ADD("ld-owner", "view"))).status, 403, "and cannot add people");
	assert.equal((await other.fetch(`/api/documents/${id}/people`)).status, 403);
	assert.equal((await other.fetch(`/api/documents/${id}`, { method: "PATCH", ...json({ name: "mine" }) })).status, 403);
});

test("lowering link access stops link editors' edits at once; turning it off closes link visitors, signed out or in", async () => {
	const { owner, other, third, id } = await trio("le");
	await owner.fetch(`/api/documents/${id}/people`, ADD("le-third", "view"));
	await owner.fetch(`/api/documents/${id}/link`, LINK("edit"));
	const editor = await open(other, id, "tab-1");
	const guest = await open(stranger(), id, "tab-2");
	const roled = await open(third, id, "tab-3"); // has a view Role: link edit lifts them, link off returns them to view
	for (const tab of [editor, guest, roled]) await ready(tab);
	roled.send(txn("r1"));
	await until(() => count(roled, "transaction") === 1, "the edit by link");

	await owner.fetch(`/api/documents/${id}/link`, LINK("view"));
	await new Promise((resolve) => setTimeout(resolve, 200));
	editor.send(txn("e2"));
	await until(() => editor.messages.find((message) => message.type === "rejected"), "the edit refused after lowering");
	roled.send(txn("r2"));
	await until(() => roled.messages.find((message) => message.type === "rejected"), "the Role-holder back to view");

	await owner.fetch(`/api/documents/${id}/link`, LINK("off"));
	await Promise.all([closed(editor), closed(guest)]);
	assert.equal(roled.socket.readyState, WebSocket.OPEN, "a Role keeps its own access");
	assert.equal((await other.fetch(`/d/${id}`)).status, 404);
	await assert.rejects(open(stranger(), id), /refused/);

	// a Role holder who also had edit through the link keeps edit from the Role alone
	await owner.fetch(`/api/documents/${id}/people/le-third`, { method: "PATCH", ...json({ role: "edit" }) });
	await owner.fetch(`/api/documents/${id}/link`, LINK("edit"));
	await owner.fetch(`/api/documents/${id}/link`, LINK("off"));
	roled.send(txn("r3", "m3"));
	await until(() => count(roled, "transaction") === 2, "edit by Role after the link went off");
});

test("a real API key never reaches a Document through a link: not over MCP, the access summary, or the websocket", async () => {
	const { owner, other, third, id } = await trio("lf");
	await owner.fetch(`/api/documents/${id}/link`, LINK("edit"));
	await owner.fetch(`/api/documents/${id}/people`, ADD("lf-third", "view"));
	const keyFor = async (who) => (await (await who.fetch("/api/keys", { method: "POST", ...json({ name: "agent" }) })).json()).key;
	const agent = async (key) => {
		const client = new Client({ name: "test-agent", version: "0" });
		await client.connect(new StreamableHTTPClientTransport(at("/mcp"), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
		return (name, args) => client.callTool({ name, arguments: { document: id, ...args } });
	};
	const bearer = (key, init = {}) => ({ ...init, headers: { authorization: `Bearer ${key}`, ...init.headers } });

	// The Account behind the key reaches the Document by the link in a browser, but its key does not.
	const otherKey = await keyFor(other);
	assert.equal((await other.fetch(`/api/documents/${id}/access`)).status, 200, "the person still opens it through the link");
	const viaLink = await agent(otherKey);
	const read = await viaLink("get_document");
	assert.equal(read.isError, true);
	assert.match(read.content[0].text, /no such Document/);
	const write = await viaLink("apply_transaction", { transaction: { name: "x", operations: [] } });
	assert.equal(write.isError, true, "no editing through an edit link either");
	assert.equal((await fetch(at(`/api/documents/${id}/access`), bearer(otherKey))).status, 404);
	await assert.rejects(
		new Promise((resolve, reject) => {
			const socket = new WebSocket(at(`/ws?document=${id}`).href.replace("http", "ws"), { headers: { authorization: `Bearer ${otherKey}`, origin: url.origin } });
			socket.addEventListener("open", () => resolve(socket.close()));
			socket.addEventListener("error", () => reject(new Error("websocket refused")));
		}),
		/refused/,
	);

	// A key whose Account has a Role (view) reads, but the edit link gives it no edit.
	const roleKey = await keyFor(third);
	const withRole = await agent(roleKey);
	assert.equal((await withRole("get_document")).isError ?? false, false, "an Account with a Role reads with its key");
	assert.equal((await withRole("apply_transaction", { transaction: { name: "x", operations: [] } })).isError, true, "view Role stays view despite the edit link");
	const summary = await (await fetch(at(`/api/documents/${id}/access`), bearer(roleKey))).json();
	assert.equal(summary.link, "off", "the link is invisible to a key");
	assert.equal((await (await agent(await keyFor(owner)))("get_document")).isError ?? false, false);
});

test("a view-only Viewer's cursor is relayed to the others, named by its Account, and a signed-out visitor's as no one", async () => {
	const { owner, other, id } = await trio("cu");
	await owner.fetch(`/api/documents/${id}/people`, ADD("cu-pal", "view"));
	await owner.fetch(`/api/documents/${id}/link`, LINK("view"));
	const watcher = await open(owner, id, "tab-w");
	const viewer = await open(other, id, "tab-v");
	const visitor = await open(stranger(), id, "tab-g");
	await ready(watcher);
	await ready(viewer);
	await ready(visitor);
	const cursors = (tab) => tab.messages.filter((message) => message.type === "cursor");

	viewer.send({ type: "cursor", at: { x: 12, y: -7 } });
	await until(() => cursors(watcher).length === 1, "the view-only cursor");
	assert.deepEqual(cursors(watcher)[0], { type: "cursor", viewer: "tab-v", username: "cu-pal", at: { x: 12, y: -7 } });
	assert.equal(count(viewer, "rejected"), 0, "a cursor is not refused to a view-only Viewer");
	assert.equal(cursors(viewer).length, 0, "and does not come back to its sender");

	visitor.send({ type: "cursor", at: { x: 1, y: 2 } });
	await until(() => cursors(watcher).length === 2, "the visitor's cursor");
	assert.deepEqual(cursors(watcher)[1], { type: "cursor", viewer: "tab-g", username: null, at: { x: 1, y: 2 } });
	assert.equal(count(visitor, "rejected"), 0);
	for (const tab of [watcher, viewer, visitor]) tab.socket.close();
});

test("a link to one Document reveals no other link-only Document through the branch picker or merge/update", async () => {
	const { owner, other: visitor, id: a } = await trio("branchlink");
	const branch = async (from, name) => {
		const made = await owner.fetch(`/api/documents/${from}/branches`, { method: "POST", ...json({ name }) });
		assert.equal(made.status, 201, await made.clone().text());
		return (await made.json()).id;
	};
	const b = await branch(a, "B"); // link stays off
	const c = await branch(a, "C");
	const d = await branch(b, "D");
	for (const id of [a, c, d]) assert.equal((await owner.fetch(`/api/documents/${id}/link`, LINK("edit"))).status, 200);
	const all = [a, b, c, d];
	const tree = async (who, id) => {
		const response = await who.fetch(`/api/documents/${id}/branches`);
		return { status: response.status, text: await response.text() };
	};

	// The Owner sees the whole tree from any Branch.
	const whole = JSON.parse((await tree(owner, c)).text);
	assert.deepEqual(whole.branches.map((row) => row.id).sort(), [...all].sort());

	for (const who of [visitor, stranger()]) {
		for (const id of [a, c, d]) {
			const { status, text } = await tree(who, id);
			assert.equal(status, 200, text);
			const { branches, branchPosition, forks } = JSON.parse(text);
			assert.deepEqual(branches.map((row) => row.id), [id], `only ${id} through its own link`);
			assert.deepEqual(forks, []);
			assert.equal(branchPosition, null);
			if (id !== a) assert.deepEqual([branches[0].parentUnavailable, branches[0].branchedFrom], [true, undefined]);
			for (const hidden of all.filter((other) => other !== id)) assert.ok(!text.includes(hidden), `${hidden} leaked through ${id}'s picker`);
		}
		assert.equal((await tree(who, b)).status, 404, "a Branch with its link off");
	}

	// Merge and Update never reach the other side through a link, whichever side has one.
	for (const id of [b, c, d]) {
		for (const direction of ["merge", "update"]) {
			const response = await visitor.fetch(`/api/documents/${id}/merge-history`, { method: "POST", ...json({ direction }) });
			const text = await response.text();
			assert.equal(response.status, 404, `${direction} from ${id}: ${text}`);
			for (const hidden of all.filter((other) => other !== id)) assert.ok(!text.includes(hidden));
		}
	}
});
