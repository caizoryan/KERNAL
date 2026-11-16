// A test Worker that stands between a Local Worker and the cloud Worker (its PEER service binding points here) and can be
// switched offline: `GET /__gate?online=0` makes every request fail with 503 and closes every relayed websocket, `online=1`
// lets traffic through again. Websockets are relayed frame by frame, so closing the gate really ends them.

let online = true;
const relays = new Set();

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === "/__gate") {
			online = url.searchParams.get("online") !== "0";
			if (!online) for (const socket of relays) socket.close(1001, "offline");
			return new Response(online ? "online" : "offline");
		}
		if (!online) return new Response("offline", { status: 503 });
		if (request.headers.get("upgrade") !== "websocket") return env.CLOUD.fetch(request);
		const upstream = await env.CLOUD.fetch(request);
		if (!upstream.webSocket) return upstream;
		const far = upstream.webSocket;
		far.accept();
		const { 0: client, 1: near } = new WebSocketPair();
		near.accept();
		relays.add(near);
		relays.add(far);
		near.addEventListener("message", ({ data }) => far.send(data));
		far.addEventListener("message", ({ data }) => near.send(data));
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
	},
};
