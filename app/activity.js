// Recent edits: the latest Log entries with who made them, so agent edits stand out on the Board.
// Browser tabs author as "tab-…"; any other author is an agent. Sits above the Clock and folds down
// to its header; folded or not is remembered per browser.

import h from "solid-js/h";
import { For, Show, createSignal } from "solid-js";

const SHOWN = 8;
const FOLDED = "local-publisher/activity-folded";

const remembered = () => {
	try {
		return localStorage.getItem(FOLDED) === "true";
	} catch {
		return false;
	}
};

export const isAgent = (author) => !String(author).startsWith("tab-");

export function Activity({ recent, author }) {
	const shown = () => recent().slice(-SHOWN).reverse();
	const [folded, setFolded] = createSignal(remembered());
	const toggle = () => {
		setFolded(!folded());
		try {
			localStorage.setItem(FOLDED, String(folded()));
		} catch {}
	};
	return h(
		Show,
		{ when: () => shown().length > 0 },
		() =>
			h(
				"div.activity",
				{ classList: () => ({ folded: folded() }) },
				h("button.activity-toggle", { onClick: toggle, title: () => (folded() ? "Show recent edits" : "Hide recent edits") }, () => (folded() ? "log ▸" : "log ▾")),
				h(
					Show,
					{ when: () => !folded() },
					() =>
						h(
							"ol",
							h(For, { each: shown }, (entry) =>
								h(
									"li",
									{ classList: { agent: isAgent(entry.author), mine: entry.author === author } },
									h("span.activity-author", isAgent(entry.author) ? entry.author : entry.author === author ? "you" : "other tab"),
									" ",
									entry.name,
								),
							),
						),
				),
			),
	);
}
