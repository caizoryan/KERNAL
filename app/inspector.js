// The Inspector: a hideable panel beside the Board showing Controls for the selected nodes.
// What it shows comes from the DOM-free model in /core/inspector.js. A Control only shows a
// value and emits edits: live while gesturing (previewed, not sent) and one transaction when done.
// A name row heads it for a single selected node. A field fed by an edge shows its source as a chip instead of its Control; × on the chip cuts the edge.
// Inputs without a field (a Frame's `marks`, `handle`) and collecting inputs get rows of their own: a chip per edge, in order, and an empty `@` row.
// Fields a schema puts in a `group` sit under that group's header, which folds them away; which
// groups are folded is remembered per browser. Ungrouped fields come first, with no header.
// A group with a layout (typography.js, transform.js) places the fields it names in slots of their own, above the rest.

import h from "solid-js/h";
import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import { connections, groups, inspect } from "/core/inspector.js";
import { onTextEditing, textEditing, withSelectionStyles } from "/core/text-editing-state.js";
import { STYLE_FIELDS, slicesOverriding } from "/core/runs.js";
import { editGesture } from "/core/edit-gesture.js";
import { control } from "./controls.js";
import { Icon } from "./icon.js";
import { editExpression, removeEdges, reorderEdges, setExpression, setReference } from "/core/edits.js";
import { EXPRESSION_KINDS } from "/core/expression.js";
import { ExpressionEditor } from "./expression-editor.js";
import { escapeText, inputKind, pickReference } from "/core/reference-search.js";
import { ReferenceSearch } from "./reference-search.js";
import { colour } from "./renderers/colour.js";
import { NameInput } from "./name-input.js";
import { EDGE, REFERENCE } from "./glyph.js";
import { typography } from "./typography.js";
import { transform } from "./transform.js";
import { documentReaders } from "./readers.js";
import { ThemeSwitch } from "./theme.js";
import { EdgeShapeSwitch } from "./edge-shape.js";
import { onEdgeResizeDown } from "./edge-resize.js";

const MIN_WIDTH = 240; // as .inspector-body's min-width

const LAYOUTS = { typography, transform };

export function Inspector({ open, setOpen, width = () => null, setWidth = () => {}, document, components, results, selection, transact, preview, rename = () => null, reveal = () => {}, readers, edges }) {
	const read = readers ?? documentReaders(document);
	// While a text node is edited, its style rows show the editor's selection (ticket 08).
	const [editingText, setEditingText] = createSignal(textEditing());
	onCleanup(onTextEditing((state) => setEditingText(state)));
	const entries = createMemo(() => withSelectionStyles(inspect(document(), components, selection(), results(), edges?.()), editingText()));
	// Controls are kept across edits (rebuilding one mid-gesture would drop it), so the list is
	// keyed by selection, name and kind, and rows by position; each reads its current entry
	// reactively. A new selection rebuilds them, so no control keeps a value from the last one.
	// Element by element: join() would read [null] (the ungrouped section alone) as [].
	const same = { equals: (a, b) => a.length === b.length && a.every((item, i) => item === b[i]) };
	const sections = createMemo(() => groups(entries()).map((section) => section.group), [], same);
	const key = (entry) => `${selection().join()}\0${entry.name}\0${entry.kind}`;
	const keys = (group, laid) =>
		createMemo(
			() => entries().filter((entry) => entry.group === group && !laid.has(entry.name)).map(key),
			[],
			same
		);
	// The key of the group's field a slot names, or null while no selected node has it.
	const slotKey = (group, name) =>
		createMemo(() => {
			const found = entries().find((entry) => entry.group === group && entry.name === name);
			return found ? key(found) : null;
		});
	const lists = createMemo(() => connections(document(), components, selection(), results(), edges?.()));
	const entry = (key) => entries().find((other) => key.endsWith(`\0${other.name}\0${other.kind}`));

	// The body's left edge: dragged, it sets the width (view state), kept between the CSS min and max widths.
	let body;
	const onResizeDown = (event) => onEdgeResizeDown(event, { panel: () => body, side: "left", min: MIN_WIDTH, setWidth });

	return h(
		"div.inspector",
		{ onPointerDown: (event) => event.stopPropagation(), onWheel: (event) => event.stopPropagation() },
		h(Show, { when: open }, () => h("div.inspector-resize", { title: "Drag to resize the Inspector", onPointerDown: onResizeDown })),
		// The edge shape and theme swatches share the top-right corner, left of the toggle.
		h(
			"div.inspector-head",
			EdgeShapeSwitch(),
			ThemeSwitch(),
			h("button.inspector-toggle", { title: "Show or hide the Inspector (I)", onClick: () => setOpen(!open()) }, () => (open() ? "Inspector ×" : "Inspector"))
		),
		h(Show, { when: open }, () =>
			h(
				"div.inspector-body",
				{ ref: (element) => (body = element), style: () => (width() ? { width: `${width()}px` } : {}) },
				h(Show, { when: () => selection().length > 0, fallback: h("p.inspector-hint", "Select a node to edit its fields.") }, () => [
					// A single selected node's name: its id, renamed here (or by double-clicking its header).
					// In an element of its own: straight in this array, its coming and going (one node selected,
					// then two) would rebuild the array and leave the fields below on screen, disposed.
					h(
						"div.inspector-name-slot",
						h(Show, { when: () => selection().length === 1 }, () =>
							h(
								"div.inspector-name",
								h("label", "name"),
								// Keyed by the id, so the field starts over on the node's new name after a rename.
								h(For, { each: () => [selection()[0]] }, (id) => NameInput({ value: () => id, rename: (name) => rename(id, name) }))
							)
						)
					),
					// One row per kind of selected node: its icon and component name.
					h(
						"div.inspector-kinds",
						h(For, { each: () => [...new Set(selection().map((id) => read.node(id)?.component).filter(Boolean))] }, (id) =>
							h("div.inspector-kind", Icon(components[id], 32), id)
						)
					),
					// A list inserted straight into this array would be read by the array's own effect, which
					// re-runs when it changes and disposes what it built before (the kinds above). So each list
					// gets its own element, and its rows are built here, owned by their row, not by an effect.
					h(
						"div.inspector-sections",
						h(For, { each: sections }, (group) => {
							const layout = LAYOUTS[group] ?? [];
							const groupKeys = keys(group, new Set(layout.map((slot) => slot.name)));
							const field = (key, slot) => Field({ entry: () => entry(key), entries, document, read, components, transact, preview, slot, reveal });
							const rest = h("div.controls", h(For, { each: groupKeys }, (key) => field(key).map((part) => part())))();
							const slots = layout.map((slot) =>
								h(Show, { when: slotKey(group, slot.name), keyed: true }, (key) =>
									h("div.slot", { classList: { wide: !!slot.wide } }, slot.label ? h("label", slot.label) : null, field(key, slot)[1]())
								)
							);
							const fields = layout.length ? [h(`div.layout.layout-${group}`, slots)(), rest] : rest;
							return group === null ? fields : Group({ group, fields });
						})
					),
					h("div.inspector-connections", h(For, { each: lists }, (list) => Connections({ list, document, read, components, results, selection, transact, reveal })())),
				])
			)
		)
	);
}

// Folded group names, shared by every Inspector on the page and remembered per browser.
const FOLDED = "local-publisher/inspector-folded";
const [folded, setFolded] = createSignal(
	(() => {
		try {
			return new Set(JSON.parse(localStorage.getItem(FOLDED)) ?? []);
		} catch {
			return new Set();
		}
	})()
);

// A group's header and its fields; clicking the header folds or unfolds them.
function Group({ group, fields }) {
	const open = () => !folded().has(group);
	const toggle = () => {
		const next = new Set(folded());
		if (next.has(group)) next.delete(group);
		else next.add(group);
		setFolded(next);
		try {
			localStorage.setItem(FOLDED, JSON.stringify([...next]));
		} catch {}
	};
	return h(
		"section.inspector-group",
		{ classList: () => ({ folded: !open() }) },
		h(
			"button.inspector-group-header",
			{ type: "button", onClick: toggle, "aria-expanded": () => String(open()), title: () => (open() ? `Fold ${group}` : `Show ${group}`) },
			h("span.inspector-group-arrow", { "aria-hidden": "true" }, () => (open() ? "▾" : "▸")),
			group
		),
		h(Show, { when: open }, () => fields)
	)();
}

// Fields whose Control takes typed text, where pressing `@` (outputs and Variables) or `#` (fields)
// opens the search, and `=` starts an Expression (ADR 0029). Others get `@` and `#` buttons, and an
// `=` button when an Expression can fill them (a colour).
const TEXT_KINDS = ["number", "string"];

function Field({ entry, entries = () => [], document, read, components, transact, preview, slot = {}, reveal }) {
	const rowCount = createMemo(() => entry()?.rows.length ?? 0);
	// One gesture per row edit: set or insert is judged from the Document as it was when it began.
	const gesture = editGesture({ document, preview, transact });
	const editRow = (index) => {
		let edit = null;
		return (value, live) => {
			const row = entry()?.rows[index];
			if (!row || row.wired) return;
			// A row of the editor's selection styles that range (or the next typed text) through the session.
			if (row.selection) return textEditing()?.apply(entry().name, value, row.base);
			edit ??= gesture.row(entry().name);
			edit(row.nodes, value, live);
		};
	};
	// The search sends one Transaction: a Reference from the picked output into this input on every
	// selected node that has it, whichever row it is in, replacing what fed it.
	const pick = (from) => {
		const nodes = entry()?.rows.flatMap((row) => row.nodes) ?? [];
		const operations = nodes
			.filter((node) => node !== from.node)
			.flatMap((node) => pickReference(document(), { node, input: entry().name }, from, { id: crypto.randomUUID().slice(0, 8) }).operations);
		if (operations.length) transact("connect", operations);
	};
	// An Expression committed from a row: a new text for the row's Expressions, or a new Expression
	// into this input on every node of the row, replacing what fed it. One Transaction either way.
	const commitExpression = (row, text) => {
		const document_ = document();
		const editing = row.expression !== undefined && row.edges?.length;
		const operations = editing
			? row.edges.flatMap((edge) => editExpression(document_, edge, text).operations)
			: row.nodes.flatMap((node) => setExpression(document_, { id: crypto.randomUUID().slice(0, 8), to: { node, input: entry().name }, expression: text }).operations);
		if (operations.length) transact(editing ? "edit expression" : "set expression", operations);
	};
	// A note beside the label: how many slices (Runs) override a node field, or that styles are inactive while `text` is wired.
	const hint = () => {
		const current = entry();
		if (!current) return "";
		if (current.name === "runs") {
			const wired = entries().find((other) => other.name === "text")?.rows.filter((row) => row.wired).flatMap((row) => row.nodes) ?? [];
			return wired.some((id) => read.node(id)?.data?.runs?.length) ? "· inactive while text is wired" : "";
		}
		if (!STYLE_FIELDS.includes(current.name) || current.rows.some((row) => row.selection)) return "";
		let count = 0;
		for (const row of current.rows) for (const id of row.nodes) count += slicesOverriding(read.node(id)?.data?.runs, current.name, row.value);
		return count ? `· ${count} ${count === 1 ? "slice differs" : "slices differ"}` : "";
	};
	return [
		h("label", () => entry()?.name, h(Show, { when: hint }, () => h("span.slice-hint", hint))),
		h(
			"div.inspector-rows",
			h(For, { each: () => Array.from({ length: rowCount() }, (_, i) => i) }, (index) => {
				const row = () => entry()?.rows[index];
				// Open: { sigil, text, caret, element } when it came from `@` or `#` typed in the field's text,
				// else { sigil }.
				const [search, setSearch] = createSignal(null);
				// Open: { text } while an Expression is being written or edited in place of the row.
				const [editing, setEditing] = createSignal(null);
				const expressive = () => EXPRESSION_KINDS.includes(entry()?.kind) && !!row();
				const target = () => ({ node: row()?.nodes[0], input: entry()?.name });
				const searchable = () => row() && inputKind(document(), components, target()) !== undefined;
				const hasText = () => (slot.control ? !!slot.text : TEXT_KINDS.includes(entry()?.kind));
				const open = (from = {}) => searchable() && setSearch({ sigil: "@", ...from });
				const edit = (text = "") => expressive() && setEditing({ text });
				const typed = (event) => {
					const element = event.target;
					if (editing() || search() || row()?.wired || !hasText() || !element.matches("input, textarea")) return;
					if (event.key === "=") {
						// A number field can't hold `=`, so it always starts one; a text field only when `=`
						// would be all of it, so text that merely contains `=` stays text.
						const all = element.type === "number" || element.value === "" || (element.selectionStart === 0 && element.selectionEnd === element.value.length);
						if (!all || !expressive()) return;
						event.preventDefault();
						return edit();
					}
					if ((event.key !== "@" && event.key !== "#") || !searchable()) return;
					event.preventDefault();
					open({ sigil: event.key, text: element.value, caret: element.selectionStart ?? element.value.length, element });
				};
				// Escape from `@` typed in the field puts it back, with the query, as plain text; from a
				// button or chip it just closes. A number input can't hold text, so it turns to text
				// until it loses focus.
				const escape = (query) => {
					const { element, text, caret, sigil } = search();
					setSearch(null);
					if (!element) return;
					const next = escapeText(text, caret, query, sigil);
					if (element.type === "number") {
						element.type = "text";
						element.addEventListener(
							"blur",
							() => {
								const typed = element.value;
								element.type = "number";
								if (!Number.isFinite(Number(typed)) || typed.trim() === "") element.value = row()?.value ?? "";
							},
							{ once: true }
						);
					}
					element.value = next.text;
					element.focus();
					element.setSelectionRange(next.caret, next.caret);
				};
				return h(
					"div.inspector-row",
					{ classList: () => ({ searching: !!search() || !!editing(), broken: !!row()?.broken }), onKeyDown: typed },
					// A broken Reference gives the input back to its own value, so its red chip sits above the Control.
					h(Show, { when: () => row()?.broken }, () => Chip({ row, document, read, transact, open, edit, reveal })),
					h(
						Show,
						{ when: () => row()?.wired, fallback: (slot.control ?? control)(entry().field, () => row()?.value, editRow(index)) },
						() => Chip({ row, document, read, transact, open, edit, reveal })
					),
					h(
						Show,
						{ when: () => !row()?.wired && !hasText() && searchable() },
						() => [
							h("button.reference-button", { type: "button", title: "Take this from another node's output (@)", onClick: () => open() }, "@"),
							h("button.reference-button", { type: "button", title: "Take this from another node's field (#)", onClick: () => open({ sigil: "#" }) }, "#"),
						]
					),
					h(
						Show,
						{ when: () => !row()?.wired && !hasText() && expressive() },
						() => h("button.reference-button", { type: "button", title: "Write an expression (=)", onClick: () => edit() }, "=")
					),
					h(Show, { when: search, keyed: true }, ({ sigil }) =>
						ReferenceSearch({
							document,
							components,
							target: target(),
							kind: entry().kind,
							sigil,
							onPick: (from) => (setSearch(null), pick(from)),
							onEscape: escape,
							onClose: () => setSearch(null),
						})
					),
					h(Show, { when: editing, keyed: true }, ({ text }) =>
						ExpressionEditor({
							document,
							components,
							target: target(),
							kind: entry().kind,
							text,
							onCommit: (next) => {
								const current = row();
								setEditing(null);
								if (current) commitExpression(current, next);
							},
							onCancel: () => setEditing(null),
						})
					)
				);
			})
		),
	];
}

// A wired row's source as an `@node.output` chip: clicking it selects the source node and brings it into view, ⌘/Ctrl-click opens the search, × cuts the edge (the field's own Control comes
// back), and the toggle switches the edge between drawn and a Reference.
function Chip({ row, document, read, transact, open, edit: editText = () => {}, reveal }) {
	const click = (event) => {
		// An Expression's text is edited in place.
		if (row()?.expression !== undefined) return editText(row().expression);
		const source = read.edge(row()?.edges?.[0])?.from?.node;
		if (event.metaKey || event.ctrlKey || !source || !read.node(source)) open();
		else reveal(source);
	};
	const edit = (make) => {
		const { name, operations } = make(document(), row().edges);
		if (operations.length) transact(name, operations);
	};
	return h(
		"div.wired",
		{ title: () => (row()?.broken ? `${row().source}: ${row().message ?? row().broken}` : `${display(row()?.value)}`), classList: () => ({ broken: !!row()?.broken, expression: row()?.expression !== undefined }) },
		h(
			"span.chip",
			h("button.chip-source", { type: "button", title: () => (row()?.expression !== undefined ? "Edit this expression" : "Go to source (⌘-click to pick another)"), onClick: click }, () => row()?.source),
			h(Show, { when: () => row()?.expression !== undefined && row()?.wired }, () => h("span.chip-value", () => `${display(row()?.value)}`)),
			h("button.chip-remove", { type: "button", title: "Remove this connection", "aria-label": "Remove connection", onClick: () => edit(removeEdges) }, "×")
		),
		h(Show, { when: () => row()?.expression === undefined }, () => h(
			"button.chip-toggle",
			{
				type: "button",
				title: () => (row()?.reference ? "Draw this connection as an edge on the Board" : "Hide this edge; keep it as a reference"),
				"aria-label": () => (row()?.reference ? "Draw as edge" : "Make reference"),
				onClick: () => edit((doc, ids) => setReference(doc, ids, !row()?.reference)),
			},
			() => (row()?.reference ? EDGE() : REFERENCE())
		))
	);
}

// The sources of an input without a field, or of a collecting input: one row per edge, each a chip
// (click it to pick another source, × cuts that edge), and an empty row whose `@` opens the search
// to add one. A collecting input's rows drag into a new order; while dragging, the row under the
// pointer shows a line where the dragged row would land.
function Connections({ list, document, read, components, results, selection, transact, reveal }) {
	const [dragging, setDragging] = createSignal(null);
	const [over, setOver] = createSignal(null);
	const index = (id) => list.edges.findIndex((edge) => edge.id === id);
	// Dragged down it lands after the row it is dropped on, dragged up it lands before it.
	const side = (id) => (index(dragging()) < index(id) ? "after" : "before");
	const end = () => (setDragging(null), setOver(null));
	const drop = (target) => {
		const dragged = dragging();
		end();
		if (dragged === null || dragged === target) return;
		const ids = list.edges.map((edge) => edge.id);
		ids.splice(ids.indexOf(target), 0, ...ids.splice(ids.indexOf(dragged), 1));
		const { name, operations } = reorderEdges(document(), ids);
		transact(name, operations);
	};
	// A row's chip or empty slot with its search. The search replaces this row's edge only (on a
	// collecting input; the empty row replaces none, so it adds one at the end).
	const Source = (edge) => {
		const [searching, setSearching] = createSignal(false);
		const target = { node: list.node, input: list.input };
		const row = () => ({ ...edge, edges: [edge.id], value: results()?.[edge.from.node]?.outputs?.[edge.from.output] });
		const pick = (from) => {
			setSearching(false);
			const replacing = list.collect ? (edge ? [edge.id] : []) : undefined;
			transact("connect", pickReference(document(), target, from, { id: crypto.randomUUID().slice(0, 8), replacing }).operations);
		};
		const open = () => inputKind(document(), components, target) !== undefined && setSearching(true);
		const element = h(
			"div.inspector-row",
			{ classList: () => ({ searching: searching() }) },
			edge
				? Chip({ row, document, read, transact, open, reveal })
				: h("button.reference-button.reference-empty", { type: "button", title: `Add a source for ${list.input} (@)`, onClick: open }, "@"),
			h(Show, { when: searching }, () =>
				ReferenceSearch({ document, components, target, kind: list.kind, onPick: pick, onEscape: () => setSearching(false), onClose: () => setSearching(false) })
			)
		);
		return { element, searching };
	};
	const Row = (edge, i) => {
		const slot = Source(edge);
		return h(
			"li.connection-row",
			{
				draggable: () => list.collect && list.edges.length > 1 && !slot.searching(),
				classList: () => ({
					dragging: dragging() === edge.id,
					"drop-before": over() === edge.id && dragging() !== edge.id && side(edge.id) === "before",
					"drop-after": over() === edge.id && dragging() !== edge.id && side(edge.id) === "after",
				}),
				onDragStart: (event) => {
					event.dataTransfer.effectAllowed = "move";
					setDragging(edge.id);
				},
				onDragEnd: end,
				onDragOver: (event) => (event.preventDefault(), setOver(edge.id)),
				onDrop: (event) => (event.preventDefault(), drop(edge.id)),
			},
			list.collect && list.edges.length > 1 ? h("span.connection-grip", { "aria-hidden": "true" }, "⋮⋮") : null,
			list.collect ? h("span.connection-index", String(i + 1)) : null,
			list.kind === "colour" ? h("span.connection-colour", {
				style: () => ({ "background-color": colour(results()?.[edge.from.node]?.outputs?.[edge.from.output]) ?? "transparent" }),
				title: () => display(results()?.[edge.from.node]?.outputs?.[edge.from.output]) || "No colour",
				"aria-label": () => `Colour: ${display(results()?.[edge.from.node]?.outputs?.[edge.from.output]) || "none"}`,
			}) : null,
			slot.element
		);
	};
	return h(
		"div.connections",
		h("label", () => (selection().length > 1 ? `${list.node} · ${list.input}` : list.input)),
		h(
			"ol.connection-rows",
			list.edges.map(Row),
			// The empty row: where a collecting input takes another source, or an unfed one its first.
			list.collect || !list.edges.length ? h("li.connection-row.connection-empty", Source(null).element) : null
		)
	);
}

const display = (value) => (typeof value === "string" ? value : JSON.stringify(value) ?? "");
