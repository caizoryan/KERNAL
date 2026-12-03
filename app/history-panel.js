// The viewer's History slider, named versions, Branch navigation and confirmed Merge preview.

import h from "solid-js/h";
import { For, Show, createResource, createSignal } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { historyView, panelsView } from "../engine/view-state.js";
import { api } from "./ui/api.js";
import { el } from "./ui/el.js";

const heading = (text) => h("ui-dialog-title", text);
const action = (text, run, disabled) => h("button.tool", { type: "button", disabled, "on:click": run }, text);
const failure = (error) => toast({ title: error.message, type: "error" });

export function HistoryPanel({ id, store }) {
	const root = `/api/documents/${encodeURIComponent(id)}`;
	const [history, refreshHistory] = createResource(() => store.position() ?? 0, () => api(`${root}/history`).catch(failure));
	const [branches] = createResource(() => api(`${root}/branches`).catch(failure));
	const [dialog, setDialog] = createSignal(null);
	const [name, setName] = createSignal("");
	const position = () => store.view().historyPosition ?? store.position() ?? 0;
	const sliderPosition = () => Number.isInteger(position()) ? position() : store.position();
	const past = () => store.view().historyPosition !== null;
	const choose = (value) => store.updateView((view) => historyView(view, value === store.position() ? null : value));
	const [busy, setBusy] = createSignal(false);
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
	const openName = (kind) => { setName(""); setDialog({ kind }); };
	const restore = (node) => run(async () => {
		const result = await api(`${root}/history/restore`, { body: { position: position(), node } });
		store.updateView((view) => historyView(view, null));
		if (result.dropped.length) toast({ title: `Dropped fields: ${result.dropped.join(", ")}` });
	});
	const current = () => branches()?.branches?.find((branch) => branch.id === id);
	const preview = (direction) => run(async () => {
		const result = await api(`${root}/branches/merge`, { body: { direction } });
		setDialog({ kind: "merge", direction, ...result });
	});
	const confirm = run(async () => {
		const { kind, direction, token } = dialog();
		if (kind === "merge") {
			await api(`${root}/branches/merge`, { body: { direction, token } });
			toast({ title: "Changes merged" });
		} else if (kind === "branch") {
			const result = await api(`${root}/branches`, { body: { name: name(), position: position() } });
			location.href = `/d/${result.id}`;
		} else {
			await api(`${root}/history/bookmark`, { body: { name: name(), position: position() } });
			refreshHistory.refetch();
		}
		setDialog(null);
	});
	return el("aside.history-panel.card", { "aria-label": "Document History" },
		h("header", h("strong", "History"), action("Close", () => store.updateView((view) => panelsView(historyView(view, null), { history: false })))),
		h("input", { type: "range", min: 0, max: () => store.position() ?? 0, value: sliderPosition, "aria-label": "History position", "on:input": (event) => choose(Number(event.target.value)) }),
		h("div.history-actions",
			action("Live", () => store.updateView((view) => historyView(view, null)), () => !past()),
			action("Name version", () => openName("bookmark"), () => !store.canEditLive()),
			action("Branch from here", () => openName("branch")),
			action("Restore Document", restore(), () => !past() || !store.canEditLive()),
			action("Restore selected node", () => restore(store.view().selection.nodes[0])(), () => !past() || !store.canEditLive() || store.view().selection.nodes.length !== 1),
		),
		h("ui-timeline", h("ui-timeline-item", h("ui-timeline-title", action("Created", () => choose(0)))),
			h(For, { each: () => history()?.log ?? [] }, (entry, index) => el("ui-timeline-item", h("ui-timeline-title", action(entry.name, () => choose(index() + 1))),
				h("ui-timeline-time", new Date(entry.time).toLocaleString()))),
		),
		h(Show, { when: () => Object.keys(history()?.namedVersions ?? {}).length > 0 }, () => el("div.history-versions", h("strong", "Named versions"),
			h(For, { each: () => Object.entries(history()?.namedVersions ?? {}) }, ([id, version]) =>
				el("button.tool", { type: "button", "aria-pressed": () => position() === `version:${id}`, "on:click": () => choose(`version:${id}`) }, version.name)),

		)),
		h("div.history-branches", h("strong", "Branches"),
			h(For, { each: () => branches()?.branches ?? [] }, (branch) => el("a", { href: `/d/${branch.id}`, "aria-current": branch.id === id ? "page" : undefined }, branch.name)),
			h(Show, { when: () => current()?.parent }, () => el("div.history-actions", action("Merge into original", preview("merge")), action("Update from original", preview("update")))),
			h(Show, { when: () => current()?.parentUnavailable }, "Original Document unavailable"),
		),
		h("ui-dialog", { open: () => Boolean(dialog()), "on:openchange": (event) => { if (!event.detail.value && !busy()) setDialog(null); } },
			h("ui-dialog-content.history-dialog",
				() => dialog()?.kind === "merge" ? heading("Review merge") : heading(dialog()?.kind === "branch" ? "Create Branch" : "Name version"),
				h(Show, { when: () => dialog()?.kind === "merge", fallback: h("input", { "aria-label": "Name", value: name, "on:input": (event) => setName(event.target.value) }) },
					h("ul", h(For, { each: () => dialog()?.operations ?? [] }, (op) => el("li", `${op.type} ${op.path.join(" / ")}`))),
					h("ul", h(For, { each: () => dialog()?.conflicts ?? [] }, (conflict) => el("li", `Conflict at ${conflict.path.join(" / ")}: ${JSON.stringify(conflict.values)}`))),
				),
				action("Cancel", () => setDialog(null), busy),
				action("Confirm", confirm, () => busy() || (dialog()?.kind !== "merge" && !name().trim())),
			),
		),
	);
}

