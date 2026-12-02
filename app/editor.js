// The editor around the Board: the toolbar (mode, filters, Spotlight), the Outline and Inspector in <ui-resizable> panels,
// the <ui-command> bar and the static Radial Menu (both from one Command list, app/commands.js), shortcuts and what each
// Command does. Used by app/main.js for an open Document.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { applyOperations, duplicateNodes, filterView, idAllocator, insert, modeView, panelsView, pullOutOfContainer, resetView, selectView, toggleFilter, toggleSpotlightView, FOCUS_FILTERS, WIRE_FILTERS } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { Board, deleteSelection } from "./board.js";
import { Inspector } from "./inspector.js";
import { Outline } from "./outline.js";
import { commandFor, commandList, radialMenu } from "./commands.js";
import { DEAD_ZONE, RING_RADIUS, wedgeCentre } from "./radial-geometry.js";
import { Icon } from "./icons.js";
import { toBoard } from "./board/gestures.js";
import { ThemeSwitch } from "./theme.js";
import { EdgeShapeSwitch } from "./edge-shape.js";

const cycle = (list, current) => list[(list.indexOf(current) + 1) % list.length];
const typing = (target) => target?.closest?.("input, textarea, select, [contenteditable]");

// core: what the server offers ({ "core/x": { version } }), so a Document can add a component it does not hold yet.
export function Editor({ store, evaluation, components, failures, core }) {
	const [radial, setRadial] = createSignal(false);
	const [bar, setBar] = createSignal(false);
	const view = store.view;
	const offered = createMemo(() => ({ ...Object.fromEntries(Object.keys(core).map((name) => [name, true])), ...Object.fromEntries(Object.keys(store.document()?.components ?? {}).map((name) => [name, true])) }));
	const commands = createMemo(() => commandList(offered()));
	const selected = () => view().selection.nodes.filter((id) => store.document()?.nodes[id]);
	const change = (fn) => store.updateView(fn);
	const send = (tx) => tx.operations.length && store.transact(tx.name, tx.operations);

	function addNode(name) {
		const document = store.document();
		const short = name.split("/")[1];
		let n = 1;
		while (document.nodes[`${short}${n}`]) n++;
		const id = `${short}${n}`;
		const rect = globalThis.document.querySelector(".board")?.getBoundingClientRect() ?? { left: 0, top: 0, width: 600, height: 400 };
		const at = toBoard(view(), { x: rect.left, y: rect.top }, { x: rect.left + rect.width / 2 - 80, y: rect.top + rect.height / 2 - 40 });
		const operations = [...(document.components?.[name] === undefined && core[name] ? [insert(["components", name], core[name].version)] : []), insert(["nodes", id], { component: name, x: Math.round(at.x), y: Math.round(at.y), data: {} })];
		store.transact(`add ${short}`, operations);
		change((v) => selectView(v, { nodes: [id], edges: [] }));
	}

	const actions = {
		undo: () => store.undo(),
		delete: () => send(deleteSelection(store.document(), view().selection)),
		duplicate: () => {
			if (!selected().length) return;
			const { transaction, ids } = duplicateNodes(store.document(), selected(), { dx: 32, dy: 32, alloc: idAllocator({ ...store.document().nodes, ...store.document().edges }) });
			store.transact(transaction.name, transaction.operations);
			change((v) => selectView(v, { nodes: ids, edges: [] }));
		},
		"select-all": () => change((v) => selectView(v, { nodes: Object.keys(store.document().nodes), edges: [] })),
		"pull-out": () => send(pullOutOfContainer(store.document(), components(), selected())),
		"mode-graph": () => change((v) => modeView(v, "graph")),
		"mode-tune": () => change((v) => modeView(v, "tune")),
		spotlight: () => selected().length && change((v) => toggleSpotlightView(v, selected()[0])),
		wires: () => change((v) => filterView(v, { wires: cycle(WIRE_FILTERS, v.filters.wires) })),
		ports: () => change((v) => toggleFilter(v, "ports")),
		"frames-only": () => change((v) => toggleFilter(v, "framesOnly")),
		"bare-frames": () => change((v) => toggleFilter(v, "bareFrames")),
		focus: () => change((v) => filterView(v, { focus: cycle(FOCUS_FILTERS, v.filters.focus) })),
		"toggle-inspector": () => change((v) => panelsView(v, { inspector: !v.panels.inspector })),
		"toggle-outline": () => change((v) => panelsView(v, { outline: !v.panels.outline })),
		"reset-view": () => change(resetView),
	};
	const perform = (id) => {
		setRadial(false);
		setBar(false);
		try {
			if (id.startsWith("add:")) addNode(id.slice(4));
			else actions[id]?.();
		} catch (error) {
			toast({ title: error.message, type: "error" });
		}
	};

	onMount(() => {
		const keydown = (event) => {
			if (event.defaultPrevented || typing(event.target) || event.target.closest?.("[role=dialog]")) return;
			if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || event.key === "/") return event.preventDefault(), setBar(true);
			if (event.key === "r" && !event.metaKey && !event.ctrlKey) return event.preventDefault(), openRadial();
			const command = commandFor(commands(), event);
			if (command) event.preventDefault(), perform(command.id);
		};
		globalThis.document.addEventListener("keydown", keydown);
		onCleanup(() => globalThis.document.removeEventListener("keydown", keydown));
	});

	// Right-click anywhere on the Board opens the Radial Menu there; R opens it at the last place the pointer was.
	let lastPointer = { x: globalThis.innerWidth / 2, y: globalThis.innerHeight / 2 };
	const openRadial = (at = lastPointer) => (menu.place(at), setRadial(true));
	const board = Board({ store, evaluation, components, failures });
	const menu = RadialMenu({ open: radial, setOpen: setRadial, commands, perform });
	board.addEventListener("pointermove", (event) => (lastPointer = { x: event.clientX, y: event.clientY }));
	// After the event: the dialog would take this very contextmenu for an outside press and close at once.
	board.addEventListener("contextmenu", (event) => setTimeout(openRadial, 0, { x: event.clientX, y: event.clientY }));
	const outline = createMemo(() => view().panels.outline);
	const inspector = createMemo(() => view().panels.inspector);
	// The panels float over the full-width Board: <ui-resizable> lays the Outline, a clear middle and the Inspector out across it,
	// and only the cards (and the handles between) take the pointer.
	const panels = createMemo(() => {
		const sized = (size, ...children) => h("ui-resizable-panel", { "default-size": size, "min-size": "240px" }, ...children);
		return el(
			"ui-resizable.panels",
			...(outline() ? [sized("300px", Outline({ store, components })), h("ui-resizable-handle", { "aria-label": "Resize Outline" })] : []),
			h("ui-resizable-panel.clear", { "min-size": 10 }),
			...(inspector() ? [h("ui-resizable-handle", { "aria-label": "Resize Inspector" }), sized("354px", Inspector({ store, components, evaluation }))] : []),
		);
	});
	return el("div.editor", board, () => panels(), ...Chrome({ view, perform, canEdit: store.canEdit }), menu, CommandBar({ open: bar, setOpen: setBar, commands, perform }));
}

const tool = (perform, id, label, pressed, extra = {}) => h("button.tool", { type: "button", "aria-pressed": pressed, "on:click": () => perform(id), ...extra }, label);

// The chrome floats over the Board as v1's did: Outline and Spotlight top left, edge shape, theme and Inspector top right, the mode
// switch (v1's glyphs: ✎ edit, ≡ tune) bottom centre, the view filters bottom right.
function Chrome({ view, perform, canEdit }) {
	const f = () => view().filters;
	const mode = (id, glyph, title, name) => h("button", { type: "button", title, "aria-label": title, "aria-pressed": () => view().mode === name, "on:click": () => perform(id) }, glyph);
	return [
		el("div.card.chrome-left", tool(perform, "toggle-outline", "Outline", () => view().panels.outline), tool(perform, "spotlight", "Spotlight", () => view().spotlight !== null), h("span.view-only", () => (canEdit() ? "" : "view only"))),
		el("div.card.chrome-right", EdgeShapeSwitch(), ThemeSwitch(), tool(perform, "toggle-inspector", "Inspector", () => view().panels.inspector)),
		el("div.mode-switch", mode("mode-graph", "✎", "Graph mode: edit (G)", "graph"), mode("mode-tune", "≡", "Tune mode: Frames only; click one to list what feeds it (T)", "tune")),
		el("div.card.view-filters", tool(perform, "wires", () => `Wires: ${f().wires}`, () => f().wires !== "none"), tool(perform, "ports", "Ports", () => f().ports), tool(perform, "frames-only", "Frames only", () => f().framesOnly), tool(perform, "bare-frames", "Bare frames", () => f().bareFrames), tool(perform, "focus", () => `Focus: ${f().focus}`, () => f().focus !== "all")),
	];
}

// The Radial Menu (v1's picture): a translucent disc where it was opened, a ring of wedges (icon and label), a dashed dead zone
// that steps back. A group wedge opens its Ring; a Command wedge runs it. In a dialog, so Escape and an outside press close it.
function RadialMenu({ open, setOpen, commands, perform }) {
	const menu = createMemo(() => radialMenu(commands()));
	const [path, setPath] = createSignal([]); // the group wedges chosen so far
	createEffect(() => open() && setPath([]));
	const ring = () => path().reduce((ring, index) => ring.wedges[index], menu());
	const back = () => (path().length ? setPath(path().slice(0, -1)) : setOpen(false));
	const pick = (wedge, index) => (wedge.wedges ? setPath([...path(), index]) : perform(wedge.id));
	let content;
	const dialog = el(
		"ui-dialog",
		{ open, "on:openchange": (e) => setOpen(e.detail.value) },
		h(
			"ui-dialog-content.radial",
			{ ref: (node) => (content = node) },
			h("ui-dialog-title.sr-only", "Radial menu"),
			h("div.radial-disc", { style: { width: `${2 * RING_RADIUS}px`, height: `${2 * RING_RADIUS}px` } }),
			h("button.radial-dead", { type: "button", "aria-label": "Back", style: { width: `${2 * DEAD_ZONE}px`, height: `${2 * DEAD_ZONE}px` }, "on:click": back }),
			() => ring().wedges.map((wedge, index, all) => {
				const centre = wedgeCentre(index, all.length, (DEAD_ZONE + RING_RADIUS) / 2);
				return h("button.radial-wedge", { type: "button", classList: { ring: Boolean(wedge.wedges) }, style: { left: `${centre.x}px`, top: `${centre.y}px` }, "on:click": () => pick(wedge, index) }, Icon(wedge.id ?? wedge.label), h("span.radial-label", wedge.label));
			}),
		),
	);
	// Where the disc opens: set on the element, not through a signal, so opening stays a single change.
	return Object.assign(dialog, { place: (at) => (content.style.left = `${at.x}px`, content.style.top = `${at.y}px`) });
}

// The command bar (v1's): type to find a component to add or an action to run, ↑ ↓ to choose, ⏎ to run, Esc to close.
function CommandBar({ open, setOpen, commands, perform }) {
	return el(
		"ui-dialog",
		{ open, "on:openchange": (e) => setOpen(e.detail.value) },
		h(
			"ui-dialog-content.command-bar",
			h("ui-dialog-title.sr-only", "Commands"),
			h(
				"ui-command",
				{ "on:action": (e) => perform(e.detail.value) },
				h("ui-command-input", h("input", { "aria-label": "Search commands", placeholder: "Add a component or run an action…" })),
				h("ui-command-empty", "Nothing matches"),
				h("ui-command-list", () => commands().map((c) => h("ui-command-item", { value: c.id, keywords: c.keywords ?? c.label }, h("span.command-kind", c.kind), Icon(c.id, 16), h("span.command-label", c.label), c.shortcut ? h("kbd", c.shortcut.replace("mod", "⌘").replace("shift+", "⇧").replace("backspace", "Del").toUpperCase()) : null))),
				h("div.command-hint", "↑ ↓ choose · ⏎ run · Esc close"),
			),
		),
	);
}
