// Recent edits: the latest Log entries with who made them, so agent edits stand out on the Board.
// Browser tabs author as "tab-…"; any other author is an agent.

import h from "solid-js/h";
import { For } from "solid-js";

const SHOWN = 8;

export const isAgent = (author) => !String(author).startsWith("tab-");

export function Activity({ recent, author }) {
	const shown = () => recent().slice(-SHOWN).reverse();
	return h(
		"ol.activity",
		h(For, { each: shown }, (entry) =>
			h(
				"li",
				{ classList: { agent: isAgent(entry.author), mine: entry.author === author } },
				h("span.activity-author", isAgent(entry.author) ? entry.author : entry.author === author ? "you" : "other tab"),
				" ",
				entry.name,
			),
		),
	);
}
