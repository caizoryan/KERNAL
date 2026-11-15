// The Document room: one Document's server-side life, with no Node, file system or socket code.
// It is given storage (see memory-storage.js) and a way to send to Viewers, and it answers Viewers
// connecting, Transactions, undo and redo, View state, snapshots and the recent Log. The Node
// server (server/main.js) and, later, a Durable Object are thin adapters over it.
//
// A connection is any opaque value the host chooses (a socket, a connection id); the room only
// passes it back to `send(connection, message)`. Messages sent, as in the websocket protocol:
//   { type: "document", document, log, position }   on connect (log: the `recent` latest entries)
//   { type: "view", view }                           on connect: the Viewer's last view state, or null
//   { type: "presence", people }                    who has the Document open, as { username, selection } (one per Account,
//                                                    selections of its tabs joined), whenever that changes and on connect.
//                                                    Only Viewers connected with an `account` count; with none, none is sent.
//   { type: "transaction", entry }                   every applied Transaction (undo and redo too), to every connection
//   { type: "rejected", id, message }                to the sender of a message that failed
// Messages `receive` understands: transaction, undo, redo, view, snapshot.

import { applyTransaction, applyWithInverse } from "../core/operations.js";
import { createViewStates } from "./view-states.js";
import { diff } from "./diff.js";

const DOCUMENT = "document"; // the single key view states are held under: a room holds one Document

export function createDocumentRoom({ storage, send, recent = 20 }) {
	const views = createViewStates();
	const connections = new Map(); // connection → the Viewer it is
	const listeners = new Set(); // called after every change to the Document, by a Transaction or a merge
	const changed = () => listeners.forEach((listener) => listener());
	const accounts = new Map(); // connection → the username it acts as, for those that count as people here
	let announced = "[]"; // the presence last sent, so only a change is sent again
	let loading = null; // promise of { document, log, undo, redo, applying, snapshotted }

	// Loads the snapshot, then replays Log entries written after it.
	async function load() {
		const { snapshot, log } = await storage.load();
		let document = snapshot.document;
		for (const entry of log) if (entry.position > snapshot.logPosition) document = applyTransaction(document, entry);
		const loaded = { document, log, undo: [], redo: [], applying: Promise.resolve(), snapshotted: snapshot.logPosition };
		for (const entry of log) track(loaded, entry);
		return loaded;
	}

	function open() {
		if (!loading) {
			loading = load();
			loading.catch(() => (loading = null));
		}
		return loading;
	}

	// Transactions commit one at a time, in arrival order. `describe` runs at the Transaction's turn
	// and returns { id?, name, author, operations, rename?, undoes?, redoes? }. The committed entry
	// goes to every connection; a rename moves every Viewer's selection with it (ADR 0002).
	async function commit(describe) {
		const loaded = await open();
		const committed = loaded.applying.then(async () => {
			const transaction = describe(loaded);
			const { document, inverse } = applyWithInverse(loaded.document, transaction.operations);
			const entry = JSON.parse(JSON.stringify({ position: loaded.log.length + 1, ...transaction, inverse })); // exactly what a restart will read back
			await storage.appendLog(entry);
			loaded.document = document;
			loaded.log.push(entry);
			track(loaded, entry);
			return entry;
		});
		loaded.applying = committed.catch(() => {});
		const entry = await committed;
		if (entry.rename) {
			views.rename(DOCUMENT, entry.rename.from, entry.rename.to);
			announce();
		}
		for (const connection of connections.keys()) send(connection, { type: "transaction", entry });
		changed();
		return entry;
	}

	// One entry per Account here: the selections of all its tabs joined. Viewers' other view state stays theirs.
	function people() {
		const byName = new Map();
		for (const [connection, username] of accounts) {
			const selection = views.get(DOCUMENT, connections.get(connection))?.selection ?? {};
			const person = byName.get(username) ?? { username, selection: { nodes: [], edges: [], ties: [] } };
			for (const kind of ["nodes", "edges", "ties"]) person.selection[kind] = [...new Set([...person.selection[kind], ...(selection[kind] ?? [])])];
			byName.set(username, person);
		}
		return [...byName.values()].sort((a, b) => (a.username < b.username ? -1 : 1));
	}

	// Tells every connection who is here, if that changed (or `force`).
	function announce(force = false) {
		const present = people();
		const text = JSON.stringify(present);
		if (text === announced && !force) return;
		announced = text;
		for (const connection of connections.keys()) send(connection, { type: "presence", people: present });
	}

	async function snapshot() {
		const loaded = await open();
		const logPosition = loaded.log.length;
		await storage.saveSnapshot({ logPosition, document: loaded.document });
		loaded.snapshotted = Math.max(loaded.snapshotted, logPosition);
	}

	const room = {
		// Resolves once the Document is loaded; rejects if storage has none.
		ready: async () => void (await open()),

		// A Viewer connects: it is sent the Document, the recent Log and its view state. `viewer` names
		// the Viewer (it keeps its view state across connections); `viewport` seeds a real Viewer's view.
		// `account` ({ username }) makes the Viewer a person others see here; headless Viewers are not.
		async connect(connection, { viewer, headless = false, viewport, account } = {}) {
			const loaded = await open();
			viewer = String(viewer ?? "anonymous");
			connections.set(connection, viewer);
			send(connection, { type: "document", document: loaded.document, log: loaded.log.slice(-recent), position: loaded.log.at(-1)?.position ?? 0 });
			if (!headless && Number.isInteger(viewport?.width) && Number.isInteger(viewport?.height) && viewport.width > 0 && viewport.height > 0) {
				views.set(DOCUMENT, viewer, { ...views.get(DOCUMENT, viewer), viewport });
			}
			send(connection, { type: "view", view: views.get(DOCUMENT, viewer) });
			if (account?.username && !headless) accounts.set(connection, String(account.username));
			else accounts.delete(connection);
			announce(accounts.size > 0);
		},

		disconnect(connection) {
			connections.delete(connection);
			if (accounts.delete(connection)) announce();
		},

		// A message from a connected Viewer. A failure is sent back to that Viewer alone.
		async receive(connection, message) {
			try {
				if (message.type === "transaction") await room.apply(message.transaction);
				else if (message.type === "undo") await room.undo(message.author);
				else if (message.type === "redo") await room.redo(message.author);
				else if (message.type === "view") {
					views.set(DOCUMENT, connections.get(connection) ?? "anonymous", message.view);
					announce();
				}
				else if (message.type === "snapshot") await snapshot();
			} catch (error) {
				send(connection, { type: "rejected", id: message.transaction?.id, message: error.message });
			}
		},

		// `rename` ({ from, to }) marks a node rename, so Viewers' view state can follow it.
		apply: ({ id, name, author, operations, rename }) => commit(() => ({ id, name, author, operations, ...(rename && { rename }) })),

		// Appends the inverse of the latest not-yet-undone Transaction.
		undo: (author) =>
			commit(({ undo }) => {
				const target = undo.at(-1);
				if (!target) throw new Error("nothing to undo");
				return { name: `undo ${original(target.name)}`, author, operations: target.inverse, undoes: target.position, ...reversedRename(target) };
			}),

		// Re-applies the latest undone Transaction (by inverting its undo).
		redo: (author) =>
			commit(({ redo }) => {
				const target = redo.at(-1);
				if (!target) throw new Error("nothing to redo");
				return { name: `redo ${original(target.name)}`, author, operations: target.inverse, redoes: target.position, ...reversedRename(target) };
			}),

		read: async () => (await open()).document,
		log: async () => (await open()).log,

		// One Viewer's view state (null if it has none), or every Viewer's, keyed by Viewer.
		view: (viewer) => views.get(DOCUMENT, viewer),
		views: () => views.all(DOCUMENT),

		snapshot,

		// Calls `listener` after every change to the Document; returns a function that stops it.
		onChange(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},

		// A sync session with one peer room (storage must support it: the Automerge storage does).
		// `generate()` gives the next message for the peer or null; `receive(bytes)` merges a message
		// from it. A merge that changes the Document is sent to every Viewer as one Transaction named
		// "merge" holding the difference (it carries no id, so no tab's pending Transaction is
		// touched) and is not itself a Log entry: the Log is the merged copy's own.
		peer() {
			const session = storage.peer();
			return {
				generate: async () => {
					await open().catch(() => null); // a copy that is not there yet has nothing to send
					return session.generate();
				},
				async receive(bytes) {
					const loaded = await open().catch(() => null);
					if (!loaded) {
						// No Document here yet: the peer's copy becomes it.
						if (await session.receive(bytes)) {
							loading = null;
							await open();
							changed();
						}
						return;
					}
					const merging = loaded.applying.then(async () => {
						const merged = await session.receive(bytes);
						if (!merged) return null;
						loaded.document = merged.after;
						loaded.log.splice(0, loaded.log.length, ...merged.log);
						loaded.undo = [];
						loaded.redo = [];
						for (const entry of loaded.log) track(loaded, entry);
						return merged;
					});
					loaded.applying = merging.catch(() => {});
					const merged = await merging;
					if (!merged) return;
					const operations = diff(merged.before, merged.after);
					if (operations.length) {
						const entry = { position: loaded.log.at(-1)?.position ?? 0, name: "merge", author: "sync", operations, inverse: [] };
						for (const connection of connections.keys()) send(connection, { type: "transaction", entry });
					}
					changed();
				},
			};
		},

		// Saves a snapshot only if the Log has grown past the last one; says whether it did.
		async snapshotIfChanged() {
			if (!loading) return false;
			const loaded = await loading.catch(() => null);
			if (!loaded || loaded.log.length <= loaded.snapshotted) return false;
			await snapshot();
			return true;
		},
	};
	return room;
}

// Undo and redo order, derived from the Log alone so it survives restarts. `undo` holds the
// entries an undo would invert (newest last); `redo` holds the undo entries a redo would invert.
// A new ordinary Transaction makes everything undone unredoable.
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
