// A node's name field, used by the node's header (opened by a double-click) and the Inspector's name
// row. `rename(name)` returns null when the rename went through, or the reason it was refused, which
// shows under the field. Enter renames (a refusal keeps the field open, with its reason), Escape puts
// the old name back, and leaving the field renames if it can, else puts the old name back.

import h from "solid-js/h";
import { Show, createSignal } from "solid-js";

export function NameInput({ value, rename, done: onDone = () => {} }) {
	const [error, setError] = createSignal(null);
	let input;
	let finished = false; // removing the field fires blur, which must not rename a second time
	const finishEditing = () => {
		finished = true;
		onDone();
		finished = false;
	};
	const attempt = () => {
		if (input.value === value()) return true;
		const reason = rename(input.value);
		setError(reason);
		return reason === null;
	};
	const leave = () => {
		input.value = value();
		setError(null);
		finishEditing();
	};
	input = h("input.name-input", {
		type: "text",
		value: value(),
		spellcheck: false,
		"aria-label": "Node name",
		onPointerDown: (event) => event.stopPropagation(),
		onDblClick: (event) => event.stopPropagation(),
		onKeyDown: (event) => {
			event.stopPropagation();
			if (event.key === "Enter") attempt() && finishEditing();
			else if (event.key === "Escape") leave();
		},
		onBlur: () => finished || (attempt() ? finishEditing() : leave()),
	})();
	return h("div.name-edit", input, h(Show, { when: error }, () => h("div.name-error", error)))();
}
