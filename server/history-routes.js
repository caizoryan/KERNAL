// History and Branch actions for the Worker. Viewing both Documents is required to merge a Branch.

import { allows, permission } from "./auth.js";
import { documentName, documentOf, versionsOf } from "./data.js";
import { historyPosition } from "./history.js";
import { HttpError, json } from "./http.js";

const base = "/api/documents/:id";
const parentOf = (row) => row?.branched_from ? JSON.parse(row.branched_from).branchedFrom : null;

async function historical(stub, position) {
	try {
		return await stub.history(position);
	} catch (error) {
		throw new HttpError(400, error.message);
	}
}

export const historyRoutes = [
	{ method: "GET", path: `${base}/history`, policy: "view", async handler({ env, params, url }) {
		const position = historyPosition(url.searchParams.get("position"));
		return Response.json(await historical(documentOf(env, params.id), position));
	} },
	{ method: "POST", path: `${base}/history/bookmark`, policy: "edit", async handler({ request, env, params, account }) {
		const { name, position } = await json(request);
		if (position === undefined) throw new HttpError(400, "choose a Log position");
		const title = documentName(name);
		const stub = documentOf(env, params.id);
		await historical(stub, position);
		return Response.json(await stub.bookmark(title, position, account.id), { status: 201 });
	} },
	{ method: "POST", path: `${base}/history/restore`, policy: "edit", async handler({ request, env, params, account }) {
		const { position, node } = await json(request);
		const stub = documentOf(env, params.id);
		const past = await historical(stub, position);
		if (!past.document) throw new HttpError(400, "choose a Log position");
		if (node === undefined) return Response.json(await stub.restore(position, account.id));
		const old = past.document.nodes[node];
		if (!old) throw new HttpError(404, "the node did not exist at that position");
		const expected = (await stub.heads()).join();
		const { document } = await stub.read();
		const component = document.nodes[node]?.component ?? old.component;
		const version = document.components[component];
		const record = version ? await versionsOf(env).get(version) : null;
		if (!record?.manifest) throw new HttpError(409, "the node's current component version is missing");
		return Response.json(await stub.restore(position, account.id, node, record.manifest, expected));
	} },
	{ method: "GET", path: `${base}/branches`, policy: "view", async handler({ env, account, params }) {
		const { results } = await env.DB.prepare(`with recursive lineage(id) as (
			select ?1
			union
			select json_extract(d.branched_from, '$.branchedFrom.document') from documents d join lineage l on d.id = l.id
			where json_extract(d.branched_from, '$.branchedFrom.document') is not null
		), family(id) as (
			select id from lineage
			union
			select d.id from documents d join family f on json_extract(d.branched_from, '$.branchedFrom.document') = f.id
		)
		select d.id, d.name, d.branched_from from documents d join family f on d.id = f.id
		where d.deleted_at is null order by d.created, d.id`).bind(params.id).all();
		const visible = (await Promise.all(results.map(async (row) => ({ row, role: await permission(env, account, row.id) })))).filter(({ role }) => role);
		const ids = new Set(visible.map(({ row }) => row.id));
		return Response.json({ branches: visible.map(({ row, role }) => {
			const parent = parentOf(row)?.document;
			return { id: row.id, name: row.name, role, ...(parent ? ids.has(parent) ? { parent } : { parentUnavailable: true } : {}) };
		}) });
	} },
	{ method: "POST", path: `${base}/branches`, policy: "signed-view", async handler({ request, env, account, params }) {
		if (account.apiKey) throw new HttpError(403, "an API key cannot create a Branch");
		const { name, position } = await json(request);
		const title = documentName(name);
		const { bytes, heads } = await documentOf(env, params.id).branch(position);
		const id = crypto.randomUUID();
		const now = new Date().toISOString();
		await documentOf(env, id).create(bytes);
		await env.DB.prepare("insert into documents (id, owner, name, created, updated, branched_from) values (?, ?, ?, ?, ?, ?)")
			.bind(id, account.id, title, now, now, JSON.stringify({ branchedFrom: { document: params.id, heads } })).run();
		return Response.json({ id, name: title }, { status: 201 });
	} },
	{ method: "POST", path: `${base}/branches/merge`, policy: "signed-view", async handler({ request, env, account, params }) {
		const { direction, token } = await json(request);
		if (direction !== "merge" && direction !== "update") throw new HttpError(400, "choose merge or update");
		const branch = await env.DB.prepare("select branched_from from documents where id = ? and deleted_at is null").bind(params.id).first();
		const parent = parentOf(branch);
		if (!parent || !await permission(env, account, parent.document)) throw new HttpError(404, "the original Document is unavailable");
		const [target, source] = direction === "merge" ? [parent.document, params.id] : [params.id, parent.document];
		if (!allows(await permission(env, account, target), "edit")) throw new HttpError(403, "the destination Document is view-only for you");
		try {
			return Response.json(await documentOf(env, target).merge(await documentOf(env, source).snapshot(), parent.heads, token));
		} catch (error) {
			throw new HttpError(409, error.message);
		}
	} },
];
