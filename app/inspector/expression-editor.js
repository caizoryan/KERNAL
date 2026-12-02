// The `=` editor for one input: a text field that accepts an Expression, with a <ui-trigger-menu> offering `@node.output`
// after "@" and `#node.field` after "#" (app/inspector/references.js). The Expression's own error shows beneath as you type;
// the engine's reason it is broken (a missing node, a wrong kind) shows when it has run. Used by app/inspector.js.
import h from "solid-js/h";
import { el } from "../ui/el.js";
import { createSignal, onMount, Show, untrack } from "solid-js";
import { expressionError } from "../../engine/index.js";
import { referenceItems } from "./references.js";

// seed: what an empty field starts with ("@" or "#", so the menu opens at once). text: the Expression now ("" for none); problem: the broken reason once evaluated; commit(text) saves it; items(char) -> menu items.
export function ExpressionEditor({ id, text, problem, commit, document, components, focus = false, seed = "" }) {
	const initial = untrack(() => (text() === "" ? `=${seed}` : `=${text()}`)); // read once: typing must not rebuild the field
	const [draft, setDraft] = createSignal(initial);
	const shown = () => draft().replace(/^=\s*/, "");
	const error = () => (shown() === "" ? null : (expressionError(shown())?.message ?? problem()));
	let input;
	onMount(() => focus && queueMicrotask(() => (input.focus(), input.setSelectionRange(draft().length, draft().length))));
	return el(
		"div.expression",
		el(
			"ui-trigger-menu",
			{ triggers: () => ["@", "#"].map((char) => ({ char, items: referenceItems(document(), components(), char, id), pattern: /[\w.-]/, boundary: "anywhere" })) },
			h("ui-trigger-menu-input", h("input.expression-input", { ref: (node) => (input = node), "aria-label": "Expression", spellcheck: false, value: initial, "on:input": (e) => setDraft(e.currentTarget.value), "on:change": (e) => commit(e.currentTarget.value) })),
		),
		h(Show, { when: error }, () => el("p.field-error", error)),
	);
}
