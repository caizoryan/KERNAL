// Document service (seam 2): owns Documents and their Logs.
// Each Document is a folder in `dir` holding document.json (snapshot) and log.jsonl (Log).

import { readFile, writeFile, appendFile, mkdir, rename, readdir } from "node:fs/promises";
import { join } from "node:path";
import { applyTransaction } from "../core/operations.js";

const NAME = /^[a-z0-9][a-z0-9_-]*$/i;
const EMPTY = { nodes: {}, edges: {}, variables: {}, functions: {} };

// snapshotInterval: milliseconds between snapshots of open Documents that have changed.
export function createDocumentService({ dir, snapshotInterval = 10_000 }) {
	const opened = new Map(); // name → promise of { document, log, applying, snapshotted }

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
		return { document, log, applying: Promise.resolve(), snapshotted: snapshot.logPosition };
	}

	function open(name) {
		if (!opened.has(name)) {
			const loaded = load(name);
			opened.set(name, loaded);
			loaded.catch(() => opened.delete(name));
		}
		return opened.get(name);
	}

	// Written to a temporary file and renamed, so a crash never leaves a half-written snapshot.
	async function writeSnapshot(name, snapshot) {
		const path = join(folder(name), "document.json");
		await writeFile(path + ".tmp", JSON.stringify(snapshot, null, "\t") + "\n");
		await rename(path + ".tmp", path);
	}

	async function snapshot(name) {
		const loaded = await open(name);
		const logPosition = loaded.log.length;
		await writeSnapshot(name, { logPosition, document: loaded.document });
		loaded.snapshotted = Math.max(loaded.snapshotted, logPosition);
	}

	const timer = setInterval(async () => {
		for (const [name, loading] of opened) {
			const loaded = await loading.catch(() => null);
			if (loaded && loaded.log.length > loaded.snapshotted) await snapshot(name).catch(() => {});
		}
	}, snapshotInterval);
	timer.unref();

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
				const line = JSON.stringify(entry);
				await appendFile(join(folder(name), "log.jsonl"), line + "\n");
				loaded.document = document;
				loaded.log.push(JSON.parse(line)); // exactly what a restart will read back
				return loaded.log.at(-1);
			});
			loaded.applying = applied.catch(() => {});
			return applied;
		},

		read: async (name) => (await open(name)).document,
		log: async (name) => (await open(name)).log,

		snapshot,

		// Names of every Document folder (one holding a snapshot), sorted.
		async list() {
			const entries = await readdir(dir, { withFileTypes: true }).catch((error) => {
				if (error.code === "ENOENT") return [];
				throw error;
			});
			const names = [];
			for (const entry of entries) {
				if (!entry.isDirectory() || !NAME.test(entry.name)) continue;
				const hasSnapshot = await readFile(join(dir, entry.name, "document.json")).then(() => true, () => false);
				if (hasSnapshot) names.push(entry.name);
			}
			return names.sort();
		},

		// Creates an empty Document; fails if one by that name exists.
		async create(name) {
			await mkdir(dir, { recursive: true });
			await mkdir(folder(name)).catch((error) => {
				throw error.code === "EEXIST" ? new Error(`Document "${name}" already exists`) : error;
			});
			await writeSnapshot(name, { logPosition: 0, document: EMPTY });
		},

		close: () => clearInterval(timer),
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
