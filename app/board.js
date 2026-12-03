// The Board: the pannable, zoomable ground with one box per node, its ports, wires and Container boxes, and every gesture on
// it (pan, zoom, node drag, marquee, Container drop, wire drawing), each through useDrag with a local preview and one
// Transaction on release. The Inspector, Outline and commands are separate (app/editor.js); this reads and writes View state.
//   .board  surface   .board-world  pan/zoom applied   .node[data-node-id]  a node   .port[data-node][data-port][data-side]
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { collapseView, containerIndex, duplicateNodes, passThroughNodes, resizeNode, panView, pickView, zoomView, removeNodes, remove, renameNode, insert, set, toggleFlag } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { useDrag } from "./ui/use-drag.js";
import { ComponentIcon } from "./component-icon.js";
import { NodeDisplay } from "./node-display.js";
import { FRAME, FrameDisplay, framePicture, samePicture } from "./frame.js";
import { boardLayout, collapsedLayout, FRAME_FOOTER, wireTarget } from "./board/layout.js";
import { containerBox, resizedBounds, dragTransaction, connectTransaction, dropTarget, marqueeHits, membershipPlan, moveOperations, movingWith, rectBetween, toBoard, wheelZoom } from "./board/gestures.js";
import { linksOf, visibleNodes, spotlightSet } from "./board/filters.js";
import { edgeLines, WireLayer } from "./board/wires.js";

const EMPTY = { width: 0, height: 0, background: "white", marks: [] };
const INTERACTIVE = "input, textarea, button, select, [contenteditable]";

// Deletes the selection: its nodes (with their edges) and any selected edges, as one Transaction.
export function deleteSelection(document, selection) {
	const nodes = removeNodes(document, selection.nodes);
	const gone = new Set(nodes.operations.filter((op) => op.path[0] === "edges").map((op) => op.path[1]));
	const edges = selection.edges.filter((id) => document.edges[id] && !gone.has(id)).map((id) => remove(["edges", id]));
	return { name: "delete", operations: [...edges, ...nodes.operations] };
}

const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

// failures() -> { "owner/name": why } for components that did not load or run: shown on their nodes.
export function Board({ store, evaluation, components, failures = () => ({}) }) {
	const view = store.view;
	// The parts of View state the Board reads, each its own memo so a pan tick does not re-evaluate what depends on the others.
	const selection = createMemo(() => view().selection);
	const filters = createMemo(() => view().filters);
	const mode = createMemo(() => view().mode);
	const spotlight = createMemo(() => view().spotlight);
	const selectedNodes = createMemo(() => new Set(selection().nodes));
	const selectedEdges = createMemo(() => new Set(selection().edges));
	const [spaceHeld, setSpaceHeld] = createSignal(false);
	const [marquee, setMarquee] = createSignal(null); // a Board rectangle
	const [draft, setDraft] = createSignal(null); // a wire being drawn: { from, to, side, hot }
	const [drop, setDrop] = createSignal(null); // the Container a release would drop into
	const document = () => store.document() ?? { nodes: {}, edges: {} };
	const edges = createMemo(() => document().edges ?? {});
	const links = createMemo(() => linksOf(edges())); // a drag changes positions, not edges: built once per change of edges
	const index = createMemo(() => containerIndex(document(), components()));
	const open = createMemo(() => boardLayout(document(), components(), evaluation()?.results));
	// This viewer's folded nodes and collapsed Containers (View state), laid over the open layout.
	const collapsed = (id) => Boolean(view().nodes?.[id]?.collapsed);
	const layout = createMemo(() => collapsedLayout(open(), collapsed, index(), (id) => containerBox(id, open(), index())));
	const visible = createMemo(() => visibleNodes(document(), { mode: mode(), filters: filters(), selection: selection() }, links()));
	const shown = createMemo(() => new Set([...visible()].filter((id) => !layout()[id]?.away)));
	const lit = createMemo(() => spotlightSet(document(), spotlight(), links()));
	// A wire with both ends inside one collapsed strip isn't drawn; one end inside ends on the strip's edge.
	const inStrip = (id) => layout()[id]?.strip;
	const lines = createMemo(() => edgeLines(document(), components(), layout(), index()).filter((line) => line.ends.every((id) => visible().has(id)) && !(inStrip(line.ends[0]) && inStrip(line.ends[0]) === inStrip(line.ends[1]))));
	const wired = createMemo(() => new Set(Object.values(edges()).map((edge) => `${edge.to?.node}\0${edge.to?.input}`)));
	// How many Containers hold a node: members stack over their Container's box and card, nested ones over those (v1's order).
	const depth = (id) => {
		let n = 0;
		for (let up = index().containerOf(id); up !== null && n < 64; up = index().containerOf(up)) n++;
		return n;
	};
	const containers = createMemo(() => Object.keys(document().nodes).filter((id) => index().isContainer(id) && index().membersOf(id).length && shown().has(id)), [], { equals: sameList });
	const toggleCollapsed = (id) => store.updateView((v) => collapseView(v, id));
	let board;

	const origin = () => {
		const rect = board.getBoundingClientRect();
		return { x: rect.left, y: rect.top };
	};
	const pointer = (sample) => toBoard(view(), origin(), sample);
	const select = (picked, options) => store.updateView((v) => pickView(v, picked, options));
	const report = (error) => toast({ title: error.message, type: "error" });
	const send = (tx) => {
		if (tx.operations.length) store.transact(tx.name, tx.operations);
	};

	// Drags the view. `clickClears`: a press that doesn't move clears the selection (the empty Board's click).
	function pan(event, { clickClears = false } = {}) {
		const start = view().pan;
		useDrag(board, event, {
			threshold: clickClears ? 3 : 0,
			onMove: ({ dx, dy }) => store.updateView((v) => panView(v, { x: start.x + dx, y: start.y + dy })),
			onEnd: (_, { moved, canceled }) => {
				if (canceled) store.updateView((v) => panView(v, start));
				else if (!moved && clickClears) select({ nodes: [], edges: [] });
			},
		});
	}

	function dragNodes(event, id) {
		// ⌥ at the press drags copies of the selection (⌥⌘: copies without the wires into them), as v1.
		if (event.altKey && store.canEdit()) {
			const originals = selectedNodes().has(id) ? [...selectedNodes()] : [id];
			const { transaction, ids: copies } = duplicateNodes(store.document(), originals, { connections: !(event.metaKey || event.ctrlKey) });
			store.transact(transaction.name, transaction.operations);
			select({ nodes: copies, edges: [] });
			id = copies[originals.indexOf(id)];
		}
		const command = event.metaKey || event.ctrlKey;
		const selected = selectedNodes().has(id);
		if (!selected) select({ nodes: [id], edges: [] }, { add: event.shiftKey });
		const ids = selectedNodes().has(id) ? [...selectedNodes()] : [id];
		const base = store.document();
		const baseLayout = layout();
		const baseIndex = index();
		const zoom = view().zoom;
		useDrag(board, event, {
			onStart: () => store.canEdit(),
			onMove: ({ dx, dy, x, y, event: now }) => {
				const target = dropTarget(pointer({ x, y }), baseLayout, baseIndex, ids);
				setDrop(membershipPlan(baseIndex, ids, target, now.metaKey || now.ctrlKey).join.length ? target : null);
				store.preview(moveOperations(base, movingWith(ids, baseIndex), dx / zoom, dy / zoom));
			},
			onEnd: ({ dx, dy, x, y, event: last }, { moved, canceled }) => {
				setDrop(null);
				store.preview(null);
				if (canceled) return;
				if (!moved) {
					// ⌘-click lets the nodes pass through (or stops it); ⇧-click takes a selected node out of the selection.
					if (command && !event.altKey && store.canEdit()) send(passThroughNodes(store.document(), ids));
					else if (selected && event.shiftKey) select({ nodes: [id], edges: [] }, { toggle: true });
					else if (selected) select({ nodes: [id], edges: [] });
					return;
				}
				// The Document as it is now (a remote change may have landed mid-drag), not as it was at the press.
				const current = store.document();
				const moving = ids.filter((node) => current.nodes[node]);
				if (!moving.length) return;
				try {
					send(dragTransaction(current, components(), moving, { dx: dx / zoom, dy: dy / zoom }, dropTarget(pointer({ x, y }), layout(), index(), moving), last.metaKey || last.ctrlKey));
				} catch (error) {
					report(error);
				}
			},
		});
	}

	// Dragging a resize handle: the box follows the pointer as a preview; one Transaction lands on release.
	function resizeBox(event, id, direction) {
		const base = store.document();
		const start = open()[id];
		const zoom = view().zoom;
		const bounds = ({ dx, dy }) => resizedBounds(start, direction, dx / zoom, dy / zoom);
		useDrag(board, event, {
			onMove: (sample) => store.preview(resizeNode(base, id, bounds(sample)).operations),
			onEnd: (sample, { moved, canceled }) => {
				store.preview(null);
				if (moved && !canceled && store.document().nodes[id]) send(resizeNode(store.document(), id, bounds(sample)));
			},
		});
	}

	function drawWire(event, port) {
		if (!store.canEdit()) return;
		const side = port.dataset.side;
		const start = layout()[port.dataset.node][side === "output" ? "outputs" : "inputs"].find((p) => p.name === port.dataset.port);
		const other = side === "output" ? "input" : "output";
		const found = (sample) => {
			const direct = board.ownerDocument.elementFromPoint(sample.x, sample.y)?.closest(`.port[data-side="${other}"]`);
			return wireTarget(layout(), shown(), port.dataset.node, pointer(sample), side, start,
				filters().ports && direct && { node: direct.dataset.node, name: direct.dataset.port }, filters().ports);
		};
		useDrag(board, event, {
			onMove: (sample) => {
				const hot = found(sample);
				const target = hot && layout()[hot.node][other === "input" ? "inputs" : "outputs"].find((p) => p.name === hot.name);
				setDraft({ from: start, to: target ?? pointer(sample), side, hot });
			},
			onEnd: (sample, { moved, canceled }) => {
				const hot = found(sample);
				setDraft(null);
				if (canceled || !moved || !hot) return;
				const mine = { node: port.dataset.node, name: port.dataset.port };
				try {
					send(side === "output" ? connectTransaction(document(), components(), mine, hot) : connectTransaction(document(), components(), hot, mine));
				} catch (error) {
					report(error);
				}
			},
		});
	}

	function sweep(event) {
		const base = selection();
		const from = pointer({ x: event.clientX, y: event.clientY });
		const rectOf = (sample) => rectBetween(from, pointer(sample));
		useDrag(board, event, {
			onMove: (sample) => setMarquee(rectOf(sample)),
			onEnd: (sample, { moved, canceled }) => {
				setMarquee(null);
				if (canceled) return;
				if (!moved) return;
				const visible = Object.fromEntries(Object.entries(layout()).filter(([id]) => shown().has(id)));
				select({ nodes: marqueeHits(rectOf(sample), visible), edges: [] }, { add: event.shiftKey && base.nodes.length > 0 });
			},
		});
	}

	function press(event) {
		if (event.button === 1 || (event.button === 0 && spaceHeld())) return event.preventDefault(), pan(event);
		const port = event.target.closest(".port");
		if (event.button !== 0 || (!port && event.target.closest(INTERACTIVE))) return;
		const node = event.target.closest(".node");
		const mute = event.target.closest("[data-mute-edge]");
		const wire = event.target.closest("[data-edge-id]");
		const handles = event.target.closest("[data-handle-edge]");
		if (port) drawWire(event, port);
		else if (node) dragNodes(event, node.dataset.nodeId);
		else if (handles && store.canEdit()) {
			const id = handles.dataset.handleEdge;
			const edge = document().edges[id];
			if (edge) {
				const op = Object.hasOwn(edge, "handles") ? set : insert;
				const on = handles.dataset.handles === "true";
				store.transact(on ? "mute handles" : "enable handles", [op(["edges", id, "handles"], !on)]);
			}
		} else if (mute) store.canEdit() && send(toggleFlag(document(), "edges", [mute.dataset.muteEdge], "muted"));
		else if (wire) select({ nodes: [], edges: [wire.dataset.edgeId] }, { add: event.shiftKey });
		// The empty Board, as v1's: a drag pans it, ⇧-drag draws a marquee, and a click clears the selection.
		else if (event.shiftKey) sweep(event);
		else pan(event, { clickClears: true });
	}

	// Scroll pans; ⌘ or Ctrl + scroll (and a trackpad pinch, which arrives as Ctrl) zooms at the pointer, as v1.
	function wheel(event) {
		event.preventDefault();
		if (event.ctrlKey || event.metaKey) {
			const at = pointer({ x: event.clientX, y: event.clientY });
			store.updateView((v) => zoomView(v, at, wheelZoom(v.zoom, event.deltaY)));
		} else store.updateView((v) => panView(v, { x: v.pan.x - event.deltaX, y: v.pan.y - event.deltaY }));
	}

	onMount(() => {
		board.addEventListener("wheel", wheel, { passive: false });
		const key = (event, held) => event.code === "Space" && !event.target.closest?.(INTERACTIVE) && (event.preventDefault(), setSpaceHeld(held));
		const down = (event) => key(event, true);
		const up = (event) => key(event, false);
		globalThis.document.addEventListener("keydown", down);
		globalThis.document.addEventListener("keyup", up);
		onCleanup(() => (globalThis.document.removeEventListener("keydown", down), globalThis.document.removeEventListener("keyup", up)));
	});

	const related = (line) => selectedEdges().has(line.id) || line.ends.some((id) => selectedNodes().has(id));
	const element = el(
		"div.board",
		{ ref: (node) => (board = node), classList: () => ({ panning: spaceHeld(), "ports-hidden": !filters().ports, "bare-frames": filters().bareFrames }), "on:pointerdown": press, "on:contextmenu": (event) => event.preventDefault() },
		h(
			"div.board-world",
			{ style: () => ({ transform: `translate(${view().pan.x}px, ${view().pan.y}px) scale(${view().zoom})` }) },
			h(For, { each: containers }, (id) => ContainerBox({ id, store, evaluation, depth: () => depth(id), target: () => drop() === id, selected: () => selectedNodes().has(id), box: () => layout()[id]?.strip ?? containerBox(id, layout(), index()), collapsed: () => collapsed(id), onToggle: () => toggleCollapsed(id), onHeaderDown: (event) => event.button === 0 && (event.stopPropagation(), dragNodes(event, id)) })),
			WireLayer({ lines, selected: (id) => selectedEdges().has(id), hidden: () => filters().wires === "none", dimmed: (line) => filters().wires === "dim" && !related(line), related }),
			h(For, { each: () => Object.keys(document().nodes) }, (id) => NodeBox({ id, node: () => document().nodes[id], box: () => layout()[id], store, evaluation, failures, selected: selectedNodes, spotlight, wired, hot: () => draft()?.hot, shown, lit, index, drop, depth: () => depth(id), boxed: () => containers().includes(id), onFold: () => toggleCollapsed(id), onResize: (event, direction) => resizeBox(event, id, direction) })),
			h(Show, { when: marquee }, () => el("div.marquee", { style: () => boxStyle(marquee()) })),
			h(Show, { when: draft }, () => el("svg.edges.draft", h("path.drawing", { classList: () => ({ aimed: Boolean(draft().hot) }), d: () => `M ${draft().from.x} ${draft().from.y} L ${draft().to.x} ${draft().to.y}` }))),
		),
	);
	// The nodes the Board draws now (after the mode, filters, Focus and collapsed Containers): what ⌘A selects, as v1's.
	return Object.assign(element, { shownNodes: () => Object.keys(document().nodes).filter((id) => shown().has(id)) });
}

// The old connector arrow (v1): a shaft and an open head, pointing east; blue on outputs, faint on free inputs, red on connected ones.
const Arrow = () => h("svg.arrow", { viewBox: "0 0 12 12" }, h("path", { d: "M 1 6 L 11 6 M 6 1 L 11 6 L 6 11" }));

const boxStyle = (box) => ({ left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });

// The box behind a Container and everything in it (v1's): a card with a header strip naming the Container (icon, id,
// component). Pressing the header acts like pressing the Container's title: it selects and drags the Container and its members.
function ContainerBox({ id, store, evaluation, depth, target, selected, box, collapsed, onToggle, onHeaderDown }) {
	const component = () => store.document()?.nodes[id]?.component;
	const icon = ComponentIcon({ name: component, version: () => store.document()?.components?.[component()], component: () => evaluation()?.results[id]?.component, size: 24 });
	return el(
		"div.container-box",
		{ classList: () => ({ target: target(), selected: selected(), collapsed: collapsed() }), style: () => ({ ...boxStyle(box()), "z-index": 2 * depth() }) },
		h(
			"div.container-header",
			{ "data-node-id": id, "on:pointerdown": onHeaderDown },
			h("button.container-toggle", { type: "button", title: () => (collapsed() ? "Open this Container" : "Collapse this Container"), "on:pointerdown": (event) => event.stopPropagation(), "on:click": onToggle }, icon),
			h("span.container-name", h("span.node-id", id), h("span.node-component", component)),
		),
	);
}

const RESIZE = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

// A node's name in its title: double-click to rename it in place (v1's NameInput); ⏎ or leaving keeps it, Esc puts it back.
function NodeName({ id, store }) {
	const [editing, setEditing] = createSignal(false);
	const commit = (value) => {
		setEditing(false);
		try {
			const tx = renameNode(store.document(), id, value);
			if (tx.operations.length) store.transact(tx.name, tx.operations, { rename: tx.rename });
		} catch (error) {
			toast({ title: error.message, type: "error" });
		}
	};
	return el("span.node-id", { "on:dblclick": () => store.canEdit() && setEditing(true) }, () =>
		editing()
			? h("input.node-rename", {
					value: id,
					"aria-label": "Node name",
					ref: (input) => queueMicrotask(() => (input.focus(), input.select())),
					"on:keydown": (event) => {
						event.stopPropagation();
						if (event.key === "Enter") event.currentTarget.blur();
						if (event.key === "Escape") (event.currentTarget.value = id), event.currentTarget.blur();
					},
					"on:blur": (event) => commit(event.currentTarget.value),
				})
			: id,
	);
}

function NodeBox({ id, node, box, store, evaluation, failures, selected, spotlight, wired, hot, shown, lit, index, drop, depth, boxed, onFold, onResize }) {
	const isFrame = createMemo(() => node()?.component === FRAME);
	const display = createMemo(() => evaluation()?.results[id]?.component?.display);
	const picture = createMemo(() => framePicture(evaluation(), id) ?? EMPTY, undefined, { equals: samePicture });
	const issue = () => evaluation()?.results[id]?.error ?? failures()[node()?.component] ?? (evaluation()?.results[id]?.missingComponent && `${evaluation().results[id].missingComponent} is not loaded`);
	const names = (side) => createMemo(() => box()?.[side].map((p) => p.name) ?? [], [], { equals: sameList });
	const inputs = names("inputs");
	const outputs = names("outputs");
	const port = (side, name) => {
		const arrow = Arrow();
		return el("div.port", { classList: () => ({ [side]: true, connected: side === "input" && wired().has(`${id}\0${name}`), hot: hot()?.node === id && hot()?.name === name }), "data-node": id, "data-port": name, "data-side": side }, ...(side === "input" ? [arrow, name] : [name, arrow]));
	};
	const icon = ComponentIcon({ name: () => node()?.component, version: () => store.document()?.components?.[node()?.component], component: () => evaluation()?.results[id]?.component });
	return el(
		"div.node",
		{
			"data-node-id": id,
			classList: () => ({ frame: isFrame(), marks: box()?.outputs.some((o) => o.kind === "marks"), broken: Boolean(issue()), selected: selected().has(id), target: drop() === id, spotlight: spotlight() === id, dimmed: lit() !== null && !lit().has(id), member: index().containerOf(id) !== null, "container-card": boxed(), hidden: !shown().has(id) || Boolean(box()?.strip), folded: Boolean(box()?.folded), "pass-through": Boolean(node()?.passThrough) }),
			style: () => (box() ? { ...boxStyle(box()), "z-index": 2 * depth() + 1 } : { display: "none" }),
		},
		// The icon folds the node to its title bar, or a Container to its header (v1's node-fold).
		h("div.node-title", h("button.node-fold", { type: "button", title: () => (box()?.folded ? "Unfold" : "Fold to the title bar"), "on:pointerdown": (event) => event.stopPropagation(), "on:click": onFold }, icon), h("span.node-name", NodeName({ id, store }), h("span.node-component", () => node()?.component))),
		// Resize handles on the selected node (not a Frame, whose page sets its size): one Transaction on release (v1's).
		h(Show, { when: () => selected().has(id) && selected().size === 1 && !isFrame() && !box()?.folded && store.canEdit() }, () => RESIZE.map((direction) => el("div.node-resize", { "data-direction": direction, "on:pointerdown": (event) => event.button === 0 && (event.stopPropagation(), onResize(event, direction)) }))),
		h("div.ports", h("div.inputs", h(For, { each: inputs }, (name) => port("input", name))), h("div.outputs", h(For, { each: outputs }, (name) => port("output", name)))),
		h(Show, { when: () => box()?.picture }, () => el("div.node-body", { style: () => ({ top: `${(box()?.height ?? 0) - 2 - (box()?.picture?.height ?? 0) - FRAME_FOOTER}px` }) }, FrameDisplay({ picture, store, evaluation, id }))),
		h(Show, { when: () => !isFrame() && box()?.displayHeight && display(), keyed: true }, (display) => NodeDisplay({ id, display, store, evaluation, style: () => ({ top: `${box().height - box().displayHeight - 2}px`, height: `${box().displayHeight}px` }) })),

		h(Show, { when: issue }, () => el("div.node-issue", issue)),
	);
}
