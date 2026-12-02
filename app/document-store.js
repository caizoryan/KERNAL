// One open Document as Solid signals: the channel's state (app/channel.js) plus the Transaction, View state and
// presence calls the Board and Inspector use. The View state is always complete (viewWithDefaults).

import { createMemo, createSignal } from "solid-js";
import { viewWithDefaults } from "../engine/view-state.js";
import { createChannel } from "./channel.js";

// This tab's id keys its View state on the server; it survives a reload of the tab, not a new one.
function tabId() {
	try {
		return (sessionStorage.viewer ??= crypto.randomUUID());
	} catch {
		return crypto.randomUUID();
	}
}

export function openDocument(id) {
	const [state, setState] = createSignal(null);
	const protocol = location.protocol === "https:" ? "wss" : "ws";
	const channel = createChannel({ url: `${protocol}://${location.host}/ws/${encodeURIComponent(id)}?viewer=${encodeURIComponent(tabId())}`, onChange: setState });
	setState(channel.state());
	const raw = createMemo(() => state().view);
	const view = createMemo(() => viewWithDefaults(raw() ?? undefined));
	return {
		channel,
		// The Document shown: confirmed, plus this tab's pending Transactions and any gesture preview; null until it arrives.
		document: createMemo(() => state().document),
		view,
		// Replaces View state with `change(view)`: shown at once, sent to the server soon.
		updateView: (change) => channel.setView(change(view())),
		canEdit: createMemo(() => state().canEdit),
		connected: createMemo(() => state().connected),
		refused: createMemo(() => state().refused),
		people: createMemo(() => state().people),
		cursors: createMemo(() => state().cursors),
		transact: channel.transact,
		preview: channel.preview,
		undo: channel.undo,
	};
}
