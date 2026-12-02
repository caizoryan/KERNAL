// The Document index: one Durable Object that knows every Document's label and dates, because the
// Worker cannot list Durable Objects. This is the seam ticket 07 replaces with D1 (a `documents`
// table with an owner): the Worker only calls create, list, has, rename and touch.

import { DurableObject } from "cloudflare:workers";
import { branchRow, storedBranch } from "./branch-metadata.js";

const ROW = "id, name, created, updated, branched_from";

export class DocumentIndex extends DurableObject {
	#sql = this.ctx.storage.sql;

	constructor(ctx, env) {
		super(ctx, env);
		this.#sql.exec("CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, branched_from TEXT)");
		if (!this.#sql.exec("PRAGMA table_info(documents)").toArray().some(({ name }) => name === "branched_from")) this.#sql.exec("ALTER TABLE documents ADD COLUMN branched_from TEXT");
	}

	create(id, name, branch) {
		const now = new Date().toISOString();
		this.#sql.exec("INSERT INTO documents (id, name, created, updated, branched_from) VALUES (?, ?, ?, ?, ?)", id, name, now, now, storedBranch(branch));
	}

	list() {
		return this.#sql.exec(`SELECT ${ROW} FROM documents ORDER BY created, id`).toArray().map(branchRow);
	}

	get(id) {
		const row = this.#sql.exec(`SELECT ${ROW} FROM documents WHERE id = ?`, id).toArray()[0];
		return row ? branchRow(row) : null;
	}

	visibleIds(ids) {
		return this.#sql.exec("SELECT id FROM documents WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)).toArray().map(({ id }) => id);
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

	// A Document made in the cloud is known here under its id. Refresh its branch metadata on every pull.
	// A row that says nothing about branches leaves the link alone: a Branch never stops being one, and
	// a cloud without Branches (older code) lists every row without it, which would wipe links made here.
	// A parent the cloud hides from this Account doesn't replace one known here either.
	adopt(id, name, branch) {
		if (!this.has(id)) return void this.create(id, name, branch);
		if (!branch?.branchedFrom && !branch?.parentUnavailable) return;
		if (!branch.branchedFrom && this.get(id)?.branchedFrom) return;
		this.#sql.exec("UPDATE documents SET branched_from = ? WHERE id = ?", storedBranch(branch), id);
	}

	// The Document changed just now.
	touch(id) {
		this.#sql.exec("UPDATE documents SET updated = ? WHERE id = ?", new Date().toISOString(), id);
	}
}
