// The editor around the Board: the toolbar (mode, filters, Spotlight), the Outline and Inspector in <ui-resizable> panels,
// the <ui-command> bar and the static Radial Menu (both from one Command list, app/commands.js), shortcuts and what each
// Command does. Used by app/main.js for an open Document.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { addNodeOnEdges, collapseView, connectMatching, mergeInto, passThroughNodes, swapNodes, applyOperations, copyNodes, duplicateNodes, filterView, groupNodes, idAllocator, insert, modeView, panelsView, pasteNodes, pullOutOfContainer, resetView, selectView, toggleFilter, toggleSpotlightView, zoomView, FOCUS_FILTERS, WIRE_FILTERS } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { Board, deleteSelection } from "./board.js";
import { Inspector } from "./inspector.js";
import { Outline } from "./outline.js";
import { commandFor, commandList, radialMenu, rankCommands } from "./commands.js";
import { DEAD_ZONE, RING_RADIUS, wedgeCentre } from "./radial-geometry.js";
import { ComponentIcon } from "./component-icon.js";
import { moduleUrl } from "./components.js";
import { Icon } from "./icons.js";
import { addIntoFrameTransaction, frameSourcePlacement, toBoard } from "./board/gestures.js";
import { boardLayout, FRAME } from "./board/layout.js";
import { ThemeSwitch } from "./theme.js";
import { frameKeys } from "./frame-keys.js";
import { ClockBar } from "./clock-bar.js";
import { HistoryPanel } from "./history-panel.js";
import { EdgeShapeSwitch } from "./edge-shape.js";

const cycle = (list, current) => list[(list.indexOf(current) + 1) % list.length];
const typing = (target) => target?.closest?.("input, textarea, select, [contenteditable]");

// core: what the server offers ({ "core/x": { version } }), so a Document can add a component it does not hold yet.
export function Editor({ id, store, evaluation, components, failures, core, chrome }) {
	const [radial, setRadial] = createSignal(false);
	const [bar, setBar] = createSignal(false);
	const [frameBar, setFrameBar] = createSignal(false); // the bar opened by ⏎ on a lone Frame: only what can go into it
	const keys = frameKeys(store, evaluation);
	onCleanup(keys.dispose);
	const view = store.view;
	const offered = createMemo(() => ({ ...Object.fromEntries(Object.keys(core).map((name) => [name, true])), ...Object.fromEntries(Object.keys(store.document()?.components ?? {}).map((name) => [name, true])) }));
	const commands = createMemo(() => commandList(offered()));
	const commandIcon = (id, size) => {
		if (!id.startsWith("add:")) return Icon(id, size);
		const name = id.slice(4);
		return ComponentIcon({ name: () => name, component: () => components()[name], version: () => store.document()?.components?.[name], size });
	};
	// ⏎ on a lone Frame lists only the components that can go into it.
	const barCommands = () => (frameBar() ? commands().filter((c) => c.id.startsWith("add:") && marksOut(c.id.slice(4))) : commands());
	const selected = () => view().selection.nodes.filter((id) => store.document()?.nodes[id]);
	const change = (fn) => store.updateView(fn);
	const send = (tx) => tx.operations.length && store.transact(tx.name, tx.operations);

	// What is known of each component before its module loads: the loaded module, else the manifest the server offers.
	const specs = () => ({ ...Object.fromEntries(Object.entries(core).map(([name, offer]) => [name, offer.manifest])), ...components() });
	const marksOut = (name) => Object.values(specs()[name]?.outputs ?? {}).some((port) => port?.kind === "marks");
	// The Frame a new node goes into: the one selected, alone (v1's lone Frame). With it, a component with a marks output is
	// added wired into it and placed under its other sources; anything else is a plain add.
	const loneFrame = () => {
		const [only, ...rest] = selected();
		return !rest.length && !view().selection.edges.length && store.document()?.nodes[only]?.component === FRAME ? only : null;
	};

	function addNode(name) {
		const document = store.document();
		const short = name.split("/")[1];
		let n = 1;
		while (document.nodes[`${short}${n}`]) n++;
		const id = `${short}${n}`;
		const edges = view().selection.edges;
		const missing = document.components?.[name] === undefined && core[name] ? [insert(["components", name], core[name].version)] : [];
		// With wires selected, the new node goes in the middle of them: A → B becomes A → new → B (v1's addNodeOnEdges).
		if (edges.length) {
			const numbered = idAllocator(document.nodes).numbered;
			const spliced = addNodeOnEdges(document, specs(), edges, { component: name, name: () => numbered(short) });
			if (spliced) {
				store.transact(spliced.transaction.name, [...missing, ...spliced.transaction.operations]);
				return change((v) => selectView(v, { nodes: spliced.ids, edges: [] }));
			}
		}
		const frame = marksOut(name) ? loneFrame() : null;
		const centre = boardCentre({ x: -80, y: -40 });
		const at = frame ? frameSourcePlacement(document.nodes[frame], frameSources(document, frame)) : centre;
		const operations = [...missing, insert(["nodes", id], { component: name, x: Math.round(at.x), y: Math.round(at.y), data: {} })];
		const into = frame && addIntoFrameTransaction(document, specs(), frame, { id, name, operations });
		store.transact(into?.name ?? `add ${short}`, into?.operations ?? operations);
		change((v) => selectView(v, { nodes: [id], edges: [] }));
	}

	// The middle of the Board in view, in Board coordinates, moved by `by` (screen px).
	function boardCentre(by = { x: 0, y: 0 }) {
		const rect = globalThis.document.querySelector(".board")?.getBoundingClientRect() ?? { left: 0, top: 0, width: 600, height: 400 };
		return toBoard(view(), { x: rect.left, y: rect.top }, { x: rect.left + rect.width / 2 + by.x, y: rect.top + rect.height / 2 + by.y });
	}

	// Copy and paste of nodes (v1's): the clipboard is this tab's, as JSON on the system clipboard too, so another
	// Document's tab can paste it. A paste lands in the middle of the view; pasting again steps 30px down and right.
	let clipboard = null;
	let pastes = 0;
	function copy() {
		if (!selected().length) return;
		clipboard = copyNodes(store.document(), selected());
		pastes = 0;
		navigator.clipboard?.writeText(JSON.stringify({ localPublisher: clipboard })).catch(() => {});
	}
	async function paste() {
		let clip = clipboard;
		try {
			const text = await navigator.clipboard?.readText();
			const parsed = text && JSON.parse(text).localPublisher;
			if (parsed?.nodes) clip = parsed;
		} catch {
			// not ours, or no permission: the tab's own clipboard
		}
		const ids = Object.keys(clip?.nodes ?? {});
		if (!ids.length) return;
		const document = store.document();
		const missing = [...new Set(ids.map((id) => clip.nodes[id].component))].filter((name) => document.components?.[name] === undefined && core[name]);
		const left = Math.min(...ids.map((id) => clip.nodes[id].x ?? 0));
		const top = Math.min(...ids.map((id) => clip.nodes[id].y ?? 0));
		const at = boardCentre({ x: -80, y: -40 });
		const step = 30 * pastes++;
		const pasted = pasteNodes(document, clip, { dx: Math.round(at.x - left + step), dy: Math.round(at.y - top + step) });
		store.transact(pasted.transaction.name, [...missing.map((name) => insert(["components", name], core[name].version)), ...pasted.transaction.operations]);
		change((v) => selectView(v, { nodes: pasted.ids, edges: [] }));
	}

	// ⌘G: a new core/group just right of the selection, holding it (engine groupNodes). The group's module is imported
	// first when the Document doesn't hold it yet: whether it is a Container is in its code, not its manifest.
	async function group() {
		const ids = selected();
		if (!ids.length) return;
		const name = "core/group";
		const offer = core[name];
		const module = components()[name] ?? (offer && (await import(new URL(moduleUrl(offer.version, name), location.origin).href)));
		const document = store.document();
		let n = 1;
		while (document.nodes[`group${n}`]) n++;
		const id = `group${n}`;
		const boxes = Object.entries(boardLayout(document, components(), evaluation()?.results)).filter(([node]) => ids.includes(node)).map(([, box]) => box);
		const x = Math.round(Math.max(...boxes.map((box) => box.x + box.width)) + 60); // just right of the selection's top, as v1
		const y = Math.round(Math.min(...boxes.map((box) => box.y)));
		const missing = document.components?.[name] === undefined && offer ? [insert(["components", name], offer.version)] : [];
		const tx = groupNodes(document, { ...specs(), [name]: module }, ids, { id, x, y, alloc: idAllocator(document.edges) });
		store.transact(tx.name, [...missing, ...tx.operations]);
		change((v) => selectView(v, { nodes: [id], edges: [] }));
	}

	// An edit of exactly two selected nodes, in the order they were picked; `why` when it doesn't fit. `keepSecond`: the
	// second stays selected after (a merge).
	function pair(edit, why, keepSecond = false) {
		const nodes = selected();
		if (nodes.length !== 2) throw new Error("select two nodes");
		const tx = edit(store.document(), nodes);
		if (!tx) throw new Error(why);
		send(tx);
		if (keepSecond) change((v) => selectView(v, { nodes: [nodes[1]], edges: [] }));
	}
	const leftToRight = (document, nodes) => [...nodes].sort((a, b) => (document.nodes[a].x ?? 0) - (document.nodes[b].x ?? 0));

	const zoomBy = (factor) => change((v) => {
		const rect = globalThis.document.querySelector(".board")?.getBoundingClientRect() ?? { width: 600, height: 400 };
		const centre = toBoard(v, { x: 0, y: 0 }, { x: rect.width / 2, y: rect.height / 2 });
		return zoomView(v, centre, v.zoom * factor);
	});

	// The boxes of the nodes wired into `frame`, for placing the next one under them.
	function frameSources(document, frame) {
		const layout = boardLayout(document, components(), evaluation()?.results);
		const ids = new Set(Object.values(document.edges).filter((edge) => edge.to.node === frame && edge.from?.node && layout[edge.from.node]).map((edge) => edge.from.node));
		return [...ids].map((id) => layout[id]);
	}

	const actions = {
		undo: () => store.undo(),
		redo: () => store.redo(),
		copy,
		paste,
		group,
		swap: () => pair((document, nodes) => swapNodes(document, specs(), nodes), "these two have no wires that fit each other"),
		merge: () => pair((document, nodes) => mergeInto(document, specs(), nodes), "only two nodes of one component merge, onto inputs that are free", true),
		"connect-matching": () => pair((document, nodes) => connectMatching(document, specs(), leftToRight(document, nodes)), "no ports of the same name fit"),
		"pass-through": () => send(passThroughNodes(store.document(), selected())),
		fold: () => change((v) => selected().reduce(collapseView, v)),
		"zoom-in": () => zoomBy(1.2),
		"zoom-out": () => zoomBy(1 / 1.2),
		delete: () => send(deleteSelection(store.document(), view().selection)),
		duplicate: () => {
			if (!selected().length) return;
			const { transaction, ids } = duplicateNodes(store.document(), selected(), { dx: 32, dy: 32, alloc: idAllocator({ ...store.document().nodes, ...store.document().edges }) });
			store.transact(transaction.name, transaction.operations);
			change((v) => selectView(v, { nodes: ids, edges: [] }));
		},
		"select-all": () => change((v) => selectView(v, { nodes: board.shownNodes(), edges: [] })), // only what the Board shows, as v1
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
		const failed = (error) => toast({ title: error.message, type: "error" });
		try {
			if (id.startsWith("add:")) addNode(id.slice(4));
			else Promise.resolve(actions[id]?.()).catch(failed); // copy, paste and group may wait on the clipboard or a module
		} catch (error) {
			failed(error);
		}
	};

	onMount(() => {
		const keydown = (event) => {
			if (event.defaultPrevented || radial() || bar() || typing(event.target) || event.target.closest?.("[role=dialog]")) return;
			if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || event.key === "/") return event.preventDefault(), setBar(true);
			if (event.key === "r" && !event.metaKey && !event.ctrlKey) return event.preventDefault(), openRadial();
			if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && loneFrame() && store.canEdit()) return event.preventDefault(), setFrameBar(true), setBar(true);
			if (keys.press(event)) return event.preventDefault();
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
	const menu = RadialMenu({ open: radial, setOpen: setRadial, commands, perform, commandIcon });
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
	return el("div.editor", board, () => panels(), ...Chrome({ view, perform, canEdit: store.canEdit, chrome, openCommands: () => setBar(true), toggleHistory: () => change((v) => panelsView(v, { history: !v.panels.history })) }),
		ClockBar(), h(Show, { when: () => id && view().panels.history }, () => HistoryPanel({ id, store })), menu, CommandBar({ open: bar, setOpen: (open) => (setBar(open), open || setFrameBar(false)), commands: barCommands, perform, commandIcon, placeholder: () => (frameBar() ? `Add into ${loneFrame()}…` : "Add a component or run an action…") }));
}

const tool = (perform, id, label, pressed, extra = {}) => h("button.tool", { type: "button", "aria-pressed": pressed, "on:click": () => perform(id), ...extra }, label);

// The chrome floats over the Board as v1's did: Outline and Spotlight top left, edge shape, theme and Inspector top right, the mode
// switch (v1's glyphs: ✎ edit, ≡ tune) bottom centre, the view filters bottom right.
function Chrome({ view, perform, canEdit, chrome, openCommands, toggleHistory }) {
	const f = () => view().filters;
	const mode = (id, glyph, title, name) => h("button", { type: "button", title, "aria-label": title, "aria-pressed": () => view().mode === name, "on:click": () => perform(id) }, glyph);
	return [
		el("div.card.chrome-left", chrome, h("button.tool", { type: "button", title: "Add a component or run an action", "aria-label": "Open command bar", "on:click": openCommands }, Icon("add", 14)), h("button.tool", { type: "button", "aria-pressed": () => view().panels.history, "on:click": toggleHistory }, "History"), tool(perform, "toggle-outline", "Outline", () => view().panels.outline), tool(perform, "spotlight", "Spotlight", () => view().spotlight !== null), h("span.view-only", () => (canEdit() ? "" : "view only"))),
		el("div.card.chrome-right", EdgeShapeSwitch(), ThemeSwitch(), tool(perform, "toggle-inspector", "Inspector", () => view().panels.inspector)),
		el("div.mode-switch", mode("mode-graph", "✎", "Graph mode: edit (G)", "graph"), mode("mode-tune", "≡", "Tune mode: Frames only; click one to list what feeds it (T)", "tune")),
		el("div.card.view-filters", tool(perform, "wires", () => `Wires: ${f().wires}`, () => f().wires !== "none"), tool(perform, "ports", "Ports", () => f().ports), tool(perform, "frames-only", "Frames only", () => f().framesOnly), tool(perform, "bare-frames", "Bare frames", () => f().bareFrames), tool(perform, "focus", () => `Focus: ${f().focus}`, () => f().focus !== "all")),
	];
}

// The Radial Menu (v1's picture): a translucent disc where it was opened, a ring of wedges (icon and label), a dashed dead zone
// that steps back. A group wedge opens its Ring; a Command wedge runs it. In a dialog, so Escape and an outside press close it.
function RadialMenu({ open, setOpen, commands, perform, commandIcon }) {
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
				return h("button.radial-wedge", { type: "button", classList: { ring: Boolean(wedge.wedges) }, style: { left: `${centre.x}px`, top: `${centre.y}px` }, "on:click": () => pick(wedge, index) }, commandIcon(wedge.id ?? wedge.label, 28), h("span.radial-label", wedge.label));
			}),
		),
	);
	// Where the disc opens: set on the element, not through a signal, so opening stays a single change.
	return Object.assign(dialog, { place: (at) => (content.style.left = `${at.x}px`, content.style.top = `${at.y}px`) });
}

// The command bar (v1's): type to find a component to add or an action to run, ↑ ↓ to choose, ⏎ to run, Esc to close.
function CommandBar({ open, setOpen, commands, perform, commandIcon, placeholder }) {
	let input;
	const [query, setQuery] = createSignal("");
	// The bar ranks its own list (rankCommands: Adds first), so the SDK's fuzzy filter is off.
	const shown = createMemo(() => rankCommands(commands(), query()));
	// Each opening starts from an empty query, as v1's bar did.
	createEffect(() => {
		if (!open() || !input) return;
		input.value = "";
		setQuery("");
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
	return el(
		"ui-dialog",
		{ open, "on:openchange": (e) => setOpen(e.detail.value) },
		h(
			"ui-dialog-content.command-bar",
			h("ui-dialog-title.sr-only", "Commands"),
			h(
				"ui-command",
				{ "prop:filter": false, "on:action": (e) => perform(e.detail.value) },
				h("ui-command-input", h("input", { ref: (node) => (input = node), "aria-label": "Search commands", placeholder, "on:input": (e) => setQuery(e.currentTarget.value) })),
				h("ui-command-list", () => (shown().length ? shown().map((c) => h("ui-command-item", { value: c.id, keywords: c.keywords ?? c.label }, h("span.command-kind", c.kind), commandIcon(c.id, 20), h("span.command-label", c.label), c.shortcut ? h("kbd", c.shortcut.replace("mod", "⌘").replace("shift+", "⇧").replace("alt+", "⌥").replace("backspace", "Del").toUpperCase()) : null)) : h("p.command-empty", "Nothing matches"))),
				h("div.command-hint", "↑ ↓ choose · ⏎ run · Esc close"),
			),
		),
	);
}
