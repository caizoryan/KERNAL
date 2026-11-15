// The Document Durable Object: one per Document, a thin adapter over the platform-free Document
// room (room/document-room.js) with the object's SQLite storage and its websockets as Viewers.
// The same websocket protocol as server/main.js. Plain (non-hibernating) websockets for now, so
// the room's in-memory state lives as long as a tab is connected.
//
// Requests from the Worker:
//   POST /create            starts an empty Document (no-op if there is one)
//   GET  /ws                websocket upgrade (the Viewer sends `subscribe` first)
//   POST /reload-components asks every connected tab to reload components; { viewers: [...] }

import { DurableObject } from "cloudflare:workers";
import { createDocumentRoom } from "../room/document-room.js";
import { createDurableStorage } from "./do-storage.js";

const SNAPSHOT_EVERY = 10_000; // ms between snapshots of a changed Document
const REQUEST_TIMEOUT = 10_000;

export class DocumentObject extends DurableObject {
	#storage = createDurableStorage(this.ctx.storage.sql, { transactionSync: (run) => this.ctx.storage.transactionSync(run) });
	#room = createDocumentRoom({ storage: this.#storage, send: send });
	#sockets = new Set();
	#pending = new Map(); // request id -> { socket, resolve, reject, timer }
	#requests = 0;

	async fetch(request) {
		const { pathname, searchParams } = new URL(request.url);
		// The Worker says which Document this is, so a change can be reported to the index.
		if (searchParams.get("document")) this.ctx.storage.kv.put("id", searchParams.get("document"));
		if (pathname === "/create") {
			await this.#storage.create();
			return new Response(null, { status: 204 });
		}
		if (pathname === "/reload-components") return Response.json({ viewers: await this.#reload() });
		if (request.headers.get("upgrade") !== "websocket") return new Response("expected a websocket", { status: 426 });
		const { 0: client, 1: server } = new WebSocketPair();
		this.#accept(server);
		return new Response(null, { status: 101, webSocket: client });
	}

	#accept(socket) {
		socket.accept();
		this.#sockets.add(socket);
		socket.addEventListener("message", async ({ data }) => {
			let message = {};
			try {
				message = JSON.parse(data);
				if (message.type === "subscribe") {
					await this.#room.ready();
					await this.#room.connect(socket, { viewer: String(message.viewer ?? "anonymous"), headless: message.headless === true, viewport: message.viewport });
				} else if (message.type === "response") {
					this.#respond(socket, message);
				} else {
					await this.#room.receive(socket, message);
					this.#scheduleSnapshot();
				}
			} catch (error) {
				send(socket, { type: "rejected", id: message.transaction?.id, message: error.message });
			}
		});
		const close = () => {
			this.#sockets.delete(socket);
			this.#room.disconnect(socket);
			for (const [id, entry] of this.#pending) if (entry.socket === socket) entry.reject(new Error("tab disconnected")), this.#pending.delete(id);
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
		if (id) await this.env.INDEX.get(this.env.INDEX.idFromName("documents")).touch(id);
	}

	// Asks each connected tab to reload its components and collects what they say.
	#reload() {
		return Promise.all(
			[...this.#sockets].map(
				(socket) =>
					new Promise((resolve) => {
						const id = `reload-${++this.#requests}`;
						const finish = (outcome) => {
							clearTimeout(timer);
							this.#pending.delete(id);
							resolve(outcome);
						};
						const timer = setTimeout(() => finish({ error: "timed out" }), REQUEST_TIMEOUT);
						this.#pending.set(id, { socket, resolve: (result) => finish(result ?? {}), reject: (error) => finish({ error: error.message }) });
						send(socket, { type: "request", id, method: "reload_components", params: {} });
					})
			)
		);
	}

	#respond(socket, message) {
		const entry = this.#pending.get(message.id);
		if (!entry || entry.socket !== socket) return;
		this.#pending.delete(message.id);
		if (message.error) entry.reject(new Error(message.error));
		else entry.resolve(message.result);
	}
}

function send(socket, message) {
	try {
		socket.send(JSON.stringify(message));
	} catch {
		// a socket that closed mid-broadcast must not stop the others being sent to
	}
}
