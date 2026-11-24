// Editing an Expression (ADR 0029) in place of an input's row: a text field after `=`. Enter commits
// it, Escape cancels, and so does clicking away from text that doesn't parse (text that does is
// committed). `@` or `#` typed in it opens the Reference search for every kind an Expression reads,
// and the picked source is written in at the caret. Text that doesn't parse is shown in red with
// why, and never committed. Keyboard events stay inside it, so the Board's shortcuts never see them.

import h from "solid-js/h";
import { Show, createMemo, createSignal, onMount } from "solid-js";
import { EXPRESSION_KINDS, expressionError, formatReference } from "/core/expression.js";
import { ReferenceSearch } from "./reference-search.js";

// `text` is where it starts; `onCommit(text)` and `onCancel()` are the ways out.
export function ExpressionEditor({ document, components, target, kind, text = "", onCommit, onCancel }) {
	const [value, setValue] = createSignal(text);
	// Open: { sigil, caret } while the search is up.
	const [search, setSearch] = createSignal(null);
	const error = createMemo(() => (value().trim() === "" ? null : expressionError(value())));
	let input;
	let done = false;
	const finish = (commit) => {
		if (done) return;
		done = true;
		if (commit) onCommit(value().trim());
		else onCancel();
	};
	const commit = () => {
		if (value().trim() === "") return finish(false);
		if (!error()) finish(true);
	};
	const onKeyDown = (event) => {
		event.stopPropagation();
		if (search()) return;
		if (event.key === "Enter") {
			event.preventDefault();
			commit();
		} else if (event.key === "Escape") {
			event.preventDefault();
			finish(false);
		} else if ((event.key === "@" || event.key === "#") && event.target === input) {
			event.preventDefault();
			setSearch({ sigil: event.key, caret: input.selectionStart ?? value().length });
		}
	};
	const restore = (inserted, caret) => {
		setSearch(null);
		queueMicrotask(() => {
			input.focus();
			input.setSelectionRange(caret + inserted.length, caret + inserted.length);
		});
	};
	const insert = (inserted) => {
		const { caret } = search();
		setValue(value().slice(0, caret) + inserted + value().slice(caret));
		restore(inserted, caret);
	};
	onMount(() => {
		input.focus();
		input.setSelectionRange(value().length, value().length);
	});
	return h(
		"div.expression-editor",
		{ onKeyDown, onKeyUp: (event) => event.stopPropagation(), onKeyPress: (event) => event.stopPropagation() },
		h(
			"label.expression-field",
			{ classList: () => ({ invalid: !!error() }) },
			h("span", "="),
			h("input", {
				type: "text",
				ref: (element) => (input = element),
				value,
				spellcheck: false,
				autocomplete: "off",
				"aria-label": "Expression",
				"aria-invalid": () => String(!!error()),
				onInput: (event) => setValue(event.target.value),
				// Clicking away commits text that parses; the search taking focus is not clicking away.
				onBlur: () => queueMicrotask(() => !search() && !done && (error() ? finish(false) : commit())),
			})
		),
		h(Show, { when: error }, () => h("p.expression-error", () => error()?.message)),
		h(Show, { when: search, keyed: true }, ({ sigil }) =>
			ReferenceSearch({
				document,
				components,
				target,
				kind,
				sigil,
				kinds: EXPRESSION_KINDS,
				onPick: (from) => insert(formatReference(from)),
				// Escape hands back what was typed after the sigil, as text.
				onEscape: (query) => insert(`${sigil}${query}`),
				onClose: () => restore("", search().caret),
			})
		)
	);
}
