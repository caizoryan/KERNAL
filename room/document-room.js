// The Document room: one Document's server-side life, with no Node, file system or socket code.
// It is given storage (see memory-storage.js) and a way to send to Viewers, and it answers Viewers
// connecting, Transactions, undo and redo, View state, snapshots and the recent Log. The Document
// Durable Object (worker/document-object.js) is a thin adapter over it.
//
// A connection is any opaque value the host chooses (a socket, a connection id); the room only
// passes it back to `send(connection, message)`. Messages sent, as in the websocket protocol:
//   { type: "document", document, log, position, timeline?, canEdit? } on connect (`log`: latest entries)
//   A merge broadcast also carries `log` and `timeline` replacing the old Log order.
//   { type: "view", view }                           on connect: the Viewer's last view state, or null
//   { type: "presence", people }                    who has the Document open, as { username, selection } (one per Account,
//                                                    selections of its tabs joined), whenever that changes and on connect.
//                                                    Only Viewers connected with an `account` count; with none, none is sent.
//   { type: "cursor", viewer, username, at }        another Viewer's pointer, `at` in Board coordinates ({ x, y }) or null when
//                                                    it left; relayed to every other connection, never kept (not in the Log, not View state).
//                                                    `username` is null for a Viewer without an Account. Headless Viewers have none.
//   { type: "camera", username, camera }            only to a connection that sent `follow`: the pan and zoom ({ pan, zoom }) of the
//                                                    followed Account's latest view, on follow and as it changes. Never kept.
//   { type: "transaction", entry }                   every applied Transaction (undo and redo too), to every connection
//   { type: "rejected", id, message }                to the sender of a message that failed
// Messages `receive` understands: transaction, undo, redo, view, snapshot, cursor, follow ({ username }, or null to stop).

import { applyTransaction, applyWithInverse } from "../core/operations.js";
import { createViewStates } from "./view-states.js";
import { cameraOf } from "../core/follow.js";
import { diff } from "./diff.js";
import { planHistoryRestore } from "./history-restore.js";
import { assertHeadsAt } from "./history-precondition.js";

const DOCUMENT = "document"; // the single key view states are held under: a room holds one Document

// `accounts`: undo and redo are per author, who is then an Account (ADR 0021); otherwise one undo
// order serves everyone (a Local server without accounts, where a tab undoes its agent's edit).
export function createDocumentRoom({ storage, send, recent = 20, accounts = false }) {
	const views = createViewStates();
	const connections = new Map(); // connection → the Viewer it is
	const listeners = new Set(); // called after every change to the Document, by a Transaction or a merge
	const changed = () => listeners.forEach((listener) => listener());
	const headlessConnections = new Set(); // connections of headless Viewers: no cursors
	const usernames = new Map(); // connection → the username it acts as, for those that count as people here
	const following = new Map(); // connection → the username whose camera it follows
	const cameras = new Map(); // username → the camera of their latest view
	let announced = "[]"; // the presence last sent, so only a change is sent again
	let loading = null; // promise of { document, log, stacks, applying, snapshotted }

	// Loads the snapshot, then replays Log entries written after it.
	async function load() {
		const { snapshot, log } = await storage.load();
		let document = snapshot.document;
		for (const entry of log) if (entry.position > snapshot.logPosition) document = applyTransaction(document, entry);
		const loaded = { document, log, stacks: new Map(), applying: Promise.resolve(), snapshotted: snapshot.logPosition };
		retrack(loaded);
		return loaded;
	}

	function open() {
		if (!loading) {
			loading = load();
			loading.catch(() => (loading = null));
		}
		return loading;
	}

	function serialize(loaded, run) {
		const result = loaded.applying.then(run);
		loaded.applying = result.catch(() => {});
		return result;
	}

	// Transactions commit one at a time, in arrival order. `describe` runs at the Transaction's turn
	// and returns { id?, name, author, operations, rename?, undoes?, redoes? }. The committed entry
	// goes to every connection; a rename moves every Viewer's selection with it (ADR 0002).
	async function commit(describe) {
		const loaded = await open();
		const entry = await serialize(loaded, async () => {
			const transaction = await describe(loaded);
			const { document, inverse } = applyWithInverse(loaded.document, transaction.operations);
			const entry = JSON.parse(JSON.stringify({ position: loaded.log.length + 1, time: Date.now(), ...transaction, inverse })); // exactly what a restart will read back
			await storage.appendLog(entry);
			loaded.document = document;
			loaded.log.push(entry);
			track(loaded, entry);
			return entry;
		});
		if (entry.rename) {
			views.rename(DOCUMENT, entry.rename.from, entry.rename.to);
			announce();
		}
		for (const connection of connections.keys()) send(connection, { type: "transaction", entry });
		changed();
		return entry;
	}

	function adoptMerge(loaded, { before, after, log }, name) {
		const previousPosition = loaded.log.length;
		loaded.document = after;
		loaded.log.splice(0, loaded.log.length, ...log);
		retrack(loaded);
		const operations = diff(before, after);
		const timeline = storage.historyTimeline?.();
		if (operations.length || previousPosition !== log.length || timeline) {
			const entry = { position: log.length, name, author: "sync", operations, inverse: [] };
			const message = { type: "transaction", entry, ...(timeline && { timeline, log: log.slice(-recent) }) };
			for (const connection of connections.keys()) send(connection, message);
		}
		changed();
	}

	// One entry per Account here: the selections of all its tabs joined. Viewers' other view state stays theirs.
	function people() {
		const byName = new Map();
		for (const [connection, username] of usernames) {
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

	// Tells every other connection where this one's pointer is (`at` null: gone). Held nowhere.
	function relayCursor(connection, at) {
		const viewer = connections.get(connection);
		if (viewer === undefined || headlessConnections.has(connection)) return;
		const message = { type: "cursor", viewer, username: usernames.get(connection) ?? null, at };
		for (const other of connections.keys()) if (other !== connection && !headlessConnections.has(other)) send(other, message);
	}

	function relayCamera(connection, username, camera) {
		for (const [follower, target] of following) if (target === username && follower !== connection) send(follower, { type: "camera", username, camera });
	}

	const stackKey = (author) => (accounts ? String(author ?? "") : "");
	const stacksFor = (loaded, author) => {
		const key = stackKey(author);
		if (!loaded.stacks.has(key)) loaded.stacks.set(key, { undo: [], redo: [] });
		return loaded.stacks.get(key);
	};
	function track(loaded, entry) {
		const stack = stacksFor(loaded, entry.author);
		if (entry.undoes !== undefined) {
			stack.undo.pop();
			stack.redo.push(entry);
		} else if (entry.redoes !== undefined) {
			stack.redo.pop();
			stack.undo.push(entry);
		} else {
			stack.undo.push(entry);
			stack.redo = [];
		}
	}
	function retrack(loaded) {
		loaded.stacks = new Map();
		for (const entry of loaded.log) track(loaded, entry);
	}

	// The Operations of `inverse` that still apply and touch no field another Account has changed
	// in the Log after `target` (ADR 0021). Without accounts nothing is left out for that reason.
	function surviving(loaded, target, inverse, author) {
		const later = accounts ? loaded.log.slice(loaded.log.indexOf(target) + 1).filter((entry) => entry.author !== author) : [];
		const theirs = later.flatMap((entry) => entry.operations.map((operation) => operation.path));
		let document = loaded.document;
		const kept = [];
		for (const operation of inverse) {
			if (theirs.some((path) => related(path, operation.path))) continue;
			try {
				document = applyWithInverse(document, [operation]).document;
				kept.push(operation);
			} catch {
				// the thing it would change is gone: leave it out
			}
		}
		return kept;
	}

	async function snapshot() {
		const loaded = await open();
		await serialize(loaded, async () => {
			const logPosition = loaded.log.length;
			await storage.saveSnapshot({ logPosition, document: loaded.document });
			loaded.snapshotted = logPosition;
		});
	}

	const room = {
		// Resolves once the Document is loaded; rejects if storage has none.
		ready: async () => void (await open()),

		// A Viewer connects: it is sent the Document, the recent Log and its view state. `viewer` names
		// the Viewer (it keeps its view state across connections); `viewport` seeds a real Viewer's view.
		// `account` ({ username }) makes the Viewer a person others see here; headless Viewers are not.
		async connect(connection, { viewer, headless = false, viewport, account, canEdit } = {}) {
			const loaded = await open();
			viewer = String(viewer ?? "anonymous");
			connections.set(connection, viewer);
			send(connection, { type: "document", document: loaded.document, log: loaded.log.slice(-recent), position: loaded.log.length,
				...(canEdit !== undefined && { canEdit }), ...(storage.historyTimeline && { timeline: storage.historyTimeline() }) });
			if (!headless && Number.isInteger(viewport?.width) && Number.isInteger(viewport?.height) && viewport.width > 0 && viewport.height > 0) {
				views.set(DOCUMENT, viewer, { ...views.get(DOCUMENT, viewer), viewport });
			}
			send(connection, { type: "view", view: views.get(DOCUMENT, viewer) });
			if (headless) headlessConnections.add(connection);
			else headlessConnections.delete(connection);
			if (account?.username && !headless) usernames.set(connection, String(account.username));
			else usernames.delete(connection);
			announce(usernames.size > 0);
		},

		// After the host woke from hibernation: puts a connection back as it was (the Viewer, headless or not, the username it
		// acts as) without sending anything, since its tab already has the Document. View states come back first (loadViews).
		restore(connection, { viewer, headless = false, username } = {}) {
			connections.set(connection, String(viewer ?? "anonymous"));
			if (headless) headlessConnections.add(connection);
			else headlessConnections.delete(connection);
			if (username && !headless) usernames.set(connection, String(username));
			else usernames.delete(connection);
			announced = JSON.stringify(people());
		},

		// View states as kept before the host slept ({ viewer: view }); `views()` is what to keep.
		loadViews(all) {
			for (const [viewer, view] of Object.entries(all ?? {})) views.set(DOCUMENT, viewer, view);
		},

		disconnect(connection) {
			relayCursor(connection, null);
			connections.delete(connection);
			headlessConnections.delete(connection);
			following.delete(connection);
			if (usernames.delete(connection)) announce();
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
					const username = usernames.get(connection);
					const camera = cameraOf(message.view);
					if (username && camera) {
						cameras.set(username, camera);
						relayCamera(connection, username, camera);
					}
				}
				else if (message.type === "follow") {
					if (typeof message.username === "string" && message.username) {
						following.set(connection, message.username);
						if (cameras.has(message.username)) send(connection, { type: "camera", username: message.username, camera: cameras.get(message.username) });
					} else following.delete(connection);
				}
				else if (message.type === "cursor") {
					const { at } = message;
					relayCursor(connection, at && Number.isFinite(at.x) && Number.isFinite(at.y) ? { x: at.x, y: at.y } : null);
				}
				else if (message.type === "snapshot") await snapshot();
			} catch (error) {
				send(connection, { type: "rejected", id: message.transaction?.id, message: error.message });
			}
		},

		// `rename` ({ from, to }) marks a node rename, so Viewers' view state can follow it.
		apply: ({ id, name, author, operations, rename }) => commit(() => ({ id, name, author, operations, ...(rename && { rename }) })),

		// Server-side edits planned against the Document at their turn in the commit queue.
		applyComputed: (describe) => commit(({ document }) => describe(document)),

		async restoreHistory({ position, node, author, componentShape, expectedHeads }) {
			let dropped;
			await commit(async (loaded) => {
				assertHeadsAt(storage, position, expectedHeads);
				const past = storage.documentAtPosition(position);
				const plan = await planHistoryRestore(loaded.document, past, { node, componentShape });
				dropped = plan.dropped;
				const time = position && storage.historyTimeline?.()[position - 1]?.time;
				const date = new Date(time);
				const when = time && Number.isFinite(date.getTime()) ? date.toISOString() : `Log position ${position}`;
				const name = `${node === undefined ? "restore" : `restore ${node}`} to ${when}`;
				return { name, author, operations: plan.operations };
			});
			return { dropped };
		},

		// Appends the inverse of the latest not-yet-undone Transaction.
		undo: (author) =>
			commit((loaded) => {
				const target = stacksFor(loaded, author).undo.at(-1);
				if (!target) throw new Error("nothing to undo");
				return { name: `undo ${original(target.name)}`, author, operations: surviving(loaded, target, target.inverse, author), undoes: target.position, ...reversedRename(target) };
			}),

		// Re-applies the latest undone Transaction (by inverting its undo).
		redo: (author) =>
			commit((loaded) => {
				const target = stacksFor(loaded, author).redo.at(-1);
				if (!target) throw new Error("nothing to redo");
				return { name: `redo ${original(target.name)}`, author, operations: surviving(loaded, target, target.inverse, author), redoes: target.position, ...reversedRename(target) };
			}),

		read: async () => (await open()).document,
		log: async () => (await open()).log,

		// One Viewer's view state (null if it has none), or every Viewer's, keyed by Viewer.
		view: (viewer) => views.get(DOCUMENT, viewer),
		views: () => views.all(DOCUMENT),

		snapshot,

		async copyForHistoryMerge() {
			const loaded = await open();
			return serialize(loaded, () => storage.save());
		},

		async mergeHistory(bytes, options, name) {
			const loaded = await open();
			return serialize(loaded, async () => {
				const { merged, ...result } = await storage.mergeHistory(bytes, options);
				if (merged) adoptMerge(loaded, merged, name);
				return result;
			});
		},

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
				inSync: () => session.inSync?.() ?? null,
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
					await serialize(loaded, async () => {
						const merged = await session.receive(bytes);
						if (merged) adoptMerge(loaded, merged, "merge");
					});
				},
			};
		},

		// Forgets everything held in memory: the stored Document was removed or replaced, so the next use loads afresh.
		reset() {
			loading = null;
		},

		// Saves a snapshot only if the Log has grown past the last one; says whether it did.
		// `whenUnloaded`: a host that slept (nothing in memory) cannot tell, so it saves one anyway.
		async snapshotIfChanged(whenUnloaded = false) {
			if (!loading) {
				if (!whenUnloaded) return false;
				await snapshot();
				return true;
			}
			const loaded = await loading.catch(() => null);
			if (!loaded || loaded.log.length <= loaded.snapshotted) return false;
			await snapshot();
			return true;
		},
	};
	return room;
}

// Two paths name the same field, or one holds the other.
const related = (a, b) => a.slice(0, Math.min(a.length, b.length)).every((key, i) => key === b[i]);

// Undoing or redoing a rename renames the other way.
const reversedRename = ({ rename }) => (rename ? { rename: { from: rename.to, to: rename.from } } : {});

// "redo undo move node" → "move node"
const original = (name) => name.replace(/^((undo|redo) )+/, "");
