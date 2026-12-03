// The Outline (Tune mode): every node in a <ui-tree>, in a floating card with Group and Sort selects as v1 had. Choosing a
// node selects it on the Board.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js";
import { selectView } from "../engine/index.js";
import { GROUPS, SORTS, outlineItems } from "./outline-items.js";
import { ComponentIcon } from "./component-icon.js";

const Picker = (name, options, value, setValue) =>
	el("ui-select.picker", { items: options, value, "on:valuechange": (e) => setValue(e.detail.value) }, h("ui-select-trigger", h("button", { "aria-label": name }, h("span.picker-name", `${name}: `), h("ui-select-value"))), h("ui-select-content"));

export function Outline({ store, components }) {
	const [group, setGroup] = createSignal("container");
	const [sort, setSort] = createSignal("document");
	const items = createMemo(() => outlineItems(store.document() ?? { nodes: {} }, components(), { group: group(), sort: sort() }));
	const tree = el("ui-tree.outline", { "aria-label": "Nodes", "on:valuechange": (e) => e.detail.value && !e.detail.value.startsWith("group:") && store.updateView((v) => selectView(v, { nodes: [e.detail.value], edges: [] })) });
	createEffect(() => (tree.items = items()));
	// ui-tree draws text labels; each node's row gets its component's icon in front, as v1's Outline rows had.
	const withIcons = () => {
		for (const label of tree.querySelectorAll("ui-tree-item-label")) {
			const name = store.document()?.nodes[label.parentElement?.getAttribute("value")]?.component;
			if (!name || label.querySelector(".node-icon")) continue;
			label.prepend(ComponentIcon({ name: () => name, version: () => store.document()?.components?.[name], component: () => components()[name], size: 16 }));
		}
	};
	const rows = new MutationObserver(withIcons);
	rows.observe(tree, { childList: true, subtree: true });
	onCleanup(() => rows.disconnect());
	createEffect(() => (tree.value = store.view().selection.nodes[0] ?? null));
	return el(
		"aside.outline",
		h("div.outline-pickers", Picker("Group", GROUPS, group(), setGroup), Picker("Sort", SORTS, sort(), setSort)),
		h(Show, { when: () => store.view().selection.nodes.length === 0 }, () => h("p.outline-hint", "Click a Frame to see what feeds it.")),
		tree,
	);
}
