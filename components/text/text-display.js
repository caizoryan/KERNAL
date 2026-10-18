// text's Display: a fixed-size preview of its look (see ../preview/helpers.js).
import h from "solid-js/h";
import { SIZE, paint, received } from "../preview/helpers.js";

export function TextPreviewDisplay({ data, result }) {
	const el = h("div.preview", {
		style: () => ({
			"font-family": received(result, data, "fontFamily") || "sans-serif",
			color: paint(received(result, data, "fill")) === "none" ? "transparent" : received(result, data, "fill"),
			"font-size": `${SIZE / 2}px`,
		}),
	}, "Aa")();
	return el;
}
