// Frame exports use the same picture as the Canvas and SVG previews.

import h from "solid-js/h";
import { toast } from "@ui-sdk/web/toast.js";
import { toggleSpotlightView } from "../engine/view-state.js";
import { exportRaster } from "./renderers/canvas.js";
import { renderSVG } from "./renderers/svg.js";
import { el } from "./ui/el.js";

function download(blob, name) {
	if (!blob) throw new Error("the picture is too large to export");
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FrameTools({ id, picture, store }) {
	const save = async (format) => {
		try {
			const { width, height, marks, background, dpi } = picture();
			const page = [{ type: "rect", x: 0, y: 0, width, height, fill: background }, ...marks];
			const blob = format === "svg" ? new Blob([renderSVG(page, { width, height })], { type: "image/svg+xml" }) :
				await exportRaster(page, { width, height, dpi: Math.min(600, Math.max(1, dpi ?? 300)), type: `image/${format}` });
			download(blob, `${id}.${format}`);
		} catch (error) {
			toast({ title: error.message, type: "error" });
		}
	};
	const button = (name, action) => h("button.tool", { type: "button", "on:click": action }, name);
	return el("div.frame-tools", { "on:pointerdown": (event) => event.stopPropagation() },
		...["svg", "png", "jpeg"].map((format) => button(format.toUpperCase(), () => save(format))),
		h("button.tool", { type: "button", "aria-pressed": () => store.view().spotlight === id, "on:click": () => store.updateView((view) => toggleSpotlightView(view, id)) }, "Spotlight"),
	);
}
