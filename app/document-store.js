// One open Document as Solid signals: the channel's state (app/channel.js) plus the Transaction, View state and
// presence calls the Board and Inspector use. The View state is always complete (viewWithDefaults).

import { createMemo, createResource, createSignal } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { viewWithDefaults } from "../engine/view-state.js";
import { api } from "./ui/api.js";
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
	const position = createMemo(() => view().historyPosition);
	const [historical] = createResource(() => position() === null ? false : String(position()), async (position) => {
		try {
			const { document } = await api(`/api/documents/${encodeURIComponent(id)}/history?position=${encodeURIComponent(position)}`);
			return document;
		} catch (error) {
			toast({ title: error.message, type: "error" });
			return undefined;
		}
	});
	const canEditLive = createMemo(() => state().canEdit);
	return {
		channel,
		// The Document shown: confirmed, plus this tab's pending Transactions and any gesture preview; null until it arrives.
		document: createMemo(() => position() === null ? state().document : historical() ?? state().document),
		position: createMemo(() => state().position),
		canEditLive,
		base: channel.base,
		view,
		// Replaces View state with `change(view)`: shown at once, sent to the server soon.
		updateView: (change) => channel.setView(change(view())),
		canEdit: createMemo(() => position() === null && canEditLive()),
		connected: createMemo(() => state().connected),
		refused: createMemo(() => state().refused),
		people: createMemo(() => state().people),
		cursors: createMemo(() => state().cursors),
		transact: (...args) => position() === null && channel.transact(...args),
		preview: (ops) => (position() === null || !ops) && channel.preview(ops),
		undo: () => position() === null && channel.undo(),
		redo: () => position() === null && channel.redo(),
	};
}
