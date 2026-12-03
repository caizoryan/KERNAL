// The Inspector: the selected node's name and one row per schema field, each a Control by field kind (app/inspector/controls.js),
// or a Wire chip, or an Expression editor when the input is fed by one. Fields sit in collapsible groups. Every edit is one
// Transaction; a scrub or slider drag previews live and sends once when it ends.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { renameNode, remove, formatReference, idAllocator } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { controlFor, inputSource, expressionTransaction, GLYPHS } from "./inspector/controls.js";
import { ColourControl, FontControl, NumberControl, SelectControl, SwitchControl, TextControl, scrubber } from "./inspector/controls-view.js";
import { blockedInputs, handleEdit } from "./handle-edit.js";
import { onTextSelection, textSelection } from "../sdk/text-editor/selection.js";
import { STYLE_FIELDS } from "../sdk/runs.js";
import { ComponentIcon } from "./component-icon.js";
import { ExpressionEditor } from "./inspector/expression-editor.js";

// Two group lists with the same groups holding the same fields and field specs.
const sameGroups = (a, b) => a.length === b.length && a.every(([name, fields], i) => name === b[i][0] && fields.length === b[i][1].length && fields.every(([field, spec], j) => field === b[i][1][j][0] && spec === b[i][1][j][1]));

const failed = (error) => toast({ title: error.message, type: "error" });

// The node the Inspector shows: the only selected one, else the Spotlight, else none.
export const inspected = (view) => (view.selection.nodes.length === 1 ? view.selection.nodes[0] : view.selection.nodes.length === 0 ? view.spotlight : null);

export function Inspector({ store, components, evaluation }) {
	const id = createMemo(() => inspected(store.view()));
	return el(
		"aside.inspector",
		h(Show, { when: () => id() && store.document()?.nodes[id()] && id(), keyed: true, fallback: h("p.empty", () => (store.view().selection.nodes.length > 1 ? `${store.view().selection.nodes.length} nodes selected` : "Select a node to edit it.")) }, () => NodeInspector({ id, store, components, evaluation })),
	);
}

function NodeInspector({ id, store, components, evaluation }) {
	const node = () => store.document().nodes[id()];
	const componentName = createMemo(() => node()?.component);
	const component = createMemo(() => components()[componentName()]);
	const groups = createMemo(() => {
		const dynamic = evaluation()?.results[id()]?.component?.relation === "function-call" ? evaluation().results[id()].component.inputs : {};
		const fields = Object.entries({ ...component()?.schema, ...dynamic }).filter(([, field]) => !field.hidden);
		const named = new Map([[null, []]]); // the fields of no group first, under no header
		for (const [field, spec] of fields) named.set(spec.group ?? null, [...(named.get(spec.group ?? null) ?? []), [field, spec]]);
		return [...named].filter(([, list]) => list.length);
	}, [], { equals: sameGroups }); // a new evaluation (every scrub step) must not rebuild the rows mid-gesture
	const rename = (to) => {
		try {
			const tx = renameNode(store.document(), id(), to);
			if (tx.operations.length) store.transact(tx.name, tx.operations, { rename: tx.rename });
		} catch (error) {
			failed(error);
		}
	};
	return el(
		"div.node-inspector",
		{ "data-node": id },
		h("div.node-header", ComponentIcon({ name: componentName, version: () => store.document()?.components?.[componentName()], component }), h("div.node-head-text", h("ui-input.node-name", h("input", { "aria-label": "Node name", value: id, "on:change": (e) => rename(e.currentTarget.value) })), h("p.node-kind", componentName))),
		h(Show, { when: () => component(), fallback: h("p.empty", "This component is not loaded.") }, () => el("div.groups", h(For, { each: groups }, ([name, fields]) => Group({ name, fields, id, store, components, evaluation })))),
	);
}

// A section of fields, as v1's: "▾ Transform", a header that folds it (each viewer's folds kept in this browser). The fields of
// no group come first with no header.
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
	} catch {
		// storage off: the fold lasts until reload
	}
}

function Group({ name, fields, id, store, components, evaluation }) {
	const rows = () => el("div.fields", h(For, { each: () => fields }, ([field, spec]) => FieldRow({ id, field, spec, store, components, evaluation })));
	if (name === null) return el("section.group.ungrouped", rows());
	const open = () => !folded().has(name);
	return el(
		"section.group",
		{ "attr:data-group": name, classList: () => ({ folded: !open() }) },
		h("button.group-header", { type: "button", "aria-expanded": () => String(open()), title: () => `${open() ? "Fold" : "Show"} ${name}`, "on:click": () => toggleFolded(name) }, h("span.group-arrow", { "aria-hidden": "true" }, () => (open() ? "▾" : "▸")), name),
		h(Show, { when: open }, rows),
	);
}

function FieldRow({ id, field, spec, store, components, evaluation }) {
	const result = () => evaluation()?.results[id()];
	const source = createMemo(() => inputSource(store.document(), id(), field, result()?.broken));
	const mode = createMemo(() => source().mode);
	const blocked = createMemo(() => blockedInputs(store, evaluation, id()).includes(field));
	const editableWire = createMemo(() => mode() === "wire" && result()?.wired?.includes(field) && !blocked() && controlFor(spec) !== "wire");
	const [selection, setSelection] = createSignal(textSelection());
	if (STYLE_FIELDS.includes(field)) onCleanup(onTextSelection(setSelection));
	const selectionStyle = () => STYLE_FIELDS.includes(field) && selection()?.node === id() ? selection() : null;
	const baseValue = () => result()?.inputs?.[field] ?? store.document().nodes[id()]?.data?.[field] ?? spec.default;
	const [typing, setTyping] = createSignal(false); // the `=` editor opened on a field that has no Expression yet: false, or what it starts with ("", "@", "#")
	const value = () => {
		const data = store.document().nodes[id()]?.data;
		const style = selectionStyle()?.selectionStyles[field];
		if (style?.length === 1 && style[0] !== undefined) return style[0];
		return (mode() === "data" ? spec.displayValue?.(data) : undefined) ?? result()?.inputs?.[field] ?? data?.[field] ?? spec.default;
	};
	const edit = handleEdit(store, evaluation, `set ${field}`);
	const change = (value) => {
		const current = selectionStyle();
		if (current) current.apply(field, value, baseValue());
		else edit({ [id()]: { [field]: value } });
	};
	const commit = (value) => {
		const current = selectionStyle();
		if (current) current.apply(field, value, baseValue());
		else edit({ [id()]: { [field]: value } }, { commit: true });
	};
	onCleanup(() => edit({}, { cancel: true }));
	const saveExpression = (text) => {
		setTyping(false);
		const tx = expressionTransaction(store.document(), id(), field, text, idAllocator(store.document().edges));
		if (tx.operations.length) store.transact("edit expression", tx.operations);
	};
	const disconnect = () => store.transact("disconnect", source().edges.map((edge) => remove(["edges", edge.id])));
	const scrubbable = () => ["number", "slider"].includes(controlFor(spec)) && (mode() === "data" || editableWire()) && typing() === false;
	const control = () => {
		const props = { label: field, value, spec, change, commit, onReference: (seed) => setTyping(seed) };
		switch (controlFor(spec)) {
			case "slider": // a bounded number too, as v1's Inspector: min and max hold while scrubbing
			case "number": return NumberControl(props);
			case "select": return SelectControl(props);
			case "switch": return SwitchControl(props);
			case "colour": return ColourControl(props);
			case "text": return spec.control === "font" ? FontControl(props) : TextControl(props);
			case "names": return TextControl({ ...props, value: () => (value() ?? []).join(", "), commit: (text) => commit(text.split(",").map((name) => name.trim()).filter(Boolean)) });
			default: return h("span.wire-only", "wire or = only");
		}
	};
	const body = () => {
		if (mode() === "expression" || typing() !== false) return ExpressionEditor({ id: id(), text: () => (source().mode === "expression" ? source().text : ""), problem: () => source().error, commit: saveExpression, document: store.document, components, focus: typing() !== false, seed: typing() || "" });
		if (mode() === "wire") {
			const wire = h("div.wire-chip", { title: () => blocked() ? "Upstream Handle is blocked" : "Wired input" },
				() => source().edges.map((edge) => h("span.chip", formatReference({ node: edge.from.node, output: edge.from.output }))),
				h("button.disconnect", { "aria-label": "Disconnect", "on:click": disconnect }, "×"));
			return editableWire() ? el("div.editable-wire", control(), wire) : wire;
		}
		return control();
	};
	return el(
		"div.field",
		{ classList: () => ({ wired: mode() !== "data", blocked: blocked(), "has-buttons": controlFor(spec) === "colour" }) },
		// The name labels the row; a number's name is its scrub handle (the Transform fields scrub from their glyph instead).
		h("label.field-name", {
			title: field,
			classList: () => ({ hidden: Boolean(GLYPHS[field]) && scrubbable(), scrub: scrubbable() && store.canEdit() }),
			"on:pointerdown": (event) => scrubbable() && store.canEdit() && scrubber({ value, spec, change, commit })(event),
		}, field),
		() => body(),
		h("button.expression-toggle", { title: "Edit as an Expression (=)", disabled: () => !store.canEdit(), "on:click": () => (source().mode === "expression" ? saveExpression("") : setTyping((open) => (open === false ? "" : false))) }, "="),
	);
}
