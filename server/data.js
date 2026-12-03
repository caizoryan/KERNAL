// Shared Document and Library lookups for HTTP and MCP. D1 holds names, ownership and Roles.
import { HttpError } from "./http.js";
import { createVersions } from "./versions.js";

export const documentOf = (env, id) => env.DOCUMENT.get(env.DOCUMENT.idFromName(id));
export const libraryOf = (env, account) => env.LIBRARY.get(env.LIBRARY.idFromName(account.name));
export const heldBy = async (env, id) => (await documentOf(env, id).read()).document.components ?? {};

const stores = new WeakMap();
export function versionsOf(env) {
	if (!stores.has(env.COMPONENT_FILES)) stores.set(env.COMPONENT_FILES, createVersions(env.COMPONENT_FILES));
	return stores.get(env.COMPONENT_FILES);
}

export async function listDocuments(env, account) {
	const { results } = await env.DB.prepare(`select d.id, d.name, d.created, d.updated, d.link, d.branched_from, d.previewed_at as previewedAt,
		coalesce(s.remote_owner, u.username) as owner, coalesce(s.role, case when d.owner = ?1 then 'owner' else r.role end) as role
		from documents d join "user" u on u.id = d.owner
		left join roles r on r.document = d.id and r.account = ?1
		left join sync_documents s on s.document = d.id
		where d.deleted_at is null and (d.owner = ?1 or r.role is not null)
		order by d.created, d.id`).bind(account.id).all();
	return results;
}

export async function createDocument(env, account, name) {
	const label = documentName(name);
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	const heads = await documentOf(env, id).create();
	await env.DB.prepare("insert into documents (id, owner, name, created, updated, heads) values (?, ?, ?, ?, ?, ?)").bind(id, account.id, label, now, now, JSON.stringify(heads)).run();
	return { id, name: label };
}

export function documentName(name) {
	if (typeof name !== "string" || !name.trim() || name.trim().length > 160) throw new HttpError(400, "a Document needs a name of at most 160 characters");
	return name.trim();
}
