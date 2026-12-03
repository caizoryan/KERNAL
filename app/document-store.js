// One open Document as Solid signals: the channel's state (app/channel.js) plus the Transaction, View state and
// presence calls the Board and Inspector use. The View state is always complete (viewWithDefaults).

import { batch, createMemo, createResource, createSignal } from "solid-js";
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

const VIEWER_ID = tabId();

export function openDocument(id) {
	let last;
	let setters;
	const protocol = location.protocol === "https:" ? "wss" : "ws";
	const channel = createChannel({
		url: `${protocol}://${location.host}/ws/${encodeURIComponent(id)}?viewer=${encodeURIComponent(VIEWER_ID)}`,
		onChange(next) {
			if (!setters || next === last) return;
			const prev = last;
			last = next;
			batch(() => {
				if (next.document !== prev.document) setters.doc(next.document);
				if (next.view !== prev.view) setters.view(next.view);
				if (next.position !== prev.position) setters.position(next.position);
				if (next.canEdit !== prev.canEdit) setters.canEdit(next.canEdit);
				if (next.connected !== prev.connected) setters.connected(next.connected);
				if (next.refused !== prev.refused) setters.refused(next.refused);
				if (next.people !== prev.people) setters.people(next.people);
				if (next.cursors !== prev.cursors) setters.cursors(next.cursors);
				if (next.camera !== prev.camera) setters.camera(next.camera);
			});
		},
	});
	last = channel.state();
	const [liveDoc, setDoc] = createSignal(last.document);
	const [rawView, setRawView] = createSignal(last.view);
	const [livePos, setPos] = createSignal(last.position);
	const [canEditLive, setCanEdit] = createSignal(last.canEdit);
	const [connected, setConnected] = createSignal(last.connected);
	const [refused, setRefused] = createSignal(last.refused);
	const [people, setPeople] = createSignal(last.people);
	const [cursors, setCursors] = createSignal(last.cursors);
	const [camera, setCamera] = createSignal(last.camera);
	setters = { doc: setDoc, view: setRawView, position: setPos, canEdit: setCanEdit, connected: setConnected, refused: setRefused, people: setPeople, cursors: setCursors, camera: setCamera };

	const view = createMemo(() => viewWithDefaults(rawView() ?? undefined));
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
	return {
		channel,
		// The Document shown: confirmed, plus this tab's pending Transactions and any gesture preview; null until it arrives.
		document: createMemo(() => position() === null ? liveDoc() : historical() ?? liveDoc()),
		position: livePos,
		canEditLive,
		base: channel.base,
		view,
		// Replaces View state with `change(view)`: shown at once, sent to the server soon.
		updateView: (change) => channel.setView(change(view())),
		canEdit: createMemo(() => position() === null && canEditLive()),
		connected,
		refused,
		people,
		cursors,
		camera,
		viewerId: VIEWER_ID,
		follow: channel.follow,
		transact: (...args) => position() === null && channel.transact(...args),
		preview: (ops) => (position() === null || !ops) && channel.preview(ops),
		undo: () => position() === null && channel.undo(),
		redo: () => position() === null && channel.redo(),
	};
}
