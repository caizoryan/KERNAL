// The Inspector: shows every field of the selected nodes (or Spotlight Frame), merging multi-node selections
// via app/inspector/model.js, with collapsible groups, Typography/Transform layouts, ordered wire chips with
// click-to-reveal & drag-to-reorder, and `=` Expression editing.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { renameNode, remove, orderEdges, idAllocator } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { controlFor, expressionTransaction, GLYPHS } from "./inspector/controls.js";
import { ColourControl, FontControl, JsonControl, NumberControl, SelectControl, SwitchControl, TextControl, scrubber } from "./inspector/controls-view.js";
import { blockedInputs, handleEdit } from "./handle-edit.js";
import { onTextSelection, textSelection } from "../sdk/text-editor/selection.js";
import { STYLE_FIELDS } from "../sdk/runs.js";
import { ComponentIcon } from "./component-icon.js";
import { Icon } from "./icons.js";
import { ExpressionEditor } from "./inspector/expression-editor.js";
import { connections, groups, inspect } from "./inspector/model.js";

const failed = (error) => toast({ title: error.message, type: "error" });
const same = { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) };
const sameEdges = (a = [], b = []) =>
	a.length === b.length && a.every((e, i) => e.id === b[i].id && e.source === b[i].source && e.broken === b[i].broken && e.message === b[i].message);
const sameConnections = (a, b) =>
	a.length === b.length &&
	a.every((item, i) => item.node === b[i].node && item.input === b[i].input && item.kind === b[i].kind && item.collect === b[i].collect && sameEdges(item.edges, b[i].edges));

// The nodes the Inspector shows: the selection, else the Spotlight, else none.
export const inspectedNodes = (view, document) => {
	const nodes = document?.nodes ?? {};
	const selected = (view.selection?.nodes ?? []).filter((id) => id in nodes);
	if (selected.length) return selected;
	return view.spotlight && view.spotlight in nodes ? [view.spotlight] : [];
};
export const inspected = (view) => (view.selection.nodes.length === 1 ? view.selection.nodes[0] : view.selection.nodes.length === 0 ? view.spotlight : null);

export function Inspector({ store, components, evaluation, onReveal = () => {} }) {
	const selection = createMemo(() => inspectedNodes(store.view(), store.document()), [], same);
	return el(
		"aside.inspector",
		h(
			Show,
			{ when: () => selection().length > 0 && selection().join("\0"), keyed: true, fallback: h("p.empty", "Select a node to edit it.") },
			() => SelectionInspector({ selection, store, components, evaluation, onReveal }),
		),
	);
}

const WEIGHT_NAMES = [
	["", "Auto"],
	["100", "Thin"],
	["200", "Extra Light"],
	["300", "Light"],
	["400", "Regular"],
	["500", "Medium"],
	["600", "Semi Bold"],
	["700", "Bold"],
	["800", "Extra Bold"],
	["900", "Black"],
];

function SelectionInspector({ selection, store, components, evaluation, onReveal }) {
	const ids = selection();
	const single = ids.length === 1 ? ids[0] : null;
	const entries = createMemo(() => inspect(store.document() ?? { nodes: {}, edges: {} }, components(), ids, evaluation()?.results));
	const sections = createMemo(() => groups(entries()).map((s) => s.group), [], same);
	const connectionLists = createMemo(() => connections(store.document() ?? { nodes: {}, edges: {} }, components(), ids, evaluation()?.results), [], { equals: sameConnections });
	const key = (entry) => `${ids.join()}\0${entry.name}\0${entry.kind}`;
	const entryFor = (name, kind) => entries().find((e) => e.name === name && e.kind === kind);
	const keysIn = (group) => createMemo(() => entries().filter((e) => e.group === group).map((e) => [e.name, e.kind]), [], { equals: (a, b) => a.length === b.length && a.every((x, i) => x[0] === b[i][0] && x[1] === b[i][1]) });

	const rename = (to) => {
		if (!single) return;
		try {
			const tx = renameNode(store.document(), single, to);
			if (tx.operations.length) store.transact(tx.name, tx.operations, { rename: tx.rename });
		} catch (error) {
			failed(error);
		}
	};

	const Header = () => {
		if (!single) return el("div.multi-header", h("strong", `${ids.length} nodes selected`), h("p.node-kind", "Shared fields merge; distinct values edit independently."));
		const node = () => store.document()?.nodes[single];
		const componentName = createMemo(() => node()?.component);
		const component = createMemo(() => components()[componentName()]);
		return el(
			"div.node-header",
			ComponentIcon({ name: componentName, version: () => store.document()?.components?.[componentName()], component }),
			h("div.node-head-text", h("ui-input.node-name", h("input", { "aria-label": "Node name", value: single, "on:change": (e) => rename(e.currentTarget.value) })), h("p.node-kind", componentName)),
		);
	};

	return el(
		"div.node-inspector",
		{ "data-node": single ?? "multi" },
		Header(),
		h(Show, { when: () => !single || components()[store.document()?.nodes[single]?.component], fallback: h("p.empty", "This component is not loaded.") }, () =>
			el(
				"div.groups",
				h(For, { each: sections }, (groupName) =>
					Group({ name: groupName, fieldKeys: keysIn(groupName), entryFor, selection: ids, store, components, evaluation, onReveal }),
				),
				h(For, { each: connectionLists }, (list) => Connections({ list, multi: ids.length > 1, store, onReveal })),
			),
		),
	);
}

const FOLDED = "local-publisher/inspector-folded";
const [folded, setFolded] = createSignal(readFolded());
function readFolded() {
	try {
		return new Set(JSON.parse(localStorage.getItem(FOLDED)) ?? []);
	} catch {
		return new Set();
	}
}
function toggleFolded(group) {
	const next = new Set(folded());
	next.has(group) ? next.delete(group) : next.add(group);
	setFolded(next);
	try {
		localStorage.setItem(FOLDED, JSON.stringify([...next]));
	} catch {}
}

function Group({ name, fieldKeys, entryFor, selection, store, components, evaluation, onReveal }) {
	const rows = () => el("div.fields", h(For, { each: fieldKeys }, ([field, kind]) => FieldEntry({ entry: () => entryFor(field, kind), selection, store, components, evaluation, onReveal })));
	if (name === null) return el("section.group.ungrouped", rows());
	const open = () => !folded().has(name);
	return el(
		"section.group",
		{ "attr:data-group": name, classList: () => ({ folded: !open() }) },
		h("button.group-header", { type: "button", "aria-expanded": () => String(open()), title: () => `${open() ? "Fold" : "Show"} ${name}`, "on:click": () => toggleFolded(name) }, h("span.group-arrow", { "aria-hidden": "true" }, () => (open() ? "▾" : "▸")), name),
		h(Show, { when: open }, rows),
	);
}

function FieldEntry({ entry, selection, store, components, evaluation, onReveal }) {
	const rowCount = createMemo(() => entry()?.rows.length ?? 0);
	return el(
		"div.field-entry",
		{ "attr:data-field": () => entry()?.name, classList: () => ({ wide: ["text", "fontFamily"].includes(entry()?.name) }) },
		h(For, { each: () => Array.from({ length: rowCount() }, (_, i) => i) }, (index) =>
			FieldRow({ entry, index, multi: selection.length > 1, store, components, evaluation, onReveal }),
		),
	);
}

function FieldRow({ entry, index, multi, store, components, evaluation, onReveal }) {
	const row = () => entry()?.rows[index];
	// Memos, so a new value (every step of a scrub) doesn't rebuild the Control under the pointer: only a change of field,
	// spec or mode does.
	const field = createMemo(() => entry()?.name);
	const spec = createMemo(() => entry()?.field ?? {});
	const nodes = () => row()?.nodes ?? [];
	const primary = () => nodes()[0];
	const mode = createMemo(() => (row()?.expression !== undefined ? "expression" : row()?.wired ? "wire" : "data"));
	const blocked = createMemo(() => nodes().some((id) => blockedInputs(store, evaluation, id).includes(field())));
	const editableWire = createMemo(() => mode() === "wire" && !blocked() && controlFor(spec()) !== "wire");

	const [textSel, setTextSel] = createSignal(textSelection());
	if (STYLE_FIELDS.includes(entry()?.name)) onCleanup(onTextSelection(setTextSel));
	const selectionStyle = () => (STYLE_FIELDS.includes(field()) && nodes().includes(textSel()?.node) ? textSel() : null);

	const [typing, setTyping] = createSignal(false);
	const value = () => {
		const style = selectionStyle()?.selectionStyles[field()];
		if (style?.length === 1 && style[0] !== undefined) return style[0];
		return row()?.value;
	};
	const edit = handleEdit(store, evaluation, `set ${field()}`);
	const applyAll = (val, commit) => {
		const current = selectionStyle();
		if (current) current.apply(field(), val, row()?.value);
		else edit(Object.fromEntries(nodes().map((id) => [id, { [field()]: val }])), commit ? { commit: true } : undefined);
	};
	const change = (val) => applyAll(val, false);
	const commit = (val) => applyAll(val, true);
	onCleanup(() => edit({}, { cancel: true }));

	const saveExpression = (text) => {
		setTyping(false);
		const ops = [];
		const alloc = idAllocator(store.document().edges);
		for (const id of nodes()) {
			const tx = expressionTransaction(store.document(), id, field(), text, alloc);
			ops.push(...tx.operations);
		}
		if (ops.length) store.transact("edit expression", ops);
	};
	const disconnect = (edgeIds) => store.transact("disconnect", edgeIds.map((edgeId) => remove(["edges", edgeId])));
	const scrubbable = () => ["number", "slider"].includes(controlFor(spec())) && (mode() === "data" || editableWire()) && typing() === false && field() !== "weight";

	const control = () => {
		const f = field();
		const s = spec();
		const props = { label: f, value, spec: s, change, commit, onReference: (seed) => setTyping(seed) };
		if (f === "weight" && s.kind === "number") {
			return el(
				"ui-select.control.select",
				{ items: WEIGHT_NAMES.map(([v]) => v), value: () => String(value() ?? ""), "on:valuechange": (e) => commit(e.detail.value === "" ? null : Number(e.detail.value)) },
				h("ui-select-trigger", h("button", { "aria-label": f }, h("ui-select-value"))),
				h("ui-select-content", ...WEIGHT_NAMES.map(([val, name]) => h("ui-select-item", { value: val }, name))),
			);
		}
		if ((f === "align" || f === "fontStyle") && Array.isArray(s.options)) {
			const cur = () => value() ?? s.default;
			return el(
				"div.control.segmented",
				{ role: "radiogroup" },
				...s.options.map((opt) => h("button", { type: "button", role: "radio", title: f === "align" ? `Align ${opt}` : opt, "aria-label": f === "align" ? `Align ${opt}` : opt, "aria-checked": () => String(cur() === opt), classList: () => ({ pressed: cur() === opt, "icon-button": f === "align" }), "on:click": () => cur() !== opt && commit(opt) }, f === "align" ? Icon(`align-${opt}`, 14) : opt)),
			);
		}
		switch (controlFor(s)) {
			case "slider":
			case "number": return NumberControl(props);
			case "select": return SelectControl(props);
			case "switch": return SwitchControl(props);
			case "colour": return ColourControl(props);
			case "text": return s.control === "font" ? FontControl(props) : TextControl(props);
			case "names": return TextControl({ ...props, value: () => (value() ?? []).join(", "), commit: (text) => commit(text.split(",").map((name) => name.trim()).filter(Boolean)) });
			case "json": return JsonControl(props);
			default: return h("span.wire-only", "wire or = only");
		}
	};

	const body = () => {
		if (mode() === "expression" || typing() !== false) {
			return ExpressionEditor({ id: primary(), text: () => row()?.expression ?? "", problem: () => row()?.message ?? null, commit: saveExpression, document: store.document, components, focus: typing() !== false, seed: typing() || "" });
		}
		if (mode() === "wire") {
			const edges = () => row()?.edges ?? [];
			const wire = h(
				"div.wire-chip",
				{ title: () => (blocked() ? "Upstream Handle is blocked" : "Click to reveal source") },
				() => {
					const first = edges()[0];
					if (!first) return null;
					return h("button.chip", { type: "button", "on:click": () => first.from?.node && onReveal(first.from.node) }, first.source);
				},
				h("button.disconnect", { "aria-label": "Disconnect", "on:click": () => disconnect(edges().map((e) => e.id)) }, "×"),
			);
			return editableWire() ? el("div.editable-wire", control(), wire) : wire;
		}
		return control();
	};

	return el(
		"div.field",
		{ classList: () => ({ wired: mode() !== "data", blocked: blocked(), "has-buttons": controlFor(spec()) === "colour" }) },
		h(
			"label.field-name",
			{
				title: () => (multi ? `${field()} (${nodes().length} nodes)` : field()),
				classList: () => ({ hidden: Boolean(GLYPHS[field()]) && scrubbable(), scrub: scrubbable() && store.canEdit() }),
				"on:pointerdown": (event) => scrubbable() && store.canEdit() && scrubber({ value, spec: spec(), change, commit })(event),
			},
			field(),
			() => (multi && entry()?.rows.length > 1 ? h("span.row-count", ` (${nodes().length})`) : null),
		),
		() => body(),
		h("button.expression-toggle", { title: "Edit as an Expression (=)", disabled: () => !store.canEdit(), "on:click": () => (mode() === "expression" ? saveExpression("") : setTyping((open) => (open === false ? "" : false))) }, "="),
	);
}

// Collecting and non-field inputs (e.g. Frame `marks`): ordered wire chips with click-to-reveal, individual ×, and drag reorder.
function Connections({ list, multi, store, onReveal }) {
	const [dragging, setDragging] = createSignal(null);
	const [over, setOver] = createSignal(null);
	const index = (id) => list.edges.findIndex((edge) => edge.id === id);
	const side = (id) => (index(dragging()) < index(id) ? "after" : "before");
	const end = () => (setDragging(null), setOver(null));
	const drop = (target) => {
		const dragged = dragging();
		end();
		if (dragged === null || dragged === target) return;
		const ids = list.edges.map((edge) => edge.id);
		ids.splice(ids.indexOf(target), 0, ...ids.splice(ids.indexOf(dragged), 1));
		const ops = orderEdges(store.document(), ids);
		if (ops.length) store.transact("reorder wires", ops);
	};
	return el(
		"section.group.connections",
		h("div.connections-label", multi ? `${list.node} · ${list.input}` : list.input),
		h(
			"ol.connection-rows",
			list.edges.map((edge, i) =>
				el(
					"li.connection-row",
					{
						draggable: list.collect && list.edges.length > 1,
						classList: () => ({
							dragging: dragging() === edge.id,
							"drop-before": over() === edge.id && dragging() !== edge.id && side(edge.id) === "before",
							"drop-after": over() === edge.id && dragging() !== edge.id && side(edge.id) === "after",
						}),
						"on:dragstart": (e) => {
							e.dataTransfer.effectAllowed = "move";
							setDragging(edge.id);
						},
						"on:dragend": end,
						"on:dragover": (e) => (e.preventDefault(), setOver(edge.id)),
						"on:drop": (e) => (e.preventDefault(), drop(edge.id)),
					},
					list.collect && list.edges.length > 1 ? h("span.connection-grip", { title: "Drag to reorder" }, "⋮⋮") : null,
					list.collect ? h("span.connection-index", String(i + 1)) : null,
					h(
						"div.wire-chip",
						h("button.chip", { type: "button", title: "Click to reveal source", "on:click": () => edge.from?.node && onReveal(edge.from.node) }, edge.source),
						h("button.disconnect", { type: "button", "aria-label": "Disconnect", "on:click": () => store.canEdit() && store.transact("disconnect", [remove(["edges", edge.id])]) }, "×"),
					),
				),
			),
			!list.edges.length ? h("li.connection-empty", "No wires connected") : null,
		),
	);
}
