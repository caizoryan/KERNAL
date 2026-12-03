// The viewer's History panel (ported from v1 Activity + HistorySlider + HistoryActions): a collapsible
// card above the Clock with a connection dot, author-banded scrubber, expandable chunked Log, Named
// versions, Branch tree navigation, Merge preview, and Document / node restore.
import h from "solid-js/h";
import { createEffect, createMemo, createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { historyView, panelsView } from "../engine/view-state.js";
import { PAUSE, chunksOf, scrubber, snapPoints, stepSnap } from "./history-chunks.js";
import { api } from "./ui/api.js";
import { el } from "./ui/el.js";

export { chunksOf };

const SHOWN_PER_CHUNK = 60;
const failure = (error) => toast({ title: error.message, type: "error" });
const headsKey = (heads) => [...(heads ?? [])].sort().join(",");
const formatClock = (time) => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function authorColour(author = "Unknown author") {
	let hash = 0;
	for (const letter of String(author)) hash = (hash * 31 + letter.codePointAt(0)) >>> 0;
	return `hsl(${hash % 360} 62% 52%)`;
}

function when({ start, end }) {
	if (!Number.isFinite(start)) return "Undated";
	const day = new Date(start).toLocaleDateString([], { month: "short", day: "numeric" });
	return start === end ? `${day} ${formatClock(start)}` : `${day} ${formatClock(start)}–${formatClock(end)}`;
}

export function authorLabel(author, { viewer, username } = {}) {
	if (!author) return { label: "unknown", agent: false, mine: false };
	if (String(author).startsWith("tab-")) {
		const mine = author === viewer;
		return { label: mine ? "you" : "other tab", agent: false, mine };
	}
	if (username) return { label: author, agent: false, mine: author === username };
	return { label: author, agent: true, mine: false };
}

function treeOf(rows = []) {
	const byId = new Map(rows.map((row) => [row.id, { row, children: [] }]));
	const roots = [];
	for (const branch of byId.values()) {
		const parent = byId.get(branch.row.parent);
		if (parent) parent.children.push(branch);
		else roots.push(branch);
	}
	return roots;
}

export function HistoryPanel({ id, store, account }) {
	const root = `/api/documents/${encodeURIComponent(id)}`;
	const [history, refreshHistory] = createResource(() => store.position() ?? 0, () => api(`${root}/history`).catch(failure));
	const [branches, refreshBranches] = createResource(() => api(`${root}/branches`).catch(failure));
	const [dialog, setDialog] = createSignal(null);
	const [name, setName] = createSignal("");
	const [notice, setNotice] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const [opened, setOpened] = createSignal(new Map());
	const [more, setMore] = createSignal(new Set());

	const livePosition = () => store.position() ?? 0;
	const rawPosition = createMemo(() => store.view().historyPosition);
	const past = () => rawPosition() !== null;
	const historyPanelOpen = createMemo(() => Boolean(store.view().panels.history));
	const open = () => historyPanelOpen() || past();
	const seek = (value) => store.updateView((view) => historyView(view, value === livePosition() ? null : value));
	const goLive = () => store.updateView((view) => historyView(view, null));
	const toggleFold = () => store.updateView((view) => panelsView(past() ? historyView(view, null) : view, { history: !open() }));

	const timeline = () => history()?.log ?? [];
	const namedEntries = () => Object.entries(history()?.namedVersions ?? {});
	const versionPositions = createMemo(() => {
		const byHeads = new Map();
		timeline().forEach((entry, i) => {
			if (Array.isArray(entry.heads)) byHeads.set(headsKey(entry.heads), i + 1);
		});
		const map = new Map();
		for (const [vid, version] of namedEntries()) {
			const pos = byHeads.get(headsKey(version.heads));
			if (pos !== undefined) map.set(vid, pos);
			else if (timeline().length === 0) map.set(vid, 0);
		}
		return map;
	});
	const markers = createMemo(() =>
		namedEntries()
			.map(([vid, version]) => ({ vid, position: versionPositions().get(vid), label: version.name, kind: "named" }))
			.filter((marker) => marker.position !== undefined),
	);
	const markersAt = createMemo(() => {
		const at = new Map();
		for (const marker of markers()) at.set(marker.position, [...(at.get(marker.position) ?? []), marker]);
		return at;
	});

	const position = () => rawPosition() ?? livePosition();
	const selectedPosition = () => {
		const cur = position();
		if (Number.isInteger(cur)) return cur;
		if (typeof cur === "string" && cur.startsWith("version:")) return versionPositions().get(cur.slice("version:".length)) ?? livePosition();
		return livePosition();
	};
	const canActAtPosition = () => {
		const cur = rawPosition();
		return cur !== null || Number.isInteger(livePosition());
	};

	const chunks = createMemo(() => chunksOf(timeline()));
	const newestFirst = createMemo(() => chunks().slice().reverse());
	const points = createMemo(() => snapPoints(chunks()));
	const pauses = createMemo(() => chunks().slice(0, -1).map(({ last }) => last));
	const authors = createMemo(() => {
		const byLabel = new Map();
		for (const { author: who = "Unknown author" } of timeline()) {
			const { label } = authorLabel(who, { viewer: store.viewerId, username: account?.name });
			if (!byLabel.has(label)) byLabel.set(label, who);
		}
		return [...byLabel].map(([label, who]) => ({ label, who }));
	});
	const trackStyle = createMemo(() => {
		const entries = timeline();
		if (!entries.length) return {};
		let from = 0;
		const bands = [];
		for (let to = 1; to <= entries.length; to++) {
			if (to < entries.length && entries[to].author === entries[from].author) continue;
			bands.push(`${authorColour(entries[from].author)} ${(100 * from) / entries.length}% ${(100 * to) / entries.length}%`);
			from = to;
		}
		return { background: `linear-gradient(to right, ${bands.join(", ")}${bands.length === 1 ? `, ${authorColour(entries[0].author)}` : ""})` };
	});
	const located = (pos) => ({ left: `${(100 * pos) / Math.max(1, livePosition())}%` });

	const describe = () => {
		if (!past()) return `Live · ${livePosition()}`;
		const cur = rawPosition();
		if (typeof cur === "string" && cur.startsWith("version:")) {
			const vid = cur.slice("version:".length);
			const version = history()?.namedVersions?.[vid];
			const mapped = versionPositions().get(vid);
			return [version?.name ?? "Named version", mapped !== undefined ? `${mapped} of ${livePosition()}` : null].filter(Boolean).join(" · ");
		}
		const pos = selectedPosition();
		const entry = timeline()[pos - 1];
		const at = entry?.time ? new Date(entry.time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : null;
		return [`${pos} of ${livePosition()}`, at].filter(Boolean).join(" · ");
	};

	// Pointer scrubbing: range input keeps keyboard navigation; the track takes pointer drags.
	let trackElement;
	let scrub = null;
	const pointerX = (event) => event.clientX - trackElement.getBoundingClientRect().left - 8;
	const pressed = (event) => {
		if (event.button !== 0 || !store.connected() || livePosition() <= 0) return;
		event.preventDefault();
		event.stopPropagation();
		try {
			trackElement.setPointerCapture(event.pointerId);
		} catch {}
		trackElement.querySelector("input")?.focus();
		scrub = scrubber({ width: trackElement.getBoundingClientRect().width - 16, live: livePosition(), points: points() });
		seek(scrub.press(pointerX(event), event.timeStamp));
	};
	const moved = (event) => scrub && seek(scrub.move(pointerX(event), event.timeStamp));
	const released = () => {
		scrub = null;
	};
	const keyed = (event) => {
		if (event.key !== "PageUp" && event.key !== "PageDown") return;
		event.preventDefault();
		seek(stepSnap(points(), selectedPosition(), event.key === "PageDown" ? 1 : -1));
	};

	onMount(() => {
		const onKey = (event) => {
			if (!open() || dialog() || event.target?.closest?.("input, textarea, select, [contenteditable]")) return;
			const cur = selectedPosition();
			const max = livePosition();
			if (event.key === "ArrowLeft") {
				event.preventDefault();
				seek(Math.max(0, cur - 1));
			} else if (event.key === "ArrowRight") {
				event.preventDefault();
				seek(Math.min(max, cur + 1));
			} else if (event.key === "PageUp") {
				event.preventDefault();
				seek(stepSnap(points(), cur, -1));
			} else if (event.key === "PageDown") {
				event.preventDefault();
				seek(stepSnap(points(), cur, 1));
			}
		};
		globalThis.document.addEventListener("keydown", onKey);
		onCleanup(() => globalThis.document.removeEventListener("keydown", onKey));
	});

	const run = (operation) => async () => {
		if (busy()) return;
		setBusy(true);
		try {
			await operation();
		} catch (error) {
			failure(error);
		} finally {
			setBusy(false);
		}
	};

	const selectedNode = () => {
		const nodes = store.view().selection.nodes;
		return nodes.length === 1 ? nodes[0] : null;
	};
	const currentBranch = () => branches()?.branches?.find((branch) => branch.id === id);
	const parentBranch = () => branches()?.branches?.find((branch) => branch.id === currentBranch()?.parent);
	const branchTree = createMemo(() => treeOf(branches()?.branches ?? []));

	const openDialog = (kind, extra = {}) => {
		setName("");
		if (kind === "branches") refreshBranches.refetch();
		if (kind === "versions") refreshHistory.refetch();
		setDialog({ kind, ...extra });
	};

	const restore = (node) =>
		run(async () => {
			const result = await api(`${root}/history/restore`, { body: { position: position(), ...(node != null && { node }) } });
			goLive();
			setDialog(null);
			const targetLabel = node == null ? "the whole Document" : `node “${node}”`;
			setNotice(`Restored ${targetLabel}.${result.dropped?.length ? ` Dropped fields: ${result.dropped.join(", ")}.` : ""}`);
			if (result.dropped?.length) toast({ title: `Dropped fields: ${result.dropped.join(", ")}` });
		})();

	const createBranch = run(async () => {
		const trimmed = name().trim();
		if (!trimmed) return;
		const result = await api(`${root}/branches`, { body: { name: trimmed, position: position() } });
		location.assign(`/d/${encodeURIComponent(result.id)}`);
	});

	const createNamedVersion = run(async () => {
		const trimmed = name().trim();
		if (!trimmed) return;
		await api(`${root}/history/bookmark`, { body: { name: trimmed, position: position() } });
		setName("");
		refreshHistory.refetch();
	});

	const previewMerge = (direction) =>
		run(async () => {
			const result = await api(`${root}/branches/merge`, { body: { direction } });
			setDialog({ kind: "merge", direction, ...result });
		})();

	const acceptMerge = run(async () => {
		const { direction, token } = dialog();
		await api(`${root}/branches/merge`, { body: { direction, token } });
		if (direction === "update") goLive();
		setDialog(null);
		setNotice(direction === "merge" ? "Merged into original." : "Updated from original.");
		toast({ title: direction === "merge" ? "Merged into original" : "Updated from original" });
	});

	let nameInput;
	createEffect(() => {
		if (dialog()?.focus) queueMicrotask(() => nameInput?.focus());
	});

	const isChunkOpen = (chunk) => opened().get(chunk.first) ?? chunk === chunks().at(-1);
	const toggleChunk = (chunk) => setOpened(new Map(opened()).set(chunk.first, !isChunkOpen(chunk)));
	const holds = (chunk) => selectedPosition() >= chunk.first - (chunk.first === 1 ? 1 : 0) && selectedPosition() <= chunk.last;

	const pill = () =>
		h(
			"span.history-position",
			{ title: () => `Log position ${selectedPosition()}` },
			() => String(selectedPosition()),
		);

	const markerRow = (marker) =>
		el(
			"li.history-log-marker",
			{ "data-kind": marker.kind },
			h(
				"button",
				{ type: "button", title: `Go to ${marker.label}`, "on:click": () => seek(`version:${marker.vid}`) },
				h("span.history-log-glyph", { "aria-hidden": "true" }, "●"),
				marker.label,
			),
		);

	const entryRow = (pos) => {
		const entry = () => timeline()[pos - 1];
		const who = () => authorLabel(entry()?.author, { viewer: store.viewerId, username: account?.name });
		return [
			...(markersAt().get(pos) ?? []).map(markerRow),
			el(
				"li.history-log-entry",
				{ classList: () => ({ current: pos === selectedPosition(), ahead: past() && pos > selectedPosition(), agent: who().agent }) },
				h(
					"button",
					{ type: "button", title: () => (entry()?.time ? new Date(entry().time).toLocaleString() : ""), "on:click": () => seek(pos) },
					h("span.history-log-author", () => who().label),
					" ",
					() => entry()?.name ?? "Edit",
					h("span.history-log-position", pos),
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
		return el(
			"li.history-chunk",
			{ classList: () => ({ open: isChunkOpen(chunk), holds: holds(chunk) }) },
			h(
				"button.history-chunk-head",
				{ type: "button", "aria-expanded": () => String(isChunkOpen(chunk)), "on:click": () => toggleChunk(chunk) },
				h("span.history-chevron", { "aria-hidden": "true" }),
				h("span.history-chunk-when", when(chunk)),
				h(
					"span.history-chunk-authors",
					...chunk.authors.map((who) => h("i.history-swatch", { style: { background: authorColour(who) }, title: authorLabel(who, { viewer: store.viewerId, username: account?.name }).label })),
				),
				h("span.history-chunk-size", `${size}`),
			),
			h(Show, { when: () => isChunkOpen(chunk) }, () =>
				el(
					"ol.history-chunk-entries",
					h(For, { each: positions }, entryRow),
					h(Show, { when: () => size > SHOWN_PER_CHUNK && !more().has(chunk.first) }, () =>
						el("li.history-log-more", h("button", { type: "button", "on:click": () => setMore(new Set(more()).add(chunk.first)) }, `Show ${size - SHOWN_PER_CHUNK} more`)),
					),
					...(chunk.first === 1 ? [h(For, { each: () => markersAt().get(0) ?? [] }, markerRow)] : []),
				),
			),
		);
	};

	const renderBranchNode = ({ row, children }) =>
		el(
			"li",
			h(
				"div.history-tree-row",
				row.id === id ? h("strong", { "aria-current": "page" }, row.name) : h("a", { href: `/d/${encodeURIComponent(row.id)}` }, row.name),
				row.parentUnavailable ? h("small", "Original unavailable (deleted or not shared)") : null,
			),
			children.length ? h("ul", ...children.map(renderBranchNode)) : null,
		);

	const dialogTitle = () => {
		const kind = dialog()?.kind;
		if (kind === "branches") return "Branches";
		if (kind === "versions") return "Named versions";
		if (kind === "restore") return dialog().node == null ? "Restore Document" : "Restore node";
		if (kind === "merge") return dialog().direction === "merge" ? "Merge into original" : "Update from original";
		return "";
	};

	const stopKeys = (event) => event.stopPropagation();

	return el(
		"aside.activity",
		{ classList: () => ({ folded: !open() }), "aria-label": "Document History" },
		h(
			"button.activity-toggle",
			{
				type: "button",
				"aria-expanded": () => String(open()),
				title: () => (open() ? "Hide History" : "Show History"),
				"on:click": toggleFold,
			},
			h("span.history-chevron", { "aria-hidden": "true" }),
			"History",
			h("span.activity-connection", {
				classList: () => ({ connected: store.connected() }),
				title: () => (store.connected() ? "Connected" : store.refused() ? "Disconnected: this Document is gone, or you no longer have access to it" : "Disconnected"),
			}),
		),
		h(
			"div.history-body",
			{ hidden: () => !open() },
			h(
				"div.history-slider",
				h("div.history-slider-caption", { "aria-live": "polite" }, describe),
				h(
					"div.history-track",
					{
						ref: (node) => (trackElement = node),
						"on:pointerdown": pressed,
						"on:pointermove": moved,
						"on:pointerup": released,
						"on:pointercancel": released,
					},
					h(
						"div.history-timeline",
						{ style: trackStyle },
						h(For, { each: pauses }, (pos) => el("span.history-gap", { style: () => located(pos), title: `Pause of ${PAUSE / 60000} minutes or more` })),
						h(For, { each: markers }, (marker) =>
							el("button.history-marker", {
								type: "button",
								"data-kind": marker.kind,
								style: () => located(marker.position),
								title: marker.label,
								"aria-label": marker.label,
								"on:pointerdown": (event) => event.stopPropagation(),
								"on:click": () => seek(`version:${marker.vid}`),
							}),
						),
					),
					h("input.history-range", {
						type: "range",
						min: 0,
						max: livePosition,
						step: 1,
						value: selectedPosition,
						disabled: () => !store.connected() || livePosition() <= 0,
						"aria-label": "Log position",
						"on:input": (event) => seek(event.currentTarget.valueAsNumber),
						"on:keydown": keyed,
					}),
				),
				h(
					"div.history-legend",
					{ "aria-label": "History track legend" },
					h(For, { each: authors }, ({ label, who }) => el("span", h("i.history-swatch", { style: { background: authorColour(who) } }), label)),
				),
				h(Show, { when: past }, () =>
					el(
						"div.history-notice",
						{ role: "status" },
						"Read-only history. Restore or branch from here to make changes.",
						h("button.tool", { type: "button", "on:click": goLive }, "Go live"),
					),
				),
				h(
					"div.history-actions",
					h(
						"div.history-action-buttons",
						h("button.tool", { type: "button", disabled: busy, "on:click": () => openDialog("branches") }, "Branches"),
						h("button.tool", { type: "button", disabled: busy, "on:click": () => openDialog("versions") }, "Named versions"),
						h(Show, { when: () => past() && store.canEditLive() }, () =>
							el("button.tool", { type: "button", disabled: () => busy() || !canActAtPosition(), "on:click": () => openDialog("restore", { node: null }) }, "Restore Document"),
						),
						h(Show, { when: () => past() && store.canEditLive() && selectedNode() !== null }, () =>
							el("button.tool", { type: "button", disabled: () => busy() || !canActAtPosition(), title: () => `Restore node ${selectedNode()}`, "on:click": () => openDialog("restore", { node: selectedNode() }) }, "Restore node"),
						),
						h(Show, { when: past }, () =>
							el("button.tool", { type: "button", disabled: () => busy() || !canActAtPosition(), "on:click": () => openDialog("branches", { focus: true }) }, "Branch from here"),
						),
					),
					h(Show, { when: notice }, () => el("p.history-action-status", { role: "status" }, notice)),
				),
				h("ol.history-log", { "aria-label": "Log" }, h(For, { each: newestFirst }, chunkRow)),
			),
		),
		h(
			"ui-dialog",
			{
				open: () => Boolean(dialog()),
				"on:openchange": (event) => {
					if (!event.detail.value && !busy()) setDialog(null);
				},
			},
			h(
				"ui-dialog-content.history-action-dialog",
				{ "on:keydown": stopKeys, "on:copy": stopKeys, "on:paste": stopKeys },
				h("div.history-dialog-head", h("ui-dialog-title", dialogTitle), h("button.tool", { type: "button", disabled: busy, "on:click": () => setDialog(null) }, "Close")),
				h(
					"div.history-action-body",
					h(Show, { when: () => dialog()?.kind === "branches" }, () =>
						el(
							"div.history-dialog-section",
							() => (branchTree().length ? h("ul.history-tree", ...branchTree().map(renderBranchNode)) : h("p", branches.loading ? "Loading Branches…" : "No Branches to show.")),
							h(Show, { when: parentBranch }, () => el("p", () => `Original: ${parentBranch().name}`)),
							h(Show, { when: () => currentBranch()?.parentUnavailable }, () => el("p", "Original Document unavailable (deleted or not shared).")),
							h(Show, { when: () => Boolean(currentBranch()?.parent) && !currentBranch()?.parentUnavailable }, () =>
								el(
									"div.history-action-buttons",
									h(Show, { when: () => parentBranch()?.role && parentBranch().role !== "view" }, () =>
										el("button.tool", { type: "button", disabled: busy, "on:click": () => previewMerge("merge") }, "Merge into original"),
									),
									h(Show, { when: store.canEditLive }, () =>
										el("button.tool", { type: "button", disabled: busy, "on:click": () => previewMerge("update") }, "Update from original"),
									),
								),
							),
							h(
								"form.history-action-form",
								{
									"on:submit": (event) => {
										event.preventDefault();
										createBranch();
									},
								},
								h("input", {
									ref: (node) => (nameInput = node),
									placeholder: "Branch name",
									"aria-label": "Branch name",
									value: name,
									"on:input": (event) => setName(event.target.value),
								}),
								pill(),
								h("button.tool", { type: "submit", disabled: () => busy() || !name().trim() || !canActAtPosition() }, "Create Branch"),
							),
						),
					),
					h(Show, { when: () => dialog()?.kind === "versions" }, () =>
						el(
							"div.history-dialog-section",
							() =>
								namedEntries().length
									? h(
											"ul.history-action-names",
											...namedEntries().map(([vid, version]) =>
												h(
													"li",
													h(
														"button.tool.history-name",
														{
															type: "button",
															disabled: busy,
															"aria-pressed": () => rawPosition() === `version:${vid}`,
															"on:click": () => {
																seek(`version:${vid}`);
																setDialog(null);
															},
														},
														version.name,
													),
													h("span.history-position", String(versionPositions().get(vid) ?? "★")),
												),
											),
										)
									: h("p", "No named versions yet."),
							h(Show, { when: store.canEditLive }, () =>
								el(
									"form.history-action-form",
									{
										"on:submit": (event) => {
											event.preventDefault();
											createNamedVersion();
										},
									},
									h("input", {
										placeholder: "Version name",
										"aria-label": "Version name",
										value: name,
										"on:input": (event) => setName(event.target.value),
									}),
									pill(),
									h("button.tool", { type: "submit", disabled: () => busy() || !name().trim() || !canActAtPosition() }, "Name this version"),
								),
							),
						),
					),
					h(Show, { when: () => dialog()?.kind === "restore" }, () =>
						el(
							"div.history-dialog-section",
							h("p", () => {
								const target = dialog()?.node == null ? "the whole Document" : `node “${dialog().node}”`;
								return `Restore ${target} from Log position ${selectedPosition()}? This makes one new Transaction you can undo.`;
							}),
							h(
								"div.history-action-buttons",
								h("button.tool", { type: "button", disabled: busy, "on:click": () => restore(dialog()?.node ?? null) }, "Restore"),
								h("button.tool", { type: "button", disabled: busy, "on:click": () => setDialog(null) }, "Cancel"),
							),
						),
					),
					h(Show, { when: () => dialog()?.kind === "merge" }, () =>
						el(
							"div.history-dialog-section",
							h("h3", () => `Changes to the target Document (${dialog()?.operations?.length ?? 0})`),
							() =>
								dialog()?.operations?.length
									? h("ul", ...(dialog()?.operations ?? []).map((op) => h("li", `${op.type} ${op.path.join(" / ")}`)))
									: h("p", "No visible changes to the target Document."),
							h("h3", () => `Fields changed on both sides (${dialog()?.conflicts?.length ?? 0})`),
							() =>
								dialog()?.conflicts?.length
									? h("ul", ...(dialog()?.conflicts ?? []).map((conflict) => h("li", `Conflict at ${conflict.path.join(" / ")}: ${JSON.stringify(conflict.values)}`)))
									: h("p", "No conflicts."),
							h(
								"div.history-action-buttons",
								h("button.tool", { type: "button", disabled: busy, "on:click": acceptMerge }, "Accept"),
								h("button.tool", { type: "button", disabled: busy, "on:click": () => openDialog("branches") }, "Back to Branches"),
							),
						),
					),
				),
			),
		),
	);
}
