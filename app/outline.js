// The Outline: the panel on the left in tune mode, with a row for every node that feeds the
// Spotlight Frame. What it lists comes from the DOM-free model in /core/outline.js. Two dropdowns
// head it (group by, sort by); groups fold with their chevron, and a group's name selects every node
// in it. Clicking a row selects its node, ⇧-click toggles it, so the Inspector edits what is picked.
// A node with a Display shows it under its row, so a slider or a preview is at hand without the Board.
// The panel is clear: its settings and each group are containers of their own. Dragging its right
// edge sets its width. How it is grouped, sorted and folded, and how wide it is, is view state (`view.outline`).

import h from "solid-js/h";
import { For, Show, createEffect, createMemo, untrack } from "solid-js";
import { GROUP_BY, OUTLINE, SORT_BY, outline } from "/core/outline.js";
import { Icon } from "./icon.js";

const MIN_WIDTH = 180; // as .outline's min-width
const GROUP_LABELS = { component: "component", steps: "steps from the Frame" };
const SORT_LABELS = { fields: "tunable fields", name: "name", steps: "nearness to the Frame" };

export function Outline({ document, components, frame, settings, setSettings, selection, select, display = () => null }) {
	const current = () => ({ ...OUTLINE, ...settings() });
	const change = (changes) => setSettings({ ...current(), ...changes });
	const groups = createMemo(() => outline(document(), components, frame(), current()));
	// Keyed by group key and node id, so a row or a group survives a regrouping it is still part of.
	const same = { equals: (a, b) => a.length === b.length && a.every((item, i) => item === b[i]) };
	const keys = createMemo(() => groups().map((group) => group.key), [], same);
	const group = (key) => groups().find((other) => other.key === key);
	const folded = (key) => current().folded.includes(`${current().groupBy}:${key}`);
	const fold = (key) => {
		const name = `${current().groupBy}:${key}`;
		change({ folded: folded(key) ? current().folded.filter((other) => other !== name) : [...current().folded, name] });
	};
	const toggle = (ids) => {
		const all = ids.every((id) => selection().includes(id));
		return all ? selection().filter((id) => !ids.includes(id)) : [...new Set([...selection(), ...ids])];
	};
	const pick = (event, ids) => select(event.shiftKey ? toggle(ids) : ids);

	const dropdown = (label, name, options, labels) =>
		h(
			"label.outline-choice",
			h("span", label),
			h(
				"select",
				{ onChange: (event) => change({ [name]: event.currentTarget.value }) },
				options.map((option) => h("option", { value: option, selected: () => current()[name] === option }, labels[option]))
			)
		);

	// The right edge: dragged, it sets the width (view state), kept between the CSS min and max widths.
	let panel;
	const onResizeDown = (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const grip = event.currentTarget;
		const start = { x: event.clientX, width: panel.offsetWidth };
		grip.setPointerCapture(event.pointerId);
		grip.classList.add("dragging");
		const move = (e) => change({ width: Math.round(Math.max(MIN_WIDTH, start.width + e.clientX - start.x)) });
		const end = () => {
			grip.classList.remove("dragging");
			grip.removeEventListener("pointermove", move);
			grip.removeEventListener("pointerup", end);
			grip.removeEventListener("pointercancel", end);
		};
		grip.addEventListener("pointermove", move);
		grip.addEventListener("pointerup", end);
		grip.addEventListener("pointercancel", end);
	};

	let body;
	// A node selected elsewhere (a click on its marks in a Frame) is brought into sight.
	createEffect(() => {
		const id = selection().at(-1);
		groups();
		if (id) queueMicrotask(() => body?.querySelector(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }));
	});

	return h(
		"div.outline",
		{
			ref: (element) => (panel = element),
			style: () => (current().width ? { width: `${current().width}px` } : {}),
			onPointerDown: (event) => event.stopPropagation(),
			onWheel: (event) => event.stopPropagation(),
		},
		h("div.outline-resize", { title: "Drag to resize the Outline", onPointerDown: onResizeDown }),
		h(
			"div.outline-head",
			h("div.outline-title", () => (frame() ? ["Outline of ", h("b", frame())] : "Outline")),
			dropdown("group by", "groupBy", GROUP_BY, GROUP_LABELS),
			dropdown("sort by", "sortBy", SORT_BY, SORT_LABELS)
		),
		h(
			"div.outline-body",
			{ ref: (element) => (body = element) },
			h(Show, { when: () => groups().length > 0, fallback: h("p.outline-hint", "Click a Frame to see what feeds it.") }, () =>
				h(For, { each: keys }, (key) => {
					const nodes = () => group(key)?.nodes ?? [];
					const ids = createMemo(() => nodes().map((row) => row.id), [], same);
					const row = (id) => nodes().find((other) => other.id === id);
					return h(
						"section.outline-group",
						{ classList: () => ({ folded: folded(key), untunable: nodes().every((other) => other.fields === 0) }) },
						h(
							"div.outline-group-header",
							h(
								"button.outline-fold",
								{ type: "button", onClick: () => fold(key), "aria-expanded": () => String(!folded(key)), title: () => (folded(key) ? "Show this group" : "Fold this group") },
								() => (folded(key) ? "▸" : "▾")
							),
							h(
								"button.outline-group-name",
								{ type: "button", title: "Select every node in this group (⇧ adds them)", onClick: (event) => pick(event, ids()) },
								h("span", () => group(key)?.label),
								h("span.outline-count", () => nodes().length)
							)
						),
						h(Show, { when: () => !folded(key) }, () =>
							h(
								"ul",
								h(For, { each: ids }, (id) =>
									h(
										"li",
										h(
											"button.outline-row",
											{
												type: "button",
												"data-row": id,
												classList: () => ({ selected: selection().includes(id), untunable: row(id)?.fields === 0 }),
												title: () => `${id} (${row(id)?.component})`,
												onClick: (event) => pick(event, [id]),
											},
											() => Icon(components[row(id)?.component], 16),
											h("span.outline-row-name", id),
											h("span.outline-row-component", () => (current().groupBy === "component" ? "" : row(id)?.component))
										),
										// Untracked, and built once per row: rebuilding a Display mid-gesture would drop it.
										untrack(() => {
											const shown = display(id);
											return shown ? h("div.outline-display", { classList: () => ({ selected: selection().includes(id) }) }, shown) : null;
										})
									)
								)
							)
						)
					);
				})
			)
		)
	);
}
