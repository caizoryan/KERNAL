// The Inspector: a hideable panel beside the Board showing Controls for the selected nodes.
// What it shows comes from the DOM-free model in /core/inspector.js. A Control only shows a
// value and emits edits: live while gesturing (previewed, not sent) and one transaction when done.
// A field fed by an edge is read-only, shows the value it receives and is marked as wired.

import h from "solid-js/h";
import { For, Show, createMemo, createSignal } from "solid-js";
import { connections, inspect, setField } from "/core/inspector.js";
import { control } from "./controls.js";
import { Icon } from "./icon.js";
import { reorderEdges } from "/core/edits.js";

export function Inspector({ open, setOpen, document, components, results, selection, transact, preview }) {
	const entries = createMemo(() => inspect(document(), components, selection(), results()));
	// Controls are kept across edits (rebuilding one mid-gesture would drop it), so the list is
	// keyed by selection, name and kind, and rows by position; each reads its current entry
	// reactively. A new selection rebuilds them, so no control keeps a value from the last one.
	const keys = createMemo(
		() => entries().map((entry) => `${selection().join()}\0${entry.name}\0${entry.kind}`),
		[],
		{ equals: (a, b) => a.join() === b.join() }
	);
	const lists = createMemo(() => connections(document(), components, selection()));
	const entry = (key) => entries().find((other) => key.endsWith(`\0${other.name}\0${other.kind}`));

	return h(
		"div.inspector",
		{ onPointerDown: (event) => event.stopPropagation(), onWheel: (event) => event.stopPropagation() },
		h("button.inspector-toggle", { title: "Show or hide the Inspector (I)", onClick: () => setOpen(!open()) }, () => (open() ? "Inspector ×" : "Inspector")),
		h(Show, { when: open }, () =>
			h(
				"div.inspector-body",
				h(Show, { when: () => selection().length > 0, fallback: h("p.inspector-hint", "Select a node to edit its fields.") }, () => [
					// One row per kind of selected node: its icon and component name.
					h(
						"div.inspector-kinds",
						h(For, { each: () => [...new Set(selection().map((id) => document().nodes[id]?.component).filter(Boolean))] }, (id) =>
							h("div.inspector-kind", Icon(components[id], 32), id)
						)
					),
					h(
						"div.controls",
						h(For, { each: keys }, (key) => Field({ entry: () => entry(key), document, transact, preview }))
					),
					h(For, { each: lists }, (list) => Connections({ list, document, transact })),
				])
			)
		)
	);
}

function Field({ entry, document, transact, preview }) {
	const rowCount = createMemo(() => entry()?.rows.length ?? 0);
	// The Document as it was when the gesture began, so every live edit of it is shaped alike
	// (set or insert) and the final edit matches.
	let base = null;
	const editRow = (index) => (value, live) => {
		const row = entry()?.rows[index];
		if (!row || row.wired) return;
		base ??= document();
		const { name, operations } = setField(base, row.nodes, entry().name, value);
		if (live) return preview(operations);
		base = null;
		if (operations.length) transact(name, operations);
		else preview(null);
	};
	return [
		h("label", () => entry()?.name),
		h(
			"div.inspector-rows",
			h(For, { each: () => Array.from({ length: rowCount() }, (_, i) => i) }, (index) => {
				const row = () => entry()?.rows[index];
				return h(
					Show,
					{ when: () => row()?.wired, fallback: control(entry().field, () => row()?.value, editRow(index)) },
					() =>
						h(
							"div.wired",
							h("span.wired-value", () => display(row()?.value)),
							h("span.wired-mark", { title: "Fed by an edge, so read-only" }, "wired")
						)
				);
			})
		),
	];
}

// The edges feeding one collecting input, as rows that drag into a new order. While dragging, the
// row under the pointer shows a line where the dragged row would land.
function Connections({ list, document, transact }) {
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
	return h(
		"div.connections",
		h("label", `${list.input} order`),
		h(
			"ol.connection-rows",
			list.edges.map((edge, i) =>
				h(
					"li.connection-row",
					{
						draggable: true,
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
					h("span.connection-grip", { "aria-hidden": "true" }, "⋮⋮"),
					h("span.connection-index", String(i + 1)),
					h("span.connection-label", () => `${document().nodes[edge.from.node]?.component ?? "?"} · ${edge.from.output}`)
				)
			)
		)
	);
}

const display = (value) => (typeof value === "string" ? value : JSON.stringify(value) ?? "");
