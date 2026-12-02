// The History panel: a title that folds it, over the History slider and log (app/history-slider.js).
// Without a slider it lists the latest Log entries with who made them, so agent edits stand out.
// Browser tabs author as "tab-…"; any other author is an agent. Sits above the Clock and folds down
// to its header; folded or not is remembered per browser. A dot in the header shows whether the
// websocket is connected (green) or not (red).

import h from "solid-js/h";
import { For, Show, createEffect, createSignal } from "solid-js";
import { authorLabel } from "./author-label.js";

const SHOWN = 8;
const FOLDED = "local-publisher/activity-folded";

const remembered = () => {
	try {
		return localStorage.getItem(FOLDED) === "true";
	} catch {
		return false;
	}
};

// `username`: the signed-in Account's, when there are accounts (the cloud); authors are then usernames.
export function Activity({ recent, connected, refused = () => false, author, username, history, lookingBack }) {
	const shown = () => recent().slice(-SHOWN).reverse();
	const [folded, setFolded] = createSignal(remembered());
	createEffect(() => { if (lookingBack()) setFolded(false); });
	const toggle = () => {
		setFolded(!folded());
		try {
			localStorage.setItem(FOLDED, String(folded()));
		} catch {}
	};
	return h(
		Show,
		{ when: () => Boolean(history) || shown().length > 0 },
		() =>
			h(
				"div.activity",
				{ classList: () => ({ folded: folded() }) },
				h(
					"button.activity-toggle",
					{ onClick: toggle, "aria-expanded": () => String(!folded()), title: () => (folded() ? "Show History" : "Hide History") },
					h("span.history-chevron", { "aria-hidden": "true" }),
					"History",
					h("span.activity-connection", { classList: () => ({ connected: connected() }), title: () => (connected() ? "Connected" : refused() ? "Disconnected: this Document is gone, or you no longer have access to it" : "Disconnected") }),
				),
				h("div", { hidden: folded }, history),
				h(
					Show,
					{ when: () => !history && !folded() && shown().length > 0 },
					() =>
						h(
							"ol",
							h(For, { each: shown }, (entry) =>
								(({ label, agent, mine }) =>
									h("li", { classList: { agent, mine } }, h("span.activity-author", label), " ", entry.name))(
									authorLabel(entry.author, { viewer: author, username }),
								),
							),
						),
				),
			),
	);
}
