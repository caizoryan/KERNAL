// The Document room's Automerge wire protocol. A cloud peer also announces heads so a Local
// server can record exactly which changes both copies acknowledged.
import { startSync } from "./document-engine.js";
import { sameHeads } from "./sync-documents.js";

export function createPeer({ ws, engine, author, canEdit, changed, agreed, cloud }) {
	let state = startSync();
	let remoteHeads;
	let sentHeads;
	const acknowledge = () => {
		if (remoteHeads && sameHeads(remoteHeads, engine().heads())) agreed?.(remoteHeads);
	};
	return {
		pump() {
			const [next, bytes] = engine().sendSync(state);
			state = next;
			if (ws.readyState !== WebSocket.OPEN) return;
			if (bytes) ws.send(bytes);
			const heads = engine().heads();
			if (cloud && (!sentHeads || !sameHeads(heads, sentHeads))) {
				sentHeads = heads;
				ws.send(JSON.stringify({ heads }));
			}
		},
		receive(message) {
			if (typeof message === "string") {
				if (cloud) throw new Error("expected an Automerge message");
				const { heads } = JSON.parse(message);
				if (!Array.isArray(heads) || !heads.every((head) => typeof head === "string" && /^[0-9a-f]{64}$/.test(head))) throw new Error("invalid peer heads");
				remoteHeads = heads;
			} else {
				const result = engine().receiveSync(state, new Uint8Array(message), { author, canEdit: canEdit() });
				state = result.state;
				if (result.changed) changed();
			}
			acknowledge();
			this.pump();
		},
	};
}
