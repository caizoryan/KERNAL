// Document service (seam 2): owns Documents and their Logs.
// Each Document is a folder in `dir` holding document.json (snapshot) and log.jsonl (Log).

import { readFile, writeFile, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { applyTransaction } from "../core/operations.js";

const NAME = /^[a-z0-9][a-z0-9_-]*$/i;

export function createDocumentService({ dir }) {
	const opened = new Map(); // name → promise of { document, log, applying }

	function folder(name) {
		if (!NAME.test(name)) throw new Error(`invalid Document name "${name}"`);
		return join(dir, name);
	}

	// Loads the snapshot, then replays Log entries written after it.
	async function load(name) {
		const snapshot = JSON.parse(await readFile(join(folder(name), "document.json"), "utf8"));
		const log = await readLog(join(folder(name), "log.jsonl"));
		let document = snapshot.document;
		for (const entry of log) if (entry.position > snapshot.logPosition) document = applyTransaction(document, entry);
		return { document, log, applying: Promise.resolve() };
	}

	function open(name) {
		if (!opened.has(name)) {
			const loaded = load(name);
			opened.set(name, loaded);
			loaded.catch(() => opened.delete(name));
		}
		return opened.get(name);
	}

	return {
		open: async (name) => {
			await open(name);
		},

		// Applies run one at a time per Document, in arrival order.
		async apply(name, { id, name: transactionName, author, operations }) {
			const loaded = await open(name);
			const applied = loaded.applying.then(async () => {
				const entry = { position: loaded.log.length + 1, id, name: transactionName, author, operations };
				const document = applyTransaction(loaded.document, entry);
				await appendFile(join(folder(name), "log.jsonl"), JSON.stringify(entry) + "\n");
				loaded.document = document;
				loaded.log.push(entry);
				return entry;
			});
			loaded.applying = applied.catch(() => {});
			return applied;
		},

		read: async (name) => (await open(name)).document,
		log: async (name) => (await open(name)).log,

		async snapshot(name) {
			const { document, log } = await open(name);
			const snapshot = { logPosition: log.length, document };
			await writeFile(join(folder(name), "document.json"), JSON.stringify(snapshot, null, "\t") + "\n");
		},
	};
}

async function readLog(path) {
	try {
		const text = await readFile(path, "utf8");
		return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
	} catch (error) {
		if (error.code === "ENOENT") return [];
		throw error;
	}
}
