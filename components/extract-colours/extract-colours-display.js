// Extract colours' Display: the colours it found, commonest first, as a strip of swatches with
// their hex codes; a note while there is no image or it is still loading.
import h from "solid-js/h";
import { For, Show } from "solid-js";

export function ExtractColoursDisplay({ data, result }) {
	const colours = () => result()?.outputs?.colours ?? [];
	const pending = () => (result()?.inputs?.src || result()?.wired?.includes("marks") ? "loading…" : "no image");
	return h(
		"div.extract-colours",
		h(Show, { when: () => colours().length, fallback: h("div.extract-colours-empty", pending) }, () => [
			h("div.extract-colours-strip", h(For, { each: colours }, (colour) => h("span", { title: colour, style: { background: colour } }))),
			h("ol.extract-colours-list", h(For, { each: colours }, (colour) => h("li", h("span.extract-colours-chip", { style: { background: colour } }), colour))),
		])
	)();
}
