// Which Documents exist and who owns them. The one seam the Worker uses (create, list, owns, has,
// rename, touch), with two implementations:
//   cloud: D1's `documents` table, each row with its Owner (an Account id).
//   local: the DocumentIndex Durable Object (worker/document-index.js): one configured Account owns
//          everything, so owners are neither stored nor checked.

const ROW = "id, name, created, updated";

export function documentStore(env) {
	return env.MODE === "cloud" ? d1Store(env.DB) : indexStore(env.INDEX.get(env.INDEX.idFromName("documents")));
}

function d1Store(db) {
	const run = (sql, ...values) => db.prepare(sql).bind(...values).run();
	return {
		async create(id, owner, name) {
			const now = new Date().toISOString();
			await run("INSERT INTO documents (id, owner, name, created, updated) VALUES (?, ?, ?, ?, ?)", id, owner, name, now, now);
		},
		async list(owner) {
			return (await db.prepare(`SELECT ${ROW} FROM documents WHERE owner = ? AND deleted_at IS NULL ORDER BY created, id`).bind(owner).all()).results;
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
		async register(id, owner, name) {
			const now = new Date().toISOString();
			return (await run("INSERT OR IGNORE INTO documents (id, owner, name, created, updated) VALUES (?, ?, ?, ?, ?)", id, owner, name, now, now)).meta.changes > 0;
		},
	};
}

function indexStore(index) {
	return {
		create: (id, _owner, name) => index.create(id, name),
		list: () => index.list(),
		owns: (id) => index.has(id),
		rename: (id, name) => index.rename(id, name),
		touch: (id) => index.touch(id),
		remove: (id) => index.remove(id),
		adopt: (id, name) => index.adopt(id, name),
	};
}
