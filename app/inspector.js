// The Inspector: the selected node's name and one row per schema field, each a Control by field kind (app/inspector/controls.js),
// or a Wire chip, or an Expression editor when the input is fed by one. Fields sit in collapsible groups. Every edit is one
// Transaction; a scrub or slider drag previews live and sends once when it ends.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, createSignal, For, Show } from "solid-js";
import { renameNode, remove, formatReference, idAllocator } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { controlFor, inputSource, dataOperations, expressionTransaction } from "./inspector/controls.js";
import { ColourControl, NumberControl, SelectControl, SliderControl, SwitchControl, TextControl } from "./inspector/controls-view.js";
import { ExpressionEditor } from "./inspector/expression-editor.js";

const failed = (error) => toast({ title: error.message, type: "error" });

// The node the Inspector shows: the only selected one, else the Spotlight, else none.
export const inspected = (view) => (view.selection.nodes.length === 1 ? view.selection.nodes[0] : view.selection.nodes.length === 0 ? view.spotlight : null);

export function Inspector({ store, components, evaluation }) {
	const id = createMemo(() => inspected(store.view()));
	return el(
		"aside.inspector",
		h(Show, { when: () => id() && store.document()?.nodes[id()], keyed: false, fallback: h("p.empty", () => (store.view().selection.nodes.length > 1 ? `${store.view().selection.nodes.length} nodes selected` : "Select a node to edit it.")) }, () => NodeInspector({ id, store, components, evaluation })),
	);
}

function NodeInspector({ id, store, components, evaluation }) {
	const node = () => store.document().nodes[id()];
	const componentName = createMemo(() => node()?.component);
	const component = createMemo(() => components()[componentName()]);
	const groups = createMemo(() => {
		const fields = Object.entries(component()?.schema ?? {});
		const named = new Map();
		for (const [field, spec] of fields) named.set(spec.group ?? "Fields", [...(named.get(spec.group ?? "Fields") ?? []), [field, spec]]);
		return [...named];
	});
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
		h("div.node-header", h("span.node-icon", () => (componentName() ?? "?").split("/").pop()[0]), h("div.node-head-text", h("ui-input.node-name", h("input", { "aria-label": "Node name", value: id, "on:change": (e) => rename(e.currentTarget.value) })), h("p.node-kind", componentName))),
		h(Show, { when: () => component(), fallback: h("p.empty", "This component is not loaded.") }, () => el("div.groups", h(For, { each: groups }, ([name, fields]) => Group({ name, fields, id, store, components, evaluation })))),
	);
}

function Group({ name, fields, id, store, components, evaluation }) {
	return el(
		"ui-collapsible.group",
		{ open: true, "attr:data-group": name },
		h("ui-collapsible-trigger", h("button", name)),
		h("ui-collapsible-panel.fields", h(For, { each: () => fields }, ([field, spec]) => FieldRow({ id, field, spec, store, components, evaluation }))),
	);
}

function FieldRow({ id, field, spec, store, components, evaluation }) {
	const result = () => evaluation()?.results[id()];
	const source = createMemo(() => inputSource(store.document(), id(), field, result()?.broken));
	const [typing, setTyping] = createSignal(false); // the `=` editor opened on a field that has no Expression yet: false, or what it starts with ("", "@", "#")
	const value = () => result()?.inputs?.[field] ?? store.document().nodes[id()]?.data?.[field] ?? spec.default;
	const set = (v) => dataOperations(store.document(), id(), field, v);
	const change = (v) => store.preview(set(v));
	const commit = (v) => store.transact(`set ${field}`, set(v));
	const saveExpression = (text) => {
		setTyping(false);
		const tx = expressionTransaction(store.document(), id(), field, text, idAllocator(store.document().edges));
		if (tx.operations.length) store.transact("edit expression", tx.operations);
	};
	const disconnect = () => store.transact("disconnect", source().edges.map((edge) => remove(["edges", edge.id])));
	const control = () => {
		const props = { label: field, value, spec, change, commit, onReference: (seed) => setTyping(seed) };
		switch (controlFor(spec)) {
			case "slider": return SliderControl(props);
			case "number": return NumberControl(props);
			case "select": return SelectControl(props);
			case "switch": return SwitchControl(props);
			case "colour": return ColourControl(props);
			case "text": return TextControl(props);
			default: return h("span.wire-only", "wire or = only");
		}
	};
	const body = () => {
		const mode = source().mode;
		if (mode === "expression" || typing()) return ExpressionEditor({ id: id(), text: () => (source().mode === "expression" ? source().text : ""), problem: () => source().error, commit: saveExpression, document: store.document, components, focus: typing() !== false, seed: typing() || "" });
		if (mode === "wire") return el("div.wire-chip", ...source().edges.map((edge) => h("span.chip", formatReference({ node: edge.from.node, output: edge.from.output }))), h("button.disconnect", { "aria-label": "Disconnect", "on:click": disconnect }, "×"));
		return control();
	};
	return el(
		"div.field",
		{ classList: () => ({ wired: source().mode !== "data", "has-buttons": controlFor(spec) === "colour" }) },
		h("label.field-name", { classList: () => ({ hidden: controlFor(spec) === "number" && source().mode === "data" && !typing() }) }, field),
		() => body(),
		h("button.expression-toggle", { title: "Edit as an Expression (=)", disabled: () => !store.canEdit(), "on:click": () => (source().mode === "expression" ? saveExpression("") : setTyping((open) => (open === false ? "" : false))) }, "="),
	);
}
