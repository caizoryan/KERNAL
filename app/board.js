// The Board: the pannable, zoomable ground with one box per node, its ports, wires and Container boxes, and every gesture on
// it (pan, zoom, node drag, marquee, Container drop, wire drawing), each through useDrag with a local preview and one
// Transaction on release. The Inspector, Outline and commands are separate (app/editor.js); this reads and writes View state.
//   .board  surface   .board-world  pan/zoom applied   .node[data-node-id]  a node   .port[data-node][data-port][data-side]
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { collapseView, containerIndex, duplicateNodes, expressionReferences, isExpressionSource, passThroughNodes, resizeNode, panView, pickView, spotlightView, zoomView, removeNodes, remove, renameNode, insert, set, toggleFlag } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { useDrag } from "./ui/use-drag.js";
import { ComponentIcon } from "./component-icon.js";
import { NodeDisplay } from "./node-display.js";
import { FRAME, FrameDisplay, framePicture, samePicture } from "./frame.js";
import { boardLayout, collapsedLayout, FRAME_FOOTER, portsHiddenLayout, sameLayout, spotlightScale, wireTarget } from "./board/layout.js";
import { centredPan, inView, openingPan } from "./board/opening-view.js";
import { otherCursors, otherSelections, presenceColour } from "./presence.js";
import { containerBox, createWheelBatcher, resizedBounds, dragTransaction, connectTransaction, dropTarget, marqueeHits, membershipPlan, moveOperations, movingWith, rectBetween, toBoard } from "./board/gestures.js";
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
const sameRecord = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => Object.is(a[key], b[key])));
const sameNodeViews = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => sameRecord(a[key], b[key])));
const sameSelection = (a, b) => a === b || (sameList(a.nodes, b.nodes) && sameList(a.edges, b.edges));

// failures() -> { "owner/name": why } for components that did not load or run: shown on their nodes.
export function Board({ store, evaluation, components, failures = () => ({}), onRadial, account, onUserCamera = () => {} }) {
	const view = store.view;
	// The parts of View state the Board reads, each its own equality-checked memo so a pan tick only updates .board-world's transform.
	const selection = createMemo(() => view().selection, undefined, { equals: sameSelection });
	const filters = createMemo(() => view().filters, undefined, { equals: sameRecord });
	const mode = createMemo(() => view().mode);
	const spotlight = createMemo(() => view().spotlight);
	const spotlightLocked = createMemo(() => view().spotlightLocked);
	const nodeViews = createMemo(() => view().nodes, undefined, { equals: sameNodeViews });
	const panPos = createMemo(() => view().pan, undefined, { equals: sameRecord });
	const zoomLevel = createMemo(() => view().zoom);
	const selectedNodes = createMemo(() => new Set(selection().nodes));
	const selectedEdges = createMemo(() => new Set(selection().edges));
	const [spaceHeld, setSpaceHeld] = createSignal(false);
	const [windowSize, setWindowSize] = createSignal({ width: globalThis.innerWidth ?? 1200, height: globalThis.innerHeight ?? 800 });
	const [marquee, setMarquee] = createSignal(null); // a Board rectangle
	const [draft, setDraft] = createSignal(null); // a wire being drawn: { from, to, side, hot }
	const [drop, setDrop] = createSignal(null); // the Container a release would drop into
	const document = () => store.document() ?? { nodes: {}, edges: {} };
	const edges = createMemo(() => document().edges ?? {});
	const links = createMemo(() => linksOf(edges())); // a drag changes positions, not edges: built once per change of edges
	const index = createMemo(() => containerIndex(document(), components()));
	const open = createMemo(() => boardLayout(document(), components(), evaluation()?.results), undefined, { equals: sameLayout });
	// This viewer's folded nodes and collapsed Containers (View state), laid over the open layout.
	const collapsed = (id) => Boolean(nodeViews()?.[id]?.collapsed);
	const folded = createMemo(() => collapsedLayout(open(), collapsed, index(), (id) => containerBox(id, open(), index())));
	// With the Ports filter off the port rows close up (layout.js portsHiddenLayout), so the boxes and wires follow.
	const layout = createMemo(() => (filters().ports ? folded() : portsHiddenLayout(folded(), (id) => document().nodes[id]?.component === FRAME)));
	const visible = createMemo(() => visibleNodes(document(), { mode: mode(), filters: filters(), selection: selection() }, links()));
	const shown = createMemo(() => new Set([...visible()].filter((id) => !layout()[id]?.away)));
	const lit = createMemo(() => spotlightSet(document(), spotlight(), links()));
	// A wire with both ends inside one collapsed strip isn't drawn; one end inside ends on the strip's edge.
	const inStrip = (id) => layout()[id]?.strip;
	const lines = createMemo(() => edgeLines(document(), components(), layout(), index()).filter((line) => line.ends.every((id) => visible().has(id)) && !(inStrip(line.ends[0]) && inStrip(line.ends[0]) === inStrip(line.ends[1]))));
	// Collaboration: remote selections and live pointers.
	const remoteSelections = createMemo(() => otherSelections(store.people?.() ?? [], account?.name));
	const remoteHeldBy = (id) => remoteSelections().filter((p) => p.nodes.includes(id)).map((p) => p.colour);
	const remotePointers = createMemo(() => otherCursors(store.cursors?.() ?? {}, { viewer: store.viewerId, me: account?.name }));
	const expressionRefSource = createMemo(() => {
		const map = new Map();
		for (const edge of Object.values(edges())) {
			if (!isExpressionSource(edge.from)) continue;
			const target = expressionReferences(edge.from.expression).find((ref) => ref.node !== undefined)?.node;
			if (target) map.set(`${edge.to?.node}\0${edge.to?.input}`, target);
		}
		return map;
	});
	// Opening view: once the initial Document arrives, pan to its last-added node if nothing is on screen.
	let openedOnce = false;
	createEffect(() => {
		const doc = store.document();
		if (openedOnce || !doc || !board) return;
		openedOnce = true;
		const rect = board.getBoundingClientRect();
		const viewport = { width: rect.width || globalThis.innerWidth, height: rect.height || globalThis.innerHeight };
		const panTo = openingPan(doc, view(), viewport);
		if (panTo) store.updateView((v) => panView(v, panTo));
	});
	const revealNode = (id) => {
		const node = document().nodes[id];
		if (!node || !board) return;
		select({ nodes: [id], edges: [] });
		const rect = board.getBoundingClientRect();
		const viewport = { width: rect.width || globalThis.innerWidth, height: rect.height || globalThis.innerHeight };
		if (!inView(node, view(), viewport)) {
			onUserCamera();
			store.updateView((v) => panView(v, centredPan(node, v, viewport)));
		}
	};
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
	let boardOrigin = null;
	let panning = false;

	const measure = () => {
		if (!board) return;
		const rect = board.getBoundingClientRect();
		boardOrigin = { x: rect.left, y: rect.top };
	};
	const origin = () => {
		if (!boardOrigin) measure();
		return boardOrigin ?? { x: 0, y: 0 };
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
			onStart: () => {
				panning = true;
			},
			onMove: ({ dx, dy }) => {
				onUserCamera();
				store.updateView((v) => panView(v, { x: start.x + dx, y: start.y + dy }));
			},
			onEnd: (_, { moved, canceled }) => {
				panning = false;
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
					// Clicking a Frame in Tune mode spotlights it so the Outline shows what feeds it (v1).
					if (mode() === "tune" && store.document().nodes[id]?.component === FRAME) store.updateView((v) => spotlightView(v, id));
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

	// The wires a marquee crosses: each drawn path (Board coordinates, whatever the edge shape) sampled every few
	// pixels, hit when a sample falls inside `rect`.
	function sweptEdges(rect) {
		const hit = new Set();
		for (const path of board.querySelectorAll("path.edge-hit[data-edge-id]")) {
			const id = path.dataset.edgeId;
			if (hit.has(id)) continue;
			const length = path.getTotalLength();
			for (let along = 0; along <= length; along += 4) {
				const { x, y } = path.getPointAtLength(along);
				if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
					hit.add(id);
					break;
				}
			}
		}
		return [...hit];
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
				const rect = rectOf(sample);
				select({ nodes: marqueeHits(rect, visible), edges: sweptEdges(rect) }, { add: event.shiftKey && (base.nodes.length > 0 || base.edges.length > 0) });
			},
		});
	}

	function press(event) {
		if (event.button === 1 || (event.button === 0 && spaceHeld())) return event.preventDefault(), pan(event);
		const port = event.target.closest(".port");
		if (event.button === 2 && !event.target.closest(INTERACTIVE)) {
			const wire = event.target.closest("[data-edge-id]");
			const node = event.target.closest(".node");
			return onRadial?.(event, wire ? { edges: [wire.dataset.edgeId] } : node ? { nodes: [node.dataset.nodeId] } : {});
		}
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
	// Raw trackpad bursts arrive faster than display refresh, so updates are coalesced to one rAF flush per frame.
	const wheelBatch = createWheelBatcher({
		onFlush({ dx, dy, factor, clientX, clientY }) {
			onUserCamera();
			store.updateView((v) => {
				let next = v;
				if (dx || dy) next = panView(next, { x: next.pan.x + dx, y: next.pan.y + dy });
				if (factor !== 1) next = zoomView(next, toBoard(next, origin(), { x: clientX, y: clientY }), next.zoom * factor);
				return next;
			});
		},
	});
	function wheel(event) {
		event.preventDefault();
		const scale = event.deltaMode === 1 ? 16 : 1;
		wheelBatch.push({ deltaX: event.deltaX * scale, deltaY: event.deltaY * scale, zoom: event.ctrlKey || event.metaKey, clientX: event.clientX, clientY: event.clientY });
	}

	onMount(() => {
		measure();
		const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
		observer?.observe(board);
		board.addEventListener("wheel", wheel, { passive: false });
		const key = (event, held) => event.code === "Space" && !event.target.closest?.(INTERACTIVE) && (event.preventDefault(), setSpaceHeld(held));
		const down = (event) => key(event, true);
		const up = (event) => key(event, false);
		const onResize = () => {
			measure();
			setWindowSize({ width: globalThis.innerWidth, height: globalThis.innerHeight });
		};
		const onPointerMove = (event) => !panning && event.buttons === 0 && store.channel?.cursor?.(pointer({ x: event.clientX, y: event.clientY }));
		const onLeave = () => store.channel?.cursor?.(null);
		const onVisibility = () => globalThis.document.visibilityState === "hidden" && onLeave();
		board.addEventListener("pointermove", onPointerMove);
		board.addEventListener("pointerleave", onLeave);
		globalThis.document.addEventListener("visibilitychange", onVisibility);
		globalThis.document.addEventListener("keydown", down);
		globalThis.document.addEventListener("keyup", up);
		globalThis.addEventListener("resize", onResize);
		onCleanup(() => (
			wheelBatch.stop(),
			observer?.disconnect(),
			board.removeEventListener("pointermove", onPointerMove),
			board.removeEventListener("pointerleave", onLeave),
			globalThis.document.removeEventListener("visibilitychange", onVisibility),
			globalThis.document.removeEventListener("keydown", down),
			globalThis.document.removeEventListener("keyup", up),
			globalThis.removeEventListener("resize", onResize)
		));
	});

	const related = (line) => selectedEdges().has(line.id) || line.ends.some((id) => selectedNodes().has(id));
	const spotFrame = createMemo(() => (spotlight() && document().nodes[spotlight()]?.component === FRAME ? spotlight() : null));
	const spotPicture = createMemo(() => (spotFrame() ? (framePicture(evaluation(), spotFrame()) ?? EMPTY) : EMPTY), undefined, { equals: samePicture });
	const spotScale = () => spotlightScale(spotPicture(), windowSize());
	const element = el(
		"div.board",
		{ ref: (node) => (board = node), classList: () => ({ panning: spaceHeld(), "ports-hidden": !filters().ports, "bare-frames": filters().bareFrames }), "on:pointerdown": press, "on:contextmenu": (event) => event.preventDefault() },
		h(Show, { when: spotFrame }, (frameId) =>
			el(
				"div.spotlight",
				{ classList: () => ({ locked: spotlightLocked() }), style: () => ({ left: "35px", top: "35px", transform: `scale(${spotScale()})` }) },
				FrameDisplay({ picture: spotPicture, store, evaluation, id: frameId(), backdrop: true, scale: spotScale }),
			),
		),
		h(
			"div.board-world",
			{ style: () => ({ transform: `translate(${panPos().x}px, ${panPos().y}px) scale(${zoomLevel()})` }) },
			h(For, { each: containers }, (id) => ContainerBox({ id, store, evaluation, depth: () => depth(id), target: () => drop() === id, selected: () => selectedNodes().has(id), box: () => layout()[id]?.strip ?? containerBox(id, layout(), index()), collapsed: () => collapsed(id), onToggle: () => toggleCollapsed(id), onHeaderDown: (event) => event.button === 0 && (event.stopPropagation(), dragNodes(event, id)) })),
			WireLayer({ lines, selected: (id) => selectedEdges().has(id), hidden: () => filters().wires === "none", dimmed: (line) => filters().wires === "dim" && !related(line), related }),
			h(For, { each: () => Object.keys(document().nodes) }, (id) => NodeBox({ id, node: () => document().nodes[id], box: () => layout()[id], store, evaluation, failures, selected: selectedNodes, remoteColours: () => remoteHeldBy(id), spotlight, wired, exprRef: (input) => expressionRefSource().get(`${id}\0${input}`), onReveal: revealNode, hot: () => draft()?.hot, shown, lit, index, drop, depth: () => depth(id), boxed: () => containers().includes(id), onFold: () => toggleCollapsed(id), onResize: (event, direction) => resizeBox(event, id, direction) })),
			h(For, { each: remotePointers }, (cursor) => CursorView({ cursor, zoom: zoomLevel })),
			h(Show, { when: marquee }, () => el("div.marquee", { style: () => boxStyle(marquee()) })),
			h(Show, { when: draft }, () => el("svg.edges.draft", h("path.drawing", { classList: () => ({ aimed: Boolean(draft().hot) }), d: () => `M ${draft().from.x} ${draft().from.y} L ${draft().to.x} ${draft().to.y}` }))),
		),
	);
	// The nodes the Board draws now (after the mode, filters, Focus and collapsed Containers): what ⌘A selects, as v1's.
	return Object.assign(element, { shownNodes: () => Object.keys(document().nodes).filter((id) => shown().has(id)), revealNode });
}

function CursorView({ cursor, zoom }) {
	const colour = presenceColour(cursor.name);
	return el(
		"div.live-cursor",
		{ style: () => ({ transform: `translate(${cursor.at.x}px, ${cursor.at.y}px)`, "--cursor-colour": colour }) },
		h(
			"div.live-cursor-body",
			{ style: () => ({ transform: `scale(${1 / zoom()})` }) },
			h("svg.live-cursor-arrow", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true" }, h("path", { d: "M1 1 L1 13 L4.5 9.8 L7.2 15 L9.4 14 L6.8 8.9 L11.5 8.9 Z" })),
			h("span.live-cursor-name", cursor.name),
		),
	);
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

function NodeBox({ id, node, box, store, evaluation, failures, selected, remoteColours = () => [], spotlight, wired, exprRef = () => null, onReveal = () => {}, hot, shown, lit, index, drop, depth, boxed, onFold, onResize }) {
	const isFrame = createMemo(() => node()?.component === FRAME);
	const display = createMemo(() => evaluation()?.results[id]?.component?.display);
	const picture = createMemo(() => framePicture(evaluation(), id) ?? EMPTY, undefined, { equals: samePicture });
	const issue = () => evaluation()?.results[id]?.error ?? failures()[node()?.component] ?? (evaluation()?.results[id]?.missingComponent && `${evaluation().results[id].missingComponent} is not loaded`);
	const names = (side) => createMemo(() => box()?.[side].map((p) => p.name) ?? [], [], { equals: sameList });
	const inputs = names("inputs");
	const outputs = names("outputs");
	const port = (side, name) => {
		const arrow = Arrow();
		const refTarget = () => (side === "input" ? exprRef(name) : null);
		return el(
			"div.port",
			{ classList: () => ({ [side]: true, connected: side === "input" && wired().has(`${id}\0${name}`), hot: hot()?.node === id && hot()?.name === name }), "data-node": id, "data-port": name, "data-side": side },
			...(side === "input"
				? [arrow, name, h(Show, { when: refTarget }, (target) => h("button.port-ref", { type: "button", title: () => `Reveal ${target()}`, "on:pointerdown": (e) => e.stopPropagation(), "on:click": (e) => (e.stopPropagation(), onReveal(target())) }, "="))]
				: [name, arrow]),
		);
	};
	const icon = ComponentIcon({ name: () => node()?.component, version: () => store.document()?.components?.[node()?.component], component: () => evaluation()?.results[id]?.component });
	return el(
		"div.node",
		{
			"data-node-id": id,
			classList: () => ({ frame: isFrame(), marks: box()?.outputs.some((o) => o.kind === "marks"), broken: Boolean(issue()), selected: selected().has(id), target: drop() === id, spotlight: spotlight() === id, dimmed: lit() !== null && !lit().has(id), member: index().containerOf(id) !== null, "container-card": boxed(), hidden: !shown().has(id) || Boolean(box()?.strip), folded: Boolean(box()?.folded), "pass-through": Boolean(node()?.passThrough) }),
			style: () => {
				if (!box()) return { display: "none" };
				const colours = remoteColours();
				const rings = colours.length ? {
					...(selected().has(id) ? {} : { outline: `2px solid ${colours[0]}` }),
					"box-shadow": colours.map((colour, i) => `0 0 0 ${2 + 3 * i + (selected().has(id) ? 3 : 0)}px ${colour}`).join(", "),
				} : {};
				return { ...boxStyle(box()), "z-index": 2 * depth() + 1, ...rings };
			},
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
