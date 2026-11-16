// A test Worker that stands between a Local Worker and the cloud Worker (its PEER service binding points here) and can be
// switched offline: `GET /__gate?online=0` makes every request fail with 503 and closes every relayed websocket, `online=1`
// lets traffic through again. Websockets are relayed frame by frame, so closing the gate really ends them.

import { DurableObject } from "cloudflare:workers";

// One object holds the switch and every relayed socket: a socket can only be closed from the context that made it, and a
// Durable Object's sockets belong to the object, not to the request that opened them.
export default {
	fetch: (request, env) => env.GATE.get(env.GATE.idFromName("gate")).fetch(request),
};

export class Gate extends DurableObject {
	online = true;
	relays = new Set();

	async fetch(request) {
		const { env } = this;
		const online = () => this.online;
		const relays = this.relays;
		const url = new URL(request.url);
		if (url.pathname === "/__gate") {
			this.online = url.searchParams.get("online") !== "0";
			if (!this.online) for (const socket of relays) socket.close(1001, "offline");
			return new Response(this.online ? "online" : "offline");
		}
		if (!online()) return new Response("offline", { status: 503 });
		if (request.headers.get("upgrade") !== "websocket") return env.CLOUD.fetch(request);
		const upstream = await env.CLOUD.fetch(request);
		if (!upstream.webSocket) return upstream;
		const far = upstream.webSocket;
		far.accept();
		const { 0: client, 1: near } = new WebSocketPair();
		near.accept();
		relays.add(near);
		relays.add(far);
		// Binary frames may arrive as a Blob; they go on as the bytes they hold.
		const relay = (to) => {
			let queue = Promise.resolve(); // in order, whatever each frame takes to read
			return ({ data }) => {
				queue = queue.then(async () => to.send(typeof data === "string" || data instanceof ArrayBuffer ? data : await data.arrayBuffer())).catch(() => {});
			};
		};
		near.addEventListener("message", relay(far));
		far.addEventListener("message", relay(near));
		const ended = (from, to) => ({ code, reason }) => {
			relays.delete(from);
			relays.delete(to);
			try {
				to.close(code && code !== 1005 && code !== 1006 ? code : 1000, reason);
			} catch {}
		};
		near.addEventListener("close", ended(near, far));
		far.addEventListener("close", ended(far, near));
		return new Response(null, { status: 101, webSocket: client });
	}
}
