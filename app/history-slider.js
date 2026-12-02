import h from "solid-js/h";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { mountHistoryActions } from "./history-actions.js";
import { authorLabel } from "./author-label.js";
import { PAUSE, chunksOf, scrubber, snapPoints, stepSnap } from "./history-chunks.js";

const SHOWN_PER_CHUNK = 60;

function authorColour(author = "Unknown author") {
	let hash = 0;
	for (const letter of author) hash = (hash * 31 + letter.codePointAt(0)) >>> 0;
	return `hsl(${hash % 360} 62% 52%)`;
}

const clock = (time) => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function when({ start, end }) {
	if (!Number.isFinite(start)) return "Undated";
	const day = new Date(start).toLocaleDateString([], { month: "short", day: "numeric" });
	return start === end ? `${day} ${clock(start)}` : `${day} ${clock(start)}–${clock(end)}`;
}

// `author` is this tab's Viewer id and `username` the signed-in Account's, for naming log entries.
export function HistorySlider({ channel, documentId, author, username, readSchema }) {
	const { timeline, recent, livePosition, lookingBack, displayedPosition, historyPosition, historyPending, historyError, connected, blockedEdit, document, canEdit, view, seek, goLive, displayedHeads } = channel;
	const [markers, setMarkers] = createSignal([]);
	const selectedPosition = () => historyPosition() ?? livePosition();
	const getState = () => {
		const shown = document();
		const nodes = view()?.selection?.nodes?.filter((id) => Object.hasOwn(shown?.nodes ?? {}, id)) ?? [];
		return { documentId, position: displayedPosition(), heads: displayedHeads(), livePosition: livePosition(), document: shown, canEdit: canEdit(), selectedNode: nodes.length === 1 ? nodes[0] : null, pending: historyPending() };
	};
	const mount = globalThis.document.createElement("div");
	mount.className = "history-actions";
	const refresh = mountHistoryActions(mount, { getState, goLive, seek, setMarkers, readSchema });
	createEffect(() => {
		getState();
		refresh();
	});

	const chunks = createMemo(() => chunksOf(timeline()));
	const points = createMemo(() => snapPoints(chunks()));
	// One legend entry per label: every other tab reads "other tab", so only the first one's colour is shown.
	const authors = createMemo(() => {
		const byLabel = new Map();
		for (const { author: who = "Unknown author" } of timeline()) {
			const { label } = authorLabel(who, { viewer: author, username });
			if (!byLabel.has(label)) byLabel.set(label, who);
		}
		return [...byLabel].map(([label, who]) => ({ label, who }));
	});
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
	const pauses = createMemo(() => chunks().slice(0, -1).map(({ last }) => last));
	const interleaved = createMemo(() => timeline().flatMap(({ interleaved }, i) => (interleaved ? [i + 1] : [])));
	const describe = () => {
		if (!lookingBack()) return `Live · ${livePosition()}`;
		const position = selectedPosition();
		const entry = timeline()[position - 1];
		const at = entry?.time ? new Date(entry.time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : null;
		return [`${position} of ${livePosition()}`, at, entry?.interleaved && "Interleaved offline edits"].filter(Boolean).join(" · ");
	};

	// Pointer scrubbing: the range input keeps keyboard control and the value; the track takes the pointer.
	let trackElement;
	let scrub = null;
	const pointerX = (event) => event.clientX - trackElement.getBoundingClientRect().left - 8;
	const pressed = (event) => {
		if (event.button !== 0 || !connected() || livePosition() <= 0) return;
		event.preventDefault();
		trackElement.setPointerCapture(event.pointerId);
		trackElement.querySelector("input")?.focus();
		scrub = scrubber({ width: trackElement.getBoundingClientRect().width - 16, live: livePosition(), points: points() });
		seek(scrub.press(pointerX(event), event.timeStamp));
	};
	const moved = (event) => scrub && seek(scrub.move(pointerX(event), event.timeStamp));
	const released = () => { scrub = null; };
	const keyed = (event) => {
		if (event.key !== "PageUp" && event.key !== "PageDown") return;
		event.preventDefault();
		seek(stepSnap(points(), selectedPosition(), event.key === "PageDown" ? 1 : -1));
	};

	// The log: every Log entry, newest first, in chunks of work that fold. The newest chunk starts open.
	const [opened, setOpened] = createSignal(new Map());
	const [more, setMore] = createSignal(new Set());
	const newestFirst = createMemo(() => chunks().slice().reverse());
	const isOpen = (chunk) => opened().get(chunk.first) ?? chunk === chunks().at(-1);
	const toggle = (chunk) => setOpened(new Map(opened()).set(chunk.first, !isOpen(chunk)));
	const names = createMemo(() => new Map(recent().map(({ position, name }) => [position, name])));
	const nameAt = (position) => timeline()[position - 1]?.name ?? names().get(position) ?? "Edit";
	const markersAt = createMemo(() => {
		const at = new Map();
		for (const marker of markers()) at.set(marker.position, [...(at.get(marker.position) ?? []), marker]);
		return at;
	});
	const holds = (chunk) => selectedPosition() >= chunk.first - (chunk.first === 1 ? 1 : 0) && selectedPosition() <= chunk.last;
	const markerRow = ({ position, label, kind }) =>
		h("li.history-log-marker", { "data-kind": kind },
			h("button", { type: "button", onClick: () => seek(position), title: `Go to Log position ${position}` },
				h("span.history-log-glyph", { "aria-hidden": "true" }, kind === "named" ? "●" : "╱"),
				kind === "branch" ? "Branched here" : label,
			),
		);
	const entryRow = (position) => {
		const entry = () => timeline()[position - 1];
		const who = () => authorLabel(entry()?.author, { viewer: author, username });
		return [
			...(markersAt().get(position) ?? []).map(markerRow),
			h("li.history-log-entry", { classList: () => ({ current: position === selectedPosition(), ahead: lookingBack() && position > selectedPosition(), agent: who().agent }) },
				h("button", { type: "button", onClick: () => seek(position), title: () => (entry()?.time ? new Date(entry().time).toLocaleString() : "") },
					h("span.history-log-author", () => who().label), " ", () => nameAt(position),
					h("span.history-log-position", position),
				),
			),
		];
	};
	const chunkRow = (chunk) => {
		const positions = () => {
			const all = [];
			for (let p = chunk.last; p >= chunk.first; p--) all.push(p);
			return more().has(chunk.first) ? all : all.slice(0, SHOWN_PER_CHUNK);
		};
		const size = chunk.last - chunk.first + 1;
		return h("li.history-chunk", { classList: () => ({ open: isOpen(chunk), holds: holds(chunk) }) },
			h("button.history-chunk-head", { type: "button", "aria-expanded": () => String(isOpen(chunk)), onClick: () => toggle(chunk) },
				h("span.history-chevron", { "aria-hidden": "true" }),
				h("span.history-chunk-when", when(chunk)),
				h("span.history-chunk-authors", ...chunk.authors.map((who) => h("i.history-swatch", { style: { background: authorColour(who) }, title: authorLabel(who, { viewer: author, username }).label }))),
				h("span.history-chunk-size", `${size}`),
			),
			h(Show, { when: () => isOpen(chunk) }, () =>
				h("ol.history-chunk-entries",
					h(For, { each: positions }, entryRow),
					h(Show, { when: () => size > SHOWN_PER_CHUNK && !more().has(chunk.first) }, () =>
						h("li.history-log-more", h("button", { type: "button", onClick: () => setMore(new Set(more()).add(chunk.first)) }, `Show ${size - SHOWN_PER_CHUNK} more`))),
					...(chunk.first === 1 ? [h(For, { each: () => markersAt().get(0) ?? [] }, markerRow)] : []),
				)),
		);
	};

	// Built here, not returned as `h`'s thunk: the thunk builds once, so whichever effect first calls it
	// owns the slider's bindings, and when that effect (Activity's insert) runs again they die with it.
	return h(
		"div.history-slider",
		h("div.history-slider-caption", { "aria-live": "polite" }, describe),
		h("div.history-track", { ref: (el) => (trackElement = el), onPointerDown: pressed, onPointerMove: moved, onPointerUp: released, onPointerCancel: released },
			h("div.history-timeline", { style: track },
				h(For, { each: pauses }, (position) => h("span.history-gap", { style: () => located(position), title: `Pause of ${PAUSE / 60000} minutes or more` })),
				h(For, { each: interleaved }, (position) => h("span.history-interleaved", { style: () => located(position), title: "Interleaved offline edits" })),
				h(For, { each: markers }, ({ position, label, kind }) =>
					h("button.history-marker", { type: "button", "data-kind": kind, style: () => located(position), title: label, "aria-label": label, onPointerDown: (event) => event.stopPropagation(), onClick: () => seek(position) })),
			),
			h("input.history-range", { type: "range", min: 0, max: () => livePosition(), step: 1, value: selectedPosition, disabled: () => !connected() || livePosition() <= 0, "aria-label": "Log position", "aria-valuetext": describe, onInput: (event) => seek(event.currentTarget.valueAsNumber), onKeyDown: keyed }),
		),
		h("div.history-legend", { "aria-label": "History track legend" },
			h(For, { each: authors }, ({ label, who }) => h("span", h("i.history-swatch", { style: { background: authorColour(who) } }), label)),
		),
		h(Show, { when: lookingBack }, () => h("div.history-notice", { role: "status" },
			() => historyPending() ? (connected() ? "Loading Log position…" : "Waiting for the Document to reconnect…") : blockedEdit() ? "Edit not applied. Restore or branch from here to make changes." : "Read-only history. Restore or branch from here to make changes.",
			h("button", { type: "button", onClick: goLive }, "Go live"),
		)),
		h(Show, { when: historyError }, () => h("div.history-error", { role: "status" }, historyError)),
		mount,
		h("ol.history-log", { "aria-label": "Log" }, h(For, { each: newestFirst }, chunkRow)),
	)();
}
