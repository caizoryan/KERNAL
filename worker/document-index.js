// The Document index: one Durable Object that knows every Document's label and dates, because the
// Worker cannot list Durable Objects. This is the seam ticket 07 replaces with D1 (a `documents`
// table with an owner): the Worker only calls create, list, has, rename and touch.

import { DurableObject } from "cloudflare:workers";

export class DocumentIndex extends DurableObject {
	#sql = this.ctx.storage.sql;

	constructor(ctx, env) {
		super(ctx, env);
		this.#sql.exec("CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL)");
	}

	create(id, name) {
		const now = new Date().toISOString();
		this.#sql.exec("INSERT INTO documents (id, name, created, updated) VALUES (?, ?, ?, ?)", id, name, now, now);
	}

	list() {
		return this.#sql.exec("SELECT id, name, created, updated FROM documents ORDER BY created, id").toArray();
	}

	has(id) {
		return this.#sql.exec("SELECT 1 FROM documents WHERE id = ?", id).toArray().length > 0;
	}

	// Changes the label only; false when there is no such Document.
	rename(id, name) {
		return this.has(id) && (this.#sql.exec("UPDATE documents SET name = ? WHERE id = ?", name, id), true);
	}

	// Forgets a Document (the Local server dropped its copy).
	remove(id) {
		this.#sql.exec("DELETE FROM documents WHERE id = ?", id);
	}

	// A Document made elsewhere (the cloud) is known here under its id; does nothing if it already is.
	adopt(id, name) {
		if (!this.has(id)) this.create(id, name);
	}

	// The Document changed just now.
	touch(id) {
		this.#sql.exec("UPDATE documents SET updated = ? WHERE id = ?", new Date().toISOString(), id);
	}
}
