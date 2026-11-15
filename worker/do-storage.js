// Storage for one Document's room over a Durable Object's SQLite database (see room/memory-storage.js
// for the contract). The snapshot is one row; the Log is one row per entry, keyed by position.

import { EMPTY_DOCUMENT } from "../room/memory-storage.js";

export function createDurableStorage(sql) {
	sql.exec("CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL)");
	sql.exec("CREATE TABLE IF NOT EXISTS log (position INTEGER PRIMARY KEY, entry TEXT NOT NULL)");
	const storage = {
		exists: () => sql.exec("SELECT 1 FROM snapshot").toArray().length > 0,
		async load() {
			const [row] = sql.exec("SELECT body FROM snapshot WHERE id = 1").toArray();
			if (!row) throw new Error("no Document");
			const log = sql.exec("SELECT entry FROM log ORDER BY position").toArray().map(({ entry }) => JSON.parse(entry));
			return { snapshot: JSON.parse(row.body), log };
		},
		async appendLog(entry) {
			sql.exec("INSERT INTO log (position, entry) VALUES (?, ?)", entry.position, JSON.stringify(entry));
		},
		async saveSnapshot(snapshot) {
			sql.exec("INSERT OR REPLACE INTO snapshot (id, body) VALUES (1, ?)", JSON.stringify(snapshot));
		},
	};
	// Starts an empty Document; does nothing if there already is one.
	storage.create = () => {
		if (!storage.exists()) sql.exec("INSERT INTO snapshot (id, body) VALUES (1, ?)", JSON.stringify({ logPosition: 0, document: EMPTY_DOCUMENT }));
	};
	return storage;
}
