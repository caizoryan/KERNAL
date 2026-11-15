// Storage for one Document's room over a Durable Object's SQLite database: the Automerge copy
// (worker/automerge-storage.js) kept as rows, so no stored value nears the 8 MB limit. The base is
// a saved copy cut into parts; every Transaction since adds one row of incremental change; a
// snapshot folds the rows back into the base.

import { createAutomergeStorage } from "./automerge-storage.js";
import { EMPTY_DOCUMENT } from "../room/memory-storage.js";

const PART = 1_000_000; // bytes per base row

export function createDurableStorage(sql, { transactionSync = (run) => run() } = {}) {
	sql.exec("CREATE TABLE IF NOT EXISTS base (part INTEGER PRIMARY KEY, bytes BLOB NOT NULL)");
	sql.exec("CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, bytes BLOB NOT NULL)");

	const rows = (query) => sql.exec(query).toArray().map(({ bytes }) => new Uint8Array(bytes));
	const persistence = {
		async read() {
			const parts = rows("SELECT bytes FROM base ORDER BY part");
			return { base: parts.length ? join(parts) : null, changes: rows("SELECT bytes FROM changes ORDER BY seq") };
		},
		async append(change) {
			sql.exec("INSERT INTO changes (bytes) VALUES (?)", toBuffer(change));
		},
		async replace(base) {
			transactionSync(() => {
				sql.exec("DELETE FROM base");
				sql.exec("DELETE FROM changes");
				for (let part = 0, at = 0; part === 0 || at < base.length; part++, at += PART) {
					sql.exec("INSERT INTO base (part, bytes) VALUES (?, ?)", part, toBuffer(base.subarray(at, at + PART)));
				}
			});
		},
	};

	const storage = createAutomergeStorage(persistence);
	const load = storage.load;
	return {
		...storage,
		// A Document made before the Automerge copy (a plain snapshot and Log) is replayed into one, once.
		async load() {
			await migrateLegacy(sql, storage);
			return load();
		},
		exists: () => hasBase(sql) || hasLegacy(sql),
		// Starts an empty Document; does nothing if there already is one.
		// A Document here holds Component versions (ADR 0018): `components` maps each owner/name it uses to one.
		create: async (document = { ...EMPTY_DOCUMENT, components: {} }) => {
			if (!hasLegacy(sql)) await storage.create(document);
		},
	};
}

const hasBase = (sql) => sql.exec("SELECT 1 FROM base LIMIT 1").toArray().length > 0;
const hasLegacy = (sql) => sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'snapshot'").toArray().length > 0;

async function migrateLegacy(sql, storage) {
	if (hasBase(sql) || !hasLegacy(sql)) return;
	const log = sql.exec("SELECT entry FROM log ORDER BY position").toArray().map(({ entry }) => JSON.parse(entry));
	await storage.create(EMPTY_DOCUMENT);
	for (const entry of log) await storage.appendLog(entry);
	await storage.saveSnapshot();
	sql.exec("DROP TABLE snapshot");
	sql.exec("DROP TABLE log");
}

const toBuffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

function join(parts) {
	const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		joined.set(part, at);
		at += part.length;
	}
	return joined;
}
