// The Outline (Tune mode, ported from v1 app/outline.js): lists every node that feeds the Spotlight Frame,
// grouped by component or steps from the Frame, sorted by tunable fields, name, or nearness, with each node's
// component Display rendered inline under its row.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, For, Show, untrack } from "solid-js";
import { outlineView, pickView } from "../engine/index.js";
import { FRAME, GROUP_BY, OUTLINE, SORT_BY, outline } from "./outline-items.js";
import { ComponentIcon } from "./component-icon.js";
import { NodeDisplay } from "./node-display.js";

const GROUP_LABELS = { component: "component", steps: "steps from the Frame" };
const SORT_LABELS = { fields: "tunable fields", name: "name", steps: "nearness to the Frame" };
const same = { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) };
const sameOutline = (a, b) => a === b || (a.groupBy === b.groupBy && a.sortBy === b.sortBy && a.folded.length === b.folded.length && a.folded.every((k, i) => k === b.folded[i]));

const Picker = (name, options, labels, value, setValue) =>
	el(
		"ui-select.picker",
		{ items: options, value, "on:valuechange": (e) => setValue(e.detail.value) },
		h("ui-select-trigger", h("button", { "aria-label": name }, h("span.picker-name", `${name}: `), h("ui-select-value"))),
		h("ui-select-content", ...options.map((option) => h("ui-select-item", { value: option }, labels[option] ?? option))),
	);

export function Outline({ store, components, evaluation }) {
	const view = store.view;
	const settings = createMemo(() => ({ ...OUTLINE, ...view().outline }), undefined, { equals: sameOutline });
	const selection = createMemo(() => view().selection.nodes, [], same);
	const spotlight = createMemo(() => view().spotlight);
	const change = (patch) => store.updateView((v) => outlineView(v, patch));
	const frame = createMemo(() => {
		const nodes = store.document()?.nodes ?? {};
		const spot = spotlight();
		if (spot && nodes[spot]?.component === FRAME) return spot;
		const selected = selection().filter((id) => nodes[id]?.component === FRAME);
		return selected.length === 1 ? selected[0] : null;
	});
	const groups = createMemo(() => outline(store.document() ?? { nodes: {} }, components(), frame(), settings()));
	const keys = createMemo(() => groups().map((g) => g.key), [], same);
	const group = (key) => groups().find((g) => g.key === key);
	const folded = (key) => settings().folded.includes(key);
	const fold = (key) => {
		const list = settings().folded;
		change({ folded: list.includes(key) ? list.filter((k) => k !== key) : [...list, key] });
	};
	const pick = (event, ids) => store.updateView((v) => pickView(v, { nodes: ids, edges: [] }, { toggle: event.shiftKey }));

	const groupList = h(For, { each: keys }, (key) => {
		const nodes = () => group(key)?.nodes ?? [];
		const ids = createMemo(() => nodes().map((row) => row.id), [], same);
		const row = (id) => nodes().find((other) => other.id === id);
		const rowList = h(
			"ul",
			h(For, { each: ids }, (id) => {
				const node = () => store.document()?.nodes[id];
				const compName = () => row(id)?.component ?? node()?.component;
				const display = () => (compName() !== FRAME ? (evaluation()?.results[id]?.component?.display ?? components()?.[compName()]?.display) : null);
				return h(
					"li",
					h(
						"button.outline-row",
						{
							type: "button",
							"data-row": id,
							classList: () => ({ selected: selection().includes(id), untunable: row(id)?.fields === 0 }),
							title: () => `${id} (${compName()})`,
							"on:click": (event) => pick(event, [id]),
						},
						() => ComponentIcon({ name: compName, version: () => store.document()?.components?.[compName()], component: () => components()?.[compName()], size: 16 }),
						h("span.outline-row-name", id),
						h("span.outline-row-component", () => (settings().groupBy === "component" ? "" : compName())),
					),
					// Untracked, built once per row so live evaluation updates don't destroy an active Display drag.
					untrack(() => {
						const fn = display();
						return fn ? h("div.outline-display", { classList: () => ({ selected: selection().includes(id) }) }, NodeDisplay({ id, display: fn, store, evaluation })) : null;
					}),
				)();
			}),
		)();
		return h(
			"section.outline-group",
			{ classList: () => ({ folded: folded(key), untunable: nodes().every((other) => other.fields === 0) }) },
			h(
				"div.outline-group-header",
				h(
					"button.outline-fold",
					{ type: "button", "aria-expanded": () => String(!folded(key)), title: () => (folded(key) ? "Show this group" : "Fold this group"), "on:click": () => fold(key) },
					() => (folded(key) ? "▸" : "▾"),
				),
				h(
					"button.outline-group-name",
					{ type: "button", title: "Select every node in this group (⇧ toggles them)", "on:click": (event) => pick(event, ids()) },
					h("span", () => group(key)?.label),
					h("span.outline-count", () => nodes().length),
				),
			),
			h(Show, { when: () => !folded(key) }, () => rowList),
		)();
	})();

	return el(
		"aside.outline",
		h(
			"div.outline-head",
			h("div.outline-title", () => (frame() ? ["Outline of ", h("b", frame())] : "Outline")),
			h("div.outline-pickers", Picker("Group", GROUP_BY, GROUP_LABELS, () => settings().groupBy, (groupBy) => change({ groupBy })), Picker("Sort", SORT_BY, SORT_LABELS, () => settings().sortBy, (sortBy) => change({ sortBy }))),
		),
		h(
			"div.outline-body",
			h(Show, { when: () => groups().length > 0, fallback: h("p.outline-hint", "Click a Frame to see what feeds it.") }, () => groupList),
		),
	);
}
