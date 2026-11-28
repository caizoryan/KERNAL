// text's Display: the first few characters of its text, in its font, weight and colour, at a fixed
// size whatever the mark's real size (see ../preview/helpers.js), on the opposite of its colour.
import h from "solid-js/h";
import { SIZE, inverse, paint, received, solid } from "../preview/helpers.js";

const SHOWN = 12; // characters shown before the ellipsis

export function TextPreviewDisplay({ data, result }) {
	const text = () => {
		const full = String(received(result, data, "text") ?? "").replace(/\s+/g, " ").trim();
		return full.length > SHOWN ? `${full.slice(0, SHOWN)}…` : full;
	};
	const el = h("div.preview.text-preview", {
		style: () => ({
			"font-family": received(result, data, "fontFamily") || "sans-serif",
			"font-weight": received(result, data, "weight") ?? undefined,
			color: paint(received(result, data, "fill")) === "none" ? "transparent" : solid(received(result, data, "fill")),
			background: inverse(solid(received(result, data, "fill"))) ?? undefined,
			"font-size": `${SIZE / 2}px`,
		}),
	}, text)();
	return el;
}
