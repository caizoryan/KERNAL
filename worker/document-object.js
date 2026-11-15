// The Document Durable Object: one per Document, a thin adapter over the platform-free Document
// room (room/document-room.js) with the object's SQLite storage and its websockets as Viewers.
// The same websocket protocol as server/main.js. Plain (non-hibernating) websockets for now, so
// the room's in-memory state lives as long as a tab is connected.
//
// The agent tools reach a Document through this object's methods (Workers RPC): read, apply, undo, log,
// view, views, viewers, getOutputs, screenshot, reloadComponents. Outputs and screenshots are
// asked of a connected tab only (ADR 0014): with none, "no viewer connected".
//
// Requests from the Worker:
//   POST /create            starts an empty Document (no-op if there is one)
//   GET  /ws                websocket upgrade (the Viewer sends `subscribe` first). In the cloud the Worker
//                           has authenticated it and says who in x-account-username; every Transaction,
//                           undo and redo from that connection is then authored by that username.
//   POST /reload-components asks every connected tab to reload components; { viewers: [...] }

import { DurableObject } from "cloudflare:workers";
import { createDocumentRoom } from "../room/document-room.js";
import { createViewerResults } from "../agent/viewer-results.js";
import { createDurableStorage } from "./do-storage.js";
import { documentStore } from "./document-store.js";
import { coreVersions } from "./component-versions.js";
import { withHeldComponents } from "../core/component-versions.js";

const SNAPSHOT_EVERY = 10_000; // ms between snapshots of a changed Document
const REQUEST_TIMEOUT = 10_000;
const DOCUMENT = "document"; // what the results service calls this object's one Document

export class DocumentObject extends DurableObject {
	#storage = createDurableStorage(this.ctx.storage.sql, { transactionSync: (run) => this.ctx.storage.transactionSync(run) });
	#room = createDocumentRoom({ storage: this.#storage, send: send });
	// Result requests to tabs; no headless fallback.
	#results = createViewerResults({
		documents: { read: () => this.#room.read(), log: () => this.#room.log() },
		views: { get: (_name, viewer) => this.#room.view(viewer), all: () => this.#room.views() },
		timeout: REQUEST_TIMEOUT,
	});

	// The agent tools' view of the Document (Workers RPC: methods on the class, not fields).
	read() {
		return this.#room.read();
	}
	log() {
		return this.#room.log();
	}
	view(viewer) {
		return this.#room.view(viewer);
	}
	views() {
		return this.#room.views();
	}
	// An agent's Transaction places nodes by `owner/name`; the Document is made to hold the newest
	// Core version of each (a tab does this itself, before sending).
	async apply(transaction) {
		const { latest } = await coreVersions(this.env);
		return this.#changed(await this.#room.apply(withHeldComponents(await this.#room.read(), transaction, latest)));
	}
	async undo(author) {
		return this.#changed(await this.#room.undo(author));
	}
	viewers() {
		return this.#results.viewers();
	}
	getOutputs(params) {
		return this.#results.getOutputs(DOCUMENT, params);
	}
	screenshot(params) {
		return this.#results.screenshot(DOCUMENT, params);
	}
	reloadComponents() {
		return this.#results.reloadComponents(DOCUMENT);
	}

	#changed(entry) {
		this.#scheduleSnapshot();
		return entry;
	}

	async fetch(request) {
		const { pathname, searchParams } = new URL(request.url);
		// The Worker says which Document this is, so a change can be reported to the index.
		if (searchParams.get("document")) this.ctx.storage.kv.put("id", searchParams.get("document"));
		if (pathname === "/create") {
			await this.#storage.create();
			return new Response(null, { status: 204 });
		}
		if (pathname === "/reload-components") {
			const reloaded = await this.reloadComponents().catch((error) => (error.code === "VIEWER_UNAVAILABLE" ? { viewers: [] } : Promise.reject(error)));
			return Response.json(reloaded);
		}
		if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
		const username = request.headers.get("x-account-username");
		const { 0: client, 1: server } = new WebSocketPair();
		this.#accept(server, username);
		return new Response(null, { status: 101, webSocket: client });
	}

	// `username`: the Account this connection acts as (cloud), whose name every author becomes;
	// null in local mode, where the tab's own author stands.
	#accept(socket, username) {
		socket.accept();
		socket.addEventListener("message", async ({ data }) => {
			let message = {};
			try {
				message = JSON.parse(data);
				if (message.type === "subscribe") {
					await this.#room.ready();
					const viewer = String(message.viewer ?? "anonymous");
					this.#results.attach(socket, DOCUMENT, viewer, message.headless === true);
					await this.#room.connect(socket, { viewer, headless: message.headless === true, viewport: message.viewport });
				} else if (message.type === "response") {
					this.#results.respond(socket, message);
				} else {
					if (message.type === "view") this.#results.touch(socket);
					await this.#room.receive(socket, username ? authoredBy(username, message) : message);
					this.#scheduleSnapshot();
				}
			} catch (error) {
				send(socket, { type: "rejected", id: message.transaction?.id, message: error.message });
			}
		});
		const close = () => {
			this.#results.detach(socket);
			this.#room.disconnect(socket);
		};
		socket.addEventListener("close", close);
		socket.addEventListener("error", close);
	}

	#scheduleSnapshot() {
		this.ctx.storage.getAlarm().then((alarm) => alarm ?? this.ctx.storage.setAlarm(Date.now() + SNAPSHOT_EVERY));
	}

	async alarm() {
		await this.#room.snapshotIfChanged();
		const id = this.ctx.storage.kv.get("id");
		if (id) await documentStore(this.env).touch(id);
	}
}

// A client's message with its author replaced: a client says who it is only by being signed in.
function authoredBy(username, message) {
	if (message.type === "transaction") return { ...message, transaction: { ...message.transaction, author: username } };
	if (message.type === "undo" || message.type === "redo") return { ...message, author: username };
	return message;
}

function send(socket, message) {
	try {
		socket.send(JSON.stringify(message));
	} catch {
		// a socket that closed mid-broadcast must not stop the others being sent to
	}
}
