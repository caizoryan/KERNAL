// Which Documents exist and who owns them. The one seam the Worker uses (create, list, owns, has,
// rename, touch), with two implementations:
//   cloud: D1's `documents` table, each row with its Owner (an Account id).
//   local: the DocumentIndex Durable Object (worker/document-index.js): one configured Account owns
//          everything, so owners are neither stored nor checked.

import { access } from "./access.js";
import { branchRow, storedBranch } from "./branch-metadata.js";

const ROW = "id, name, created, updated, branched_from";
const parent = (alias) => `json_extract(${alias}.branched_from, '$.branchedFrom.document')`;
const viewable = (alias) => `${alias}.deleted_at IS NULL AND (
	${alias}.owner = ?1 OR
	EXISTS (SELECT 1 FROM roles WHERE document = ${alias}.id AND account = ?1 AND role IN ('view', 'edit'))
)`;
const accountId = (account) => account?.id ?? null;

export function documentStore(env) {
	return env.MODE === "cloud" ? d1Store(env.DB) : indexStore(env.INDEX.get(env.INDEX.idFromName("documents")));
}

function d1Store(db) {
	const run = (sql, ...values) => db.prepare(sql).bind(...values).run();
	return {
		async create(id, owner, name, branch) {
			const now = new Date().toISOString();
			await run("INSERT INTO documents (id, owner, name, created, updated, branched_from) VALUES (?, ?, ?, ?, ?, ?)", id, owner, name, now, now, storedBranch(branch));
		},
		async list(owner) {
			return (await db.prepare(`SELECT ${ROW} FROM documents WHERE owner = ? AND deleted_at IS NULL ORDER BY created, id`).bind(owner).all()).results.map(branchRow);
		},
		async get(id) {
			const row = await db.prepare(`SELECT ${ROW} FROM documents WHERE id = ? AND deleted_at IS NULL`).bind(id).first();
			return row ? branchRow(row) : null;
		},
		async visibleIds(ids, account) {
			const { results } = await db.prepare(`SELECT d.id FROM documents d WHERE d.id IN (SELECT value FROM json_each(?2)) AND ${viewable("d")}`).bind(accountId(account), JSON.stringify(ids)).all();
			return results.map(({ id }) => id);
		},
		// The requested id can carry link access; derived ids need ownership or a Role.
		// UNION visits each id once and does not traverse inaccessible intermediates.
		async branchTree(id, account) {
			const { results } = await db.prepare(`WITH RECURSIVE tree(id) AS (
				SELECT d.id FROM documents d WHERE d.id = ?2 AND (${viewable("d")} OR
					(?3 AND d.deleted_at IS NULL AND d.link IN ('view', 'edit')))
				UNION
				SELECT d.id FROM tree JOIN documents child ON child.id = tree.id
				JOIN documents d ON d.id = ${parent("child")} WHERE ${viewable("d")}
				UNION
				SELECT d.id FROM tree JOIN documents d ON ${parent("d")} = tree.id WHERE ${viewable("d")}
			)
			SELECT d.id, d.name, d.branched_from, d.owner, d.link, r.role FROM tree
			JOIN documents d ON d.id = tree.id LEFT JOIN roles r ON r.document = d.id AND r.account = ?1 ORDER BY d.created, d.id`
			).bind(accountId(account), id, account?.apiKey ? 0 : 1).all();
			return results.map(({ owner, link, role, ...row }) => ({ ...branchRow(row), canEdit: access({ owner: Boolean(account) && owner === account.id, link: row.id === id ? link : "off", role, signedIn: Boolean(account), apiKey: account?.apiKey }).edit }));
		},
		// Whether `owner` owns the Document (false for one that does not exist).
		async owns(id, owner) {
			return Boolean(await db.prepare("SELECT 1 FROM documents WHERE id = ? AND owner = ? AND deleted_at IS NULL").bind(id, owner).first());
		},
		async rename(id, name) {
			return (await run("UPDATE documents SET name = ? WHERE id = ?", name, id)).meta.changes > 0;
		},
		async touch(id) {
			await run("UPDATE documents SET updated = ? WHERE id = ?", new Date().toISOString(), id);
		},
		// Registers a Document made elsewhere (a Local server's, offline) under the id it already has; false if the id is taken.
		async register(id, owner, name, branch) {
			const now = new Date().toISOString();
			return (await run("INSERT OR IGNORE INTO documents (id, owner, name, created, updated, branched_from) VALUES (?, ?, ?, ?, ?, ?)", id, owner, name, now, now, storedBranch(branch))).meta.changes > 0;
		},
	};
}

function indexStore(index) {
	return {
		create: (id, _owner, name, branch) => index.create(id, name, branch),
		list: () => index.list(),
		get: (id) => index.get(id),
		visibleIds: (ids) => index.visibleIds(ids),
		owns: (id) => index.has(id),
		rename: (id, name) => index.rename(id, name),
		touch: (id) => index.touch(id),
		remove: (id) => index.remove(id),
		adopt: (id, name, branch) => index.adopt(id, name, branch),
	};
}
