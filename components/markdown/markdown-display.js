// markdown's Display: the text rendered as markdown. Double-click to edit it in a textarea; the
// text shows live downstream while typing (a previewed edit, unsent). ⌘/Ctrl+Enter saves it as one
// edit and goes back to the preview; Escape drops the typing and restores the text as it was.

import h from "solid-js/h";
import { createSignal, untrack } from "solid-js";
import markdownIt from "../../vendor/markdown-it/markdown-it.js";
import markdownItMark from "../../vendor/markdown-it/markdown-it-mark.js";

const md = new markdownIt().use(markdownItMark);

export function MarkdownDisplay({ data, edit }) {
	const [editing, setEditing] = createSignal(false);
	const text = () => data().text ?? "";
	let original = ""; // the text when editing began: what Escape goes back to

	const preview = h("div.markdown-preview", {
		onDblClick: (event) => (event.stopPropagation(), setEditing(true)),
	})();
	const render = () => (preview.innerHTML = md.render(text()) || "<p class=\"markdown-empty\">double-click to edit</p>");

	// While typing, one previewed edit per frame at most, so heavy downstream nodes don't lag the keys.
	let frame = 0;
	const flush = () => {
		cancelAnimationFrame(frame);
		frame = 0;
	};
	const save = () => {
		flush();
		if (area.value !== original) edit("text", area.value);
		else edit.cancel?.();
		setEditing(false);
	};
	const cancel = () => {
		flush();
		edit.cancel?.();
		setEditing(false);
	};

	const area = h("textarea.markdown-editor", {
		onPointerDown: (event) => event.stopPropagation(),
		onWheel: (event) => event.stopPropagation(),
		onInput: () => {
			frame ||= requestAnimationFrame(() => {
				frame = 0;
				edit("text", area.value, true);
			});
		},
		onKeyDown: (event) => {
			event.stopPropagation();
			if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				save();
			} else if (event.key === "Escape") cancel();
		},
	})();

	return h("div.markdown-block", () => {
		if (editing()) {
			// Untracked: the live edits change `text`, and re-running here would reset the caret.
			original = untrack(text);
			area.value = original;
			queueMicrotask(() => area.focus());
			return area;
		}
		render();
		return preview;
	})();
}
