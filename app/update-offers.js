// Offers to update outdated pinned Core components on an editable Document (v1's update prompt).
import h from "solid-js/h";
import { createMemo, createSignal, For, Show } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { api } from "./ui/api.js";
import { el } from "./ui/el.js";

export function outdatedCore(held = {}, core = {}) {
	return Object.entries(held ?? {})
		.filter(([name, version]) => Object.hasOwn(core ?? {}, name) && core[name]?.version && version !== core[name].version)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([component, from]) => ({ component, from, to: core[component].version }));
}

export function UpdateOffers({ id, store, core }) {
	const [dismissed, setDismissed] = createSignal([]);
	const [busy, setBusy] = createSignal(false);
	const offers = createMemo(() => {
		if (!id || !store.canEdit()) return [];
		return outdatedCore(store.document()?.components, core).filter((offer) => !dismissed().includes(offer.component));
	});
	const apply = async (list) => {
		if (busy() || !list.length) return;
		setBusy(true);
		try {
			for (const offer of list) {
				await api(`/api/documents/${encodeURIComponent(id)}/components`, { body: { name: offer.component, version: offer.to } });
			}
			setDismissed((prev) => [...new Set([...prev, ...list.map((offer) => offer.component)])]);
			toast({ title: list.length === 1 ? `Updated ${list[0].component}` : `Updated ${list.length} components` });
		} catch (error) {
			toast({ title: error.message, type: "error" });
		} finally {
			setBusy(false);
		}
	};
	return el(Show, { when: () => offers().length > 0 }, () =>
		el(
			"ul.update-offers",
			{ "aria-label": "Component updates" },
			h(For, { each: offers }, (offer) =>
				el(
					"li",
					h("span", `${offer.component} has a newer version.`),
					h("button.tool", { type: "button", disabled: busy, "on:click": () => apply([offer]) }, "Update"),
					h("button.tool", { type: "button", disabled: busy, "on:click": () => setDismissed([...dismissed(), offer.component]) }, "Not now"),
				),
			),
			h(Show, { when: () => offers().length > 1 }, () =>
				el(
					"li.update-offers-all",
					h("button.tool", { type: "button", disabled: busy, "on:click": () => apply(offers()) }, () => `Update all (${offers().length})`),
				),
			),
		),
	);
}
