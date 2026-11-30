import h from "solid-js/h";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { mountHistoryActions } from "./history-actions.js";

const TIME_GAP = 30 * 60 * 1000;

function authorColour(author = "Unknown author") {
	let hash = 0;
	for (const letter of author) hash = (hash * 31 + letter.codePointAt(0)) >>> 0;
	return `hsl(${hash % 360} 62% 52%)`;
}

export function HistorySlider({ channel, documentId }) {
	const { timeline, livePosition, lookingBack, displayedPosition, historyPosition, historyPending, historyError, connected, blockedEdit, document, canEdit, view, seek, goLive } = channel;
	const [markers, setMarkers] = createSignal([]);
	const selectedPosition = () => historyPosition() ?? livePosition();
	const getState = () => {
		const shown = document();
		const nodes = view()?.selection?.nodes?.filter((id) => Object.hasOwn(shown?.nodes ?? {}, id)) ?? [];
		return { documentId, position: displayedPosition(), livePosition: livePosition(), document: shown, canEdit: canEdit(), selectedNode: nodes.length === 1 ? nodes[0] : null, pending: historyPending() };
	};
	const mount = globalThis.document.createElement("div");
	mount.className = "history-actions";
	const refresh = mountHistoryActions(mount, { getState, goLive, seek, setMarkers });
	createEffect(() => {
		getState();
		refresh();
	});
	const authors = createMemo(() => [...new Set(timeline().map(({ author }) => author || "Unknown author"))]);
	const located = (position) => ({ left: `${(100 * position) / Math.max(1, livePosition())}%` });
	const track = createMemo(() => {
		const entries = timeline();
		let from = 0;
		const bands = [];
		for (let to = 1; to <= entries.length; to++) {
			if (to < entries.length && entries[to].author === entries[from].author) continue;
			bands.push(`${authorColour(entries[from].author)} ${(100 * from) / entries.length}% ${(100 * to) / entries.length}%`);
			from = to;
		}
		return bands.length ? { background: `linear-gradient(to right, ${bands.join(", ")}${bands.length === 1 ? `, ${authorColour(entries[0].author)}` : ""})` } : {};
	});
	const gaps = createMemo(() => timeline().flatMap(({ time }, i, entries) => (i > 0 && time - entries[i - 1].time >= TIME_GAP ? [i] : [])));
	const interleaved = createMemo(() => timeline().flatMap(({ interleaved }, i) => (interleaved ? [i + 1] : [])));
	const describe = () => {
		if (!lookingBack()) return `Live · ${livePosition()} Log positions`;
		const position = selectedPosition();
		const entry = timeline()[position - 1];
		const at = entry?.time ? new Date(entry.time).toLocaleString() : null;
		return [`Position ${position} of ${livePosition()}`, entry?.author, at, entry?.interleaved && "Interleaved offline edits"].filter(Boolean).join(" · ");
	};
	// Built here, not returned as `h`'s thunk: the thunk builds once, so whichever effect first calls it
	// owns the slider's bindings, and when that effect (Activity's insert) runs again they die with it.
	return h(
		"div.history-slider",
		h("div.history-slider-caption", { "aria-live": "polite" }, describe),
		h("div.history-track",
			h("div.history-timeline", { style: track },
				h(For, { each: gaps }, (position) => h("span.history-gap", { style: () => located(position), title: "Time gap of 30 minutes or more" })),
				h(For, { each: interleaved }, (position) => h("span.history-interleaved", { style: () => located(position), title: "Interleaved offline edits" })),
				h(For, { each: markers }, ({ position, label, kind }) =>
					h("button.history-marker", { type: "button", "data-kind": kind, style: () => located(position), title: label, "aria-label": label, onClick: () => seek(position) })),
			),
			h("input.history-range", { type: "range", min: 0, max: () => livePosition(), step: 1, value: selectedPosition, disabled: () => !connected() || livePosition() <= 0, "aria-label": "Log position", "aria-valuetext": describe, onInput: (event) => seek(event.currentTarget.valueAsNumber) }),
		),
		h("div.history-legend", { "aria-label": "History track legend" },
			h(For, { each: authors }, (author) => h("span", h("i.history-swatch", { style: { background: authorColour(author) } }), author)),
			h(Show, { when: () => gaps().length }, () => h("span", "│ Time gap ≥30 min")),
			h(Show, { when: () => interleaved().length }, () => h("span", "▧ Interleaved offline edits")),
			h(Show, { when: () => markers().some(({ kind }) => kind === "branch") }, () => h("span", "◆ Branch point")),
			h(Show, { when: () => markers().some(({ kind }) => kind === "named") }, () => h("span", "● Named version")),
		),
		h(Show, { when: lookingBack }, () => h("div.history-notice", { role: "status" },
			() => historyPending() ? (connected() ? "Loading Log position…" : "Waiting for the Document to reconnect…") : blockedEdit() ? "Edit not applied. Restore or branch from here to make changes." : "Read-only history. Restore or branch from here to make changes.",
			h("button", { type: "button", onClick: goLive }, "Go live"),
		)),
		h(Show, { when: historyError }, () => h("div.history-error", { role: "status" }, historyError)),
		mount,
	)();
}
