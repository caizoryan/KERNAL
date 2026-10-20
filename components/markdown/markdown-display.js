// markdown's Display: the text rendered as markdown. Double-click to edit it in a textarea;
// ⌘/Ctrl+Enter saves (one edit) and goes back to the preview, Escape cancels.

import h from "solid-js/h";
import { createSignal } from "solid-js";
import markdownIt from "../../vendor/markdown-it/markdown-it.js";
import markdownItMark from "../../vendor/markdown-it/markdown-it-mark.js";

const md = new markdownIt().use(markdownItMark);

export function MarkdownDisplay({ data, edit }) {
	const [editing, setEditing] = createSignal(false);
	const text = () => data().text ?? "";

	const preview = h("div.markdown-preview", {
		onDblClick: (event) => (event.stopPropagation(), setEditing(true)),
	})();
	const render = () => (preview.innerHTML = md.render(text()) || "<p class=\"markdown-empty\">double-click to edit</p>");

	const area = h("textarea.markdown-editor", {
		onPointerDown: (event) => event.stopPropagation(),
		onWheel: (event) => event.stopPropagation(),
		onKeyDown: (event) => {
			event.stopPropagation();
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				if (area.value !== text()) edit("text", area.value);
				setEditing(false);
			} else if (event.key === "Escape") setEditing(false);
		},
	})();

	return h("div.markdown-block", () => {
		if (editing()) {
			area.value = text();
			queueMicrotask(() => area.focus());
			return area;
		}
		render();
		return preview;
	})();
}
