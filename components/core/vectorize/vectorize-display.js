// vectorize's Display: the traced shapes as a small picture, a Vectorize button (traces again now,
// as one edit) and Download SVG, with how the last tracing went.
import h from "solid-js/h";
import { createMemo, onCleanup } from "solid-js";

export function VectorizeDisplay({ id, data, result, edit }) {
	const svg = createMemo(() => result()?.outputs?.svg ?? "");
	const info = () => result()?.outputs?.info ?? {};
	// The picture's URL, made for each new SVG and let go when the next one comes.
	const src = createMemo(() => {
		if (!svg()) return "";
		const url = URL.createObjectURL(new Blob([svg()], { type: "image/svg+xml" }));
		onCleanup(() => URL.revokeObjectURL(url));
		return url;
	});
	const preview = h("img", {
		class: "vectorize-preview",
		alt: "",
		src,
		style: () => ({ display: src() ? "block" : "none" }),
	});

	const run = () => edit({ run: (Number(data().run) || 0) + 1 });
	const download = () => {
		if (!svg()) return;
		const file = URL.createObjectURL(new Blob([svg()], { type: "image/svg+xml" }));
		Object.assign(document.createElement("a"), {
			href: file,
			download: `${id ?? "vector"}.svg`,
		}).click();
		setTimeout(() => URL.revokeObjectURL(file), 1000);
	};
	const status = () => {
		const i = info();
		if (i.waiting) return "wire in an image (an image node, a ribbon's marks…)";
		if (i.loading) return "loading the image…";
		if (!i.traced) return "";
		const counts = `${i.layers} colours · ${i.paths} paths · ${i.points} points · ${i.pixels} px · ${i.ms} ms`;
		return i.stale ? `out of date: press Vectorize · ${counts}` : counts;
	};

	return h(
		"div.vectorize",
		h(
			"div.vectorize-buttons",
			h("button", { onClick: run, class: () => (info().stale ? "vectorize-stale" : "") }, "Vectorize"),
			h("button", { onClick: download, disabled: () => !svg() }, "Download SVG"),
		),
		preview,
		h("div.vectorize-status", status),
	);
}
