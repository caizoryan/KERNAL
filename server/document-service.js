// Document service (seam 2): owns Documents and their Logs.
// Each Document is a folder in `dir` holding document.json (snapshot) and log.jsonl (Log).

import { readFile, writeFile, appendFile, mkdir, rename, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { applyTransaction, applyWithInverse } from "../core/operations.js";

const NAME = /^[a-z0-9][a-z0-9_-]*$/i;
const EMPTY = { nodes: {}, edges: {}, variables: {}, functions: {} };

// snapshotInterval: milliseconds between snapshots of open Documents that have changed.
export function createDocumentService({ dir, snapshotInterval = 10_000 }) {
	const opened = new Map(); // name → promise of { document, log, undo, redo, applying, snapshotted }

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
		const loaded = { document, log, undo: [], redo: [], applying: Promise.resolve(), snapshotted: snapshot.logPosition };
		for (const entry of log) track(loaded, entry);
		return loaded;
	}

	// Transactions commit one at a time per Document, in arrival order. `describe` runs at the
	// transaction's turn and returns { id?, name, author, operations, undoes?, redoes? }.
	async function commit(name, describe) {
		const loaded = await open(name);
		const committed = loaded.applying.then(async () => {
			const transaction = describe(loaded);
			const { document, inverse } = applyWithInverse(loaded.document, transaction.operations);
			const entry = { position: loaded.log.length + 1, ...transaction, inverse };
			const line = JSON.stringify(entry);
			await appendFile(join(folder(name), "log.jsonl"), line + "\n");
			loaded.document = document;
			loaded.log.push(JSON.parse(line)); // exactly what a restart will read back
			track(loaded, loaded.log.at(-1));
			return loaded.log.at(-1);
		});
		loaded.applying = committed.catch(() => {});
		return committed;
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

		// `rename` ({ from, to }) marks a node rename, so viewers' View state can follow it.
		apply: (name, { id, name: transactionName, author, operations, rename }) =>
			commit(name, () => ({ id, name: transactionName, author, operations, ...(rename && { rename }) })),

		// Appends the inverse of the latest not-yet-undone transaction.
		undo: (name, author) =>
			commit(name, ({ undo }) => {
				const target = undo.at(-1);
				if (!target) throw new Error("nothing to undo");
				return { name: `undo ${original(target.name)}`, author, operations: target.inverse, undoes: target.position, ...reversedRename(target) };
			}),

		// Re-applies the latest undone transaction (by inverting its undo).
		redo: (name, author) =>
			commit(name, ({ redo }) => {
				const target = redo.at(-1);
				if (!target) throw new Error("nothing to redo");
				return { name: `redo ${original(target.name)}`, author, operations: target.inverse, redoes: target.position, ...reversedRename(target) };
			}),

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

		// When a Document was created (its folder) and last changed (its Log or snapshot), as ISO dates.
		// Taken from the files, so they cover changes made before the server started.
		async dates(name) {
			const times = await Promise.all(["log.jsonl", "document.json"].map((file) => stat(join(folder(name), file)).then((s) => s.mtimeMs, () => 0)));
			const { birthtimeMs, ctimeMs } = await stat(folder(name));
			const created = birthtimeMs || ctimeMs;
			return { created: new Date(created).toISOString(), updated: new Date(Math.max(created, ...times)).toISOString() };
		},

		// Creates an empty Document; fails if one by that name exists.
		async create(name) {
			await mkdir(dir, { recursive: true });
			await mkdir(folder(name)).catch((error) => {
				throw error.code === "EEXIST" ? new Error(`Document "${name}" already exists`) : error;
			});
			await writeSnapshot(name, { logPosition: 0, document: EMPTY });
		},

		// A Document's preview image: a PNG of a viewer's screen, shown on the Documents page. Not part
		// of the Document or its Log; saving one replaces the last.
		async savePreview(name, png) {
			if (!(await readFile(join(folder(name), "document.json")).then(() => true, () => false))) throw new Error(`no Document "${name}"`);
			if (!png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error("a preview must be a PNG");
			await writeFile(join(folder(name), "preview.png.tmp"), png);
			await rename(join(folder(name), "preview.png.tmp"), join(folder(name), "preview.png"));
		},
		// The preview's bytes, or null when the Document has none.
		readPreview: (name) => readFile(join(folder(name), "preview.png")).catch(() => null),

		close: () => clearInterval(timer),
	};
}

// Undo and redo order, derived from the Log alone so it survives restarts. `undo` holds the
// entries an undo would invert (newest last); `redo` holds the undo entries a redo would invert.
// A new ordinary transaction makes everything undone unredoable.
function track(loaded, entry) {
	if (entry.undoes !== undefined) {
		loaded.undo.pop();
		loaded.redo.push(entry);
	} else if (entry.redoes !== undefined) {
		loaded.redo.pop();
		loaded.undo.push(entry);
	} else {
		loaded.undo.push(entry);
		loaded.redo = [];
	}
}

// Undoing or redoing a rename renames the other way.
const reversedRename = ({ rename }) => (rename ? { rename: { from: rename.to, to: rename.from } } : {});

// "redo undo move node" → "move node"
const original = (name) => name.replace(/^((undo|redo) )+/, "");

async function readLog(path) {
	try {
		const text = await readFile(path, "utf8");
		return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
	} catch (error) {
		if (error.code === "ENOENT") return [];
		throw error;
	}
}
