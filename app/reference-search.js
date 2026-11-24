// The `@` search: sits in place of an input's row while open, listing Variables by name, then nodes by id; choosing a node
// lists its outputs of the input's kind (the query gains a dot), and Enter on an output picks it.
// With `sigil` "#" it is the field search: nodes, then their fields, picked as { node, field }.
// `kinds` widens what it lists to every kind an Expression reads (ADR 0029).
// What it lists comes from /core/reference-search.js. Escape hands the typed query back to the caller.
// Keyboard events stay inside it, so the Board's shortcuts never see them.

import h from "solid-js/h";
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { isVariableSource } from "/core/evaluate.js";
import { searchFields, searchSources, searchVariables } from "/core/reference-search.js";

// `target` is { node, input }; `onPick({ node, output } or { variable })` and `onEscape(query)` are the ways out,
// `onClose` the click-away one.
export function ReferenceSearch({ document, components, target, kind, onPick, onEscape, onClose, sigil = "@", kinds }) {
	const fields = sigil === "#";
	const options = kinds ? { kinds } : {};
	const [query, setQuery] = createSignal("");
	const [active, setActive] = createSignal(0);
	// Past a dot the list is outputs, `node.output` each; before one, Variables then nodes.
	const rows = createMemo(() => {
		if (fields) {
			const found = searchFields(document(), components, target, query(), options);
			if (query().includes(".")) return found.flatMap((node) => node.fields.map((field) => ({ node: node.id, field })));
			return found.map((node) => ({ node: node.id, component: node.component }));
		}
		const found = searchSources(document(), components, target, query(), options);
		if (query().includes(".")) return found.flatMap((node) => node.outputs.map((output) => ({ node: node.id, output })));
		const variables = searchVariables(document(), components, target, query(), options).map(({ name }) => ({ variable: name }));
		return [...variables, ...found.map((node) => ({ node: node.id, component: node.component }))];
	});
	const choose = (row) => {
		if (!row) return;
		if (isVariableSource(row)) onPick({ variable: row.variable });
		else if (row.field !== undefined) onPick({ node: row.node, field: row.field });
		else if (row.output === undefined) {
			setQuery(`${row.node}.`);
			setActive(0);
		} else onPick({ node: row.node, output: row.output });
	};
	const onKeyDown = (event) => {
		event.stopPropagation();
		if (event.key === "Escape") {
			event.preventDefault();
			onEscape(query());
		} else if (event.key === "Enter" || event.key === "Tab") {
			event.preventDefault();
			choose(rows()[active()]);
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const count = rows().length;
			if (count) setActive((active() + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
		}
	};
	let input;
	onMount(() => input.focus());
	return h(
		"div.reference-search",
		{ onKeyDown, onKeyUp: (event) => event.stopPropagation(), onKeyPress: (event) => event.stopPropagation() },
		h(
			"label.reference-search-field",
			h("span", sigil),
			h("input", {
				type: "text",
				ref: (element) => (input = element),
				value: query,
				spellcheck: false,
				autocomplete: "off",
				"aria-label": fields ? `Search ${kind} fields` : `Search ${kind} sources`,
				onInput: (event) => (setQuery(event.target.value), setActive(0)),
				onBlur: () => onClose(),
			})
		),
		h(
			"ul.reference-search-results",
			// Clicking a result must not blur the input, which would close the search first.
			{ onMouseDown: (event) => event.preventDefault() },
			h(For, { each: rows, fallback: h("li.reference-search-empty", () => (fields ? `No ${kind} fields` : `No ${kind} sources`)) }, (row, index) =>
				h(
					"li",
					h(
						"button.reference-search-result",
						{ type: "button", classList: () => ({ active: index() === active() }), onClick: () => choose(row), onMouseEnter: () => setActive(index()) },
						h("span.reference-search-name", () => (isVariableSource(row) ? `@${row.variable}` : row.field !== undefined ? `${row.node}.${row.field}` : row.output === undefined ? row.node : `${row.node}.${row.output}`)),
						h(Show, { when: () => row.component || isVariableSource(row) }, () => h("span.reference-search-kind", row.component ?? "variable"))
					)
				)
			)
		)
	);
}
