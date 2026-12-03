// Document sync policy shared by manual synchronization and the Local room's live link.
import { allows, permission } from "./auth.js";
import { readPinnedVersion } from "./library-sync.js";
import { isVersionId } from "./versions.js";
import { cloudFetch, configured, syncPath } from "./cloud.js";
import { documentOf, versionsOf, documentName } from "./data.js";
import { HttpError } from "./http.js";

const binary = "application/octet-stream";
const maxSnapshot = 48_000_000;
const missing = new Set([403, 404, 410]);
const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const pathId = (id) => {
	if (!validId.test(id)) throw new HttpError(404, "no such Document");
	return id;
};

export const sameHeads = (left, right) => {
	if (left.length !== right.length) return false;
	const sorted = [...right].sort();
	return [...left].sort().every((head, i) => head === sorted[i]);
};

async function readHeads(env, row) {
	if (row.heads !== null) return JSON.parse(row.heads);
	const heads = await documentOf(env, row.id).heads();
	await env.DB.prepare("update documents set heads = ? where id = ? and heads is null").bind(JSON.stringify(heads), row.id).run();
	return heads;
}

const fields = `d.id, d.owner, d.name, d.created, d.updated, d.heads, d.deleted_at, d.branched_from, u.username as ownerName,
	s.role as syncRole, s.remote_owner as remoteOwner, s.heads as syncedHeads`;
const joins = `from documents d join "user" u on u.id = d.owner left join sync_documents s on s.document = d.id`;

export async function localRow(env, id) {
	const row = await env.DB.prepare(`select ${fields} ${joins} where d.id = ?`).bind(id).first();
	return row ? { ...row, heads: await readHeads(env, row) } : null;
}

export async function syncIndex(env, account) {
	const { results } = await env.DB.prepare(`select ${fields}, case when d.owner = ?1 then 'owner' else r.role end as role
		${joins} left join roles r on r.document = d.id and r.account = ?1
		where d.deleted_at is null and (d.owner = ?1 or r.role is not null) order by d.created, d.id`).bind(account.id).all();
	return Promise.all(results.map(async (row) => ({
		id: row.id, name: row.name, owner: row.ownerName, role: row.role, updated: row.updated, created: row.created,
		heads: await readHeads(env, row), branchedFrom: row.branched_from,
	})));
}

export async function noteSync(env, id, remote, heads) {
	await env.DB.prepare(`insert into sync_documents (document, role, remote_owner, heads) values (?, ?, ?, ?)
		on conflict(document) do update set role = excluded.role, remote_owner = excluded.remote_owner, heads = excluded.heads`)
		.bind(id, remote.role, remote.owner, JSON.stringify(heads)).run();
}

export async function noteHeads(env, id, heads) {
	await env.DB.prepare("update sync_documents set heads = ? where document = ?").bind(JSON.stringify(heads), id).run();
}

export async function rememberAccount(env, account) {
	await env.DB.prepare(`insert into sync_account values (1, ?, ?) on conflict(id) do update set remote_id = excluded.remote_id, name = excluded.name`).bind(account.id, account.name).run();
}

async function snapshot(response) {
	if (response instanceof Response && !response.ok) throw new HttpError(response.status, "the cloud refused the Document");
	const size = Number(response.headers.get("content-length"));
	if (size > maxSnapshot) throw new HttpError(413, "the Document is too large to synchronize");
	const reader = response.body?.getReader();
	if (!reader) throw new HttpError(400, "send a Document snapshot");
	const chunks = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.byteLength;
		if (length > maxSnapshot) {
			await reader.cancel();
			throw new HttpError(413, "the Document is too large to synchronize");
		}
		chunks.push(value);
	}
	if (!length) throw new HttpError(400, "send a Document snapshot");
	const bytes = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

async function registerLocal(env, remote, bytes) {
	const doc = documentOf(env, remote.id);
	const heads = await doc.initializeSync(bytes);
	await env.DB.prepare(`insert or ignore into documents (id, owner, name, created, updated, branched_from, heads) values (?, 'local', ?, ?, ?, ?, ?)`)
		.bind(remote.id, remote.name, remote.created, remote.updated, remote.branchedFrom ?? null, JSON.stringify(heads)).run();
	await noteSync(env, remote.id, remote, heads);
	return heads;
}

async function offlineCopy(env, row, bytes) {
	const name = `${row.name.slice(0, 143)} (offline copy)`;
	const id = crypto.randomUUID();
	const time = new Date().toISOString();
	const heads = await documentOf(env, id).initializeSync(bytes);
	await env.DB.prepare("insert into documents (id, owner, name, created, updated, heads) values (?, 'local', ?, ?, ?, ?)").bind(id, name, time, time, JSON.stringify(heads)).run();
	return { id, name, original: row.id };
}

export async function recoverRefusal(env, row, remote, localDoc) {
	const bytes = remote && await snapshot(await cloudFetch(env, syncPath(row.id)));
	const agreed = row.syncedHeads ? JSON.parse(row.syncedHeads) : null;
	const result = await localDoc.recoverSync(bytes, agreed, row);
	await (remote
		? noteSync(env, row.id, remote, result.heads)
		: env.DB.prepare("update documents set deleted_at = ? where id = ? and deleted_at is null").bind(new Date().toISOString(), row.id).run());
	return result.fork;
}

export async function copyDivergence(env, row, bytes) {
	return offlineCopy(env, row, bytes);
}

async function updateMetadata(env, remote) {
	await env.DB.prepare(`update documents set name = ?, updated = ?, branched_from = ?, deleted_at = null where id = ?`)
		.bind(remote.name, remote.updated, remote.branchedFrom ?? null, remote.id).run();
}

async function syncComponentVersions(env, id) {
	for (const version of await documentOf(env, id).versionIds()) await readPinnedVersion(env, id, version);
}

export async function syncOne(env, local, remote, { openShared = false, deferred = false } = {}) {
	const id = (remote ?? local).id;
	const doc = documentOf(env, id);
	if (!local) {
		if (!openShared && remote.role !== "owner") return {};
		const bytes = await snapshot(await cloudFetch(env, syncPath(id)));
		await registerLocal(env, remote, bytes);
		await syncComponentVersions(env, id);
		return { pulled: 1 };
	}
	if (local.deleted_at && !remote) return {};
	if (!remote && local.syncRole) {
		const fork = await recoverRefusal(env, local, null, doc);
		return { fork };
	}
	if (remote) {
		await updateMetadata(env, remote);
		if (sameHeads(local.heads, remote.heads)) {
			await noteSync(env, id, remote, remote.heads);
			return {};
		}
		if (remote.role === "view") {
			const fork = await recoverRefusal(env, local, remote, doc);
			await syncComponentVersions(env, id);
			return { pulled: 1, fork };
		}
		if (deferred) {
			await noteSync(env, id, remote, local.syncedHeads ? JSON.parse(local.syncedHeads) : remote.heads);
			return {};
		}
	}
	try {
		const result = await doc.syncOnce({ remote, name: local.name, branchedFrom: local.branched_from });
		await noteSync(env, id, remote ?? { role: "owner", owner: local.ownerName }, result.remoteHeads);
		if (result.pulled) await syncComponentVersions(env, id);
		return { synced: 1, pulled: result.pulled ? 1 : 0 };
	} catch (error) {
		const latest = await cloudDocument(env, id);
		if (local.syncRole && (!latest || latest.role === "view")) {
			const fork = await recoverRefusal(env, local, latest, doc);
			return { pulled: latest ? 1 : 0, fork };
		}
		throw error;
	}
}

export async function exchangeSnapshot(env, id, bytes, name, branchedFrom) {
	const path = new URL(syncPath(id), "https://placeholder.invalid");
	path.searchParams.set("name", name);
	if (branchedFrom) path.searchParams.set("branchedFrom", branchedFrom);
	const response = await cloudFetch(env, path.pathname + path.search, { method: "POST", headers: { "content-type": binary }, body: bytes });
	return snapshot(response);
}

export async function cloudDocument(env, id) {
	const response = await cloudFetch(env, `${syncPath(id)}/metadata`, { signal: AbortSignal.timeout(3000) });
	if (missing.has(response.status)) return null;
	if (!response.ok) throw new HttpError(response.status, "could not read the cloud Document");
	return response.json();
}

export async function openLocalDocument(env, id) {
	if (!configured(env) || !validId.test(id)) return;
	const local = await localRow(env, id);
	const remote = await cloudDocument(env, id);
	if (local || remote) return syncOne(env, local, remote, { openShared: true, deferred: true });
}

function requireSyncKey(env, account) {
	if (env.MODE !== "cloud") throw new HttpError(404, "no cloud sync endpoint here");
	if (!account.apiKey) throw new HttpError(403, "use an API key to sync");
}

function branchMetadata(raw, id) {
	if (raw === null) return null;
	try {
		const { branchedFrom } = JSON.parse(raw);
		const { document, heads } = branchedFrom;
		if (document !== id && validId.test(document) && Array.isArray(heads) && heads.length > 0 && heads.every(isVersionId)) return JSON.stringify({ branchedFrom: { document, heads } });
	} catch {}
	throw new HttpError(400, "invalid branch metadata");
}

const wire = (bytes) => new Response(bytes, { headers: { "content-type": binary, "cache-control": "no-store" } });

export const syncDocumentRoutes = [
	{ method: "GET", path: "/api/sync/metadata", policy: "account", async handler({ env, account }) {
		requireSyncKey(env, account);
		const { results: trust } = await env.DB.prepare("select trusted, created from trust where account = ?").bind(account.id).all();
		return Response.json({ account: { id: account.id, name: account.name }, documents: await syncIndex(env, account), trust });
	} },
	{ method: "GET", path: "/api/sync/documents/:id/metadata", policy: "account", async handler({ env, account, params }) {
		requireSyncKey(env, account);
		const row = await localRow(env, pathId(params.id));
		if (!row || row.deleted_at) throw new HttpError(404, "no such Document");
		const role = row.owner === account.id ? "owner" : await permission(env, account, row.id);
		if (!role) throw new HttpError(404, "no such Document");
		return Response.json({ id: row.id, name: row.name, owner: row.ownerName, role, created: row.created, updated: row.updated, heads: row.heads, branchedFrom: row.branched_from });
	} },
	{ method: "GET", path: "/api/sync/documents/:id", policy: "signed-view", async handler({ env, account, params }) {
		requireSyncKey(env, account);
		return wire(await documentOf(env, pathId(params.id)).snapshot());
	} },
	{ method: "GET", path: "/api/sync/documents/:id/versions/:version", policy: "signed-view", async handler({ env, account, params }) {
		requireSyncKey(env, account);
		const id = pathId(params.id);
		if (!isVersionId(params.version) || !(await documentOf(env, id).versionIds()).includes(params.version)) throw new HttpError(404, "the Document does not hold this version");
		const record = await versionsOf(env).get(params.version);
		if (!record) throw new HttpError(404, "no such component version");
		return Response.json(record);
	} },
	{ method: "POST", path: "/api/sync/documents/:id", policy: "account", contentType: binary, async handler({ env, account, params, request, url }) {
		requireSyncKey(env, account);
		const id = pathId(params.id);
		const row = await env.DB.prepare("select owner, deleted_at from documents where id = ?").bind(id).first();
		const role = row && await permission(env, account, id);
		if (row && (row.deleted_at || !allows(role, "edit"))) throw new HttpError(role ? 403 : 404, "no such Document with edit");
		const draft = await snapshot(request);
		const doc = documentOf(env, id);
		if (row) return wire(await doc.mergeSync(draft, account.id));
		const name = documentName(url.searchParams.get("name"));
		const heads = await doc.initializeSync(draft);
		const now = new Date().toISOString();
		const branchedFrom = branchMetadata(url.searchParams.get("branchedFrom"), id);
		await env.DB.prepare("insert or ignore into documents (id, name, owner, created, updated, heads, branched_from) values (?, ?, ?, ?, ?, ?, ?)")
			.bind(id, name, account.id, now, now, JSON.stringify(heads), branchedFrom).run();
		if (!allows(await permission(env, account, id), "edit")) throw new HttpError(403, "no such Document with edit");
		return wire(await doc.snapshot());
	} },
	{ method: "GET", path: "/sync/:id", policy: "signed-view", handler({ env, account, params, request, role }) {
		requireSyncKey(env, account);
		if (request.headers.get("upgrade") !== "websocket") throw new HttpError(426, "expected a WebSocket upgrade");
		const headers = new Headers();
		headers.set("upgrade", "websocket");
		headers.set("x-peer", JSON.stringify({ account: account.id, canEdit: allows(role, "edit") }));
		return documentOf(env, pathId(params.id)).fetch(new Request(request, { headers }));
	} },
];

export async function syncDocuments(env, index) {
	const { results: rows } = await env.DB.prepare(`select ${fields} ${joins} where d.owner = 'local'`).all();
	const local = new Map(rows.map((row) => [row.id, row]));
	const remote = new Map(index.map((row) => [row.id, row]));
	const totals = { synced: 0, pulled: 0, forks: [], errors: [] };
	for (const id of new Set([...remote.keys(), ...local.keys()])) {
		const ours = local.get(id);
		const theirs = remote.get(id);
		if (ours && ours.deleted_at && !theirs) continue;
		try {
			if (ours) ours.heads = await readHeads(env, ours);
			const result = await syncOne(env, ours, theirs);
			totals.synced += result.synced ?? 0;
			totals.pulled += result.pulled ?? 0;
			if (result.fork) totals.forks.push(result.fork);
		} catch (error) {
			totals.errors.push({ document: id, message: error.message });
		}
	}
	return totals;
}
