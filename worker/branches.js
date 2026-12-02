import { documentStore } from "./document-store.js";
import { newId, label } from "./documents-page.js";
import { accessTo, listShared } from "./sharing.js";
import { redactBranchParent } from "./branch-metadata.js";
import { syncOf } from "./account-sync.js";
import { isCloud } from "./identity.js";
import { validExpectedHeads } from "../room/history-precondition.js";

const document = (env, id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
const unknown = () => new Response("no such Document", { status: 404 });

export async function branchRoutes(request, env, account) {
	const id = new URL(request.url).pathname.match(/^\/api\/documents\/([0-9a-f]{32})\/branches$/)?.[1];
	if (!id) return null;
	const store = documentStore(env);
	if (request.method === "GET") {
		const rows = isCloud(env) ? await store.branchTree(id, account) : await localTree(env, store, id, account);
		const current = rows.find((row) => row.id === id);
		if (!current) return unknown();
		const ids = new Set(rows.map((row) => row.id));
		const branches = rows.map((row) => redactBranchParent(row, ids));
		const heads = branches.find((row) => row.id === id).branchedFrom?.heads;
		const branchPosition = heads ? await document(env, id).branchPosition(heads) : null;
		// Where each direct child Branch left this Document's Log, drawn as forks on the History track.
		const children = branches.filter((row) => row.branchedFrom?.document === id && row.branchedFrom.heads);
		const forks = (await Promise.all(children.map(async ({ id: child, name, branchedFrom }) => ({ id: child, name, position: await document(env, id).branchPosition(branchedFrom.heads) }))))
			.filter(({ position }) => Number.isInteger(position));
		return Response.json({ branches, branchPosition, forks }, { headers: { "cache-control": "no-store" } });
	}
	if (request.method !== "POST") return new Response("method not allowed", { status: 405, headers: { allow: "GET, POST" } });
	if (!account) return new Response("sign in to make a Branch", { status: 401 });
	if (!isCloud(env) && !(await store.owns(id))) await syncOf(env)?.open(id);
	if (!(await accessTo(env, id, account))) return unknown();
	const sent = await request.json().catch(() => null);
	const name = label(sent?.name);
	if (!name) return new Response("a Branch needs a name", { status: 400 });
	const { position } = sent;
	if (position !== undefined && (!Number.isInteger(position) || position < 0)) return new Response("invalid Log position", { status: 400 });
	let expectedHeads;
	try {
		expectedHeads = validExpectedHeads(sent.expectedHeads);
	} catch (error) {
		return new Response(error.message, { status: 400 });
	}
	const clone = await document(env, id).cloneAtPosition(position, expectedHeads);
	if (!clone) return unknown();
	if (clone.error) return new Response(clone.error, { status: 400 });
	if (clone.stale) return new Response(clone.stale, { status: 409 });
	const child = newId();
	const adopted = await document(env, child).fetch(`http://document/adopt?document=${child}`, { method: "POST", body: clone.bytes });
	if (!adopted.ok) return new Response("could not save Branch", { status: 500 });
	await store.create(child, account.id, name, { branchedFrom: { document: id, heads: clone.heads } });
	return Response.json({ id: child }, { status: 201 });
}

// Shared Documents are viewable on the Local server before their copies are pulled.
async function localTree(env, store, id, account) {
	const rows = new Map((await store.list()).map((row) => [row.id, row]));
	for (const row of await listShared(env, account)) rows.set(row.id, row);
	const children = new Map();
	for (const row of rows.values()) {
		const parent = row.branchedFrom?.document;
		if (!parent) continue;
		if (!children.has(parent)) children.set(parent, []);
		children.get(parent).push(row.id);
	}
	const candidates = new Set([id]);
	const connected = [];
	for (const candidate of candidates) {
		const row = rows.get(candidate);
		if (!row) continue;
		const { name, branchedFrom, parentUnavailable } = row;
		connected.push({ id: candidate, name, canEdit: true, ...(branchedFrom && { branchedFrom }), ...(parentUnavailable && { parentUnavailable }) });
		if (branchedFrom) candidates.add(branchedFrom.document);
		for (const child of children.get(candidate) ?? []) candidates.add(child);
	}
	return connected;
}
