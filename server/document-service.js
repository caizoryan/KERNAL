// Document service: the Node host for Document rooms. Each Document is a folder in `dir`
// (document.json snapshot, log.jsonl Log, preview.png); this finds, creates and lists them, keeps
// one room per open Document over file storage, and snapshots changed ones on an interval. All of
// a Document's behaviour lives in the room (room/document-room.js).

import { readFile, writeFile, mkdir, rename, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createDocumentRoom } from "../room/document-room.js";
import { EMPTY_DOCUMENT } from "../room/memory-storage.js";
import { createFileStorage } from "./file-storage.js";

const NAME = /^[a-z0-9][a-z0-9_-]*$/i;

// send(connection, message): how a room reaches its Viewers.
// snapshotInterval: milliseconds between snapshots of open Documents that have changed.
export function createDocumentService({ dir, send = () => {}, snapshotInterval = 10_000 }) {
	const rooms = new Map(); // name → room

	function folder(name) {
		if (!NAME.test(name)) throw new Error(`invalid Document name "${name}"`);
		return join(dir, name);
	}

	function room(name) {
		if (!rooms.has(name)) rooms.set(name, createDocumentRoom({ storage: createFileStorage(folder(name)), send }));
		return rooms.get(name);
	}

	const timer = setInterval(() => {
		for (const open of rooms.values()) open.snapshotIfChanged().catch(() => {});
	}, snapshotInterval);
	timer.unref();

	return {
		room,
		// View state by Document and Viewer, read from each Document's room.
		views: {
			get: (name, viewer) => room(name).view(viewer),
			all: (name) => room(name).views(),
		},
		open: async (name) => room(name).ready(),
		apply: async (name, transaction) => room(name).apply(transaction),
		undo: async (name, author) => room(name).undo(author),
		redo: async (name, author) => room(name).redo(author),
		read: async (name) => room(name).read(),
		log: async (name) => room(name).log(),
		snapshot: async (name) => room(name).snapshot(),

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
			await createFileStorage(folder(name)).saveSnapshot({ logPosition: 0, document: EMPTY_DOCUMENT });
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
