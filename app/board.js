// The Board: the pannable, zoomable ground with one box per node, its ports, wires and Container boxes, and every gesture on
// it (pan, zoom, node drag, marquee, Container drop, wire drawing), each through useDrag with a local preview and one
// Transaction on release. The Inspector, Outline and commands are separate (app/editor.js); this reads and writes View state.
//   .board  surface   .board-world  pan/zoom applied   .node[data-node-id]  a node   .port[data-node][data-port][data-side]
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { containerIndex, panView, pickView, zoomView, removeNodes, remove, toggleFlag } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { useDrag } from "./ui/use-drag.js";
import { FRAME, FrameDisplay, framePicture, samePicture } from "./frame.js";
import { boardLayout, portAt } from "./board/layout.js";
import { containerBox, dragTransaction, connectTransaction, dropTarget, marqueeHits, membershipPlan, moveOperations, movingWith, rectBetween, toBoard, wheelZoom } from "./board/gestures.js";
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
	const layout = createMemo(() => boardLayout(document(), components(), evaluation()?.results));
	const index = createMemo(() => containerIndex(document(), components()));
	const shown = createMemo(() => visibleNodes(document(), { mode: mode(), filters: filters(), selection: selection() }, links()));
	const lit = createMemo(() => spotlightSet(document(), spotlight(), links()));
	const lines = createMemo(() => edgeLines(document(), components(), layout(), index()).filter((line) => line.ends.every((id) => shown().has(id))));
	const wired = createMemo(() => new Set(Object.values(edges()).map((edge) => `${edge.to?.node}\0${edge.to?.input}`)));
	const containers = createMemo(() => Object.keys(document().nodes).filter((id) => index().isContainer(id) && index().membersOf(id).length && shown().has(id)), [], { equals: sameList });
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

	function pan(event) {
		const start = view().pan;
		useDrag(board, event, { threshold: 0, onMove: ({ dx, dy }) => store.updateView((v) => panView(v, { x: start.x + dx, y: start.y + dy })), onEnd: (_, { canceled }) => canceled && store.updateView((v) => panView(v, start)) });
	}

	function dragNodes(event, id) {
		const additive = event.shiftKey || event.metaKey || event.ctrlKey;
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
					if (selected && additive) select({ nodes: [id], edges: [] }, { toggle: true });
					else if (selected && !event.shiftKey) select({ nodes: [id], edges: [] });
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

	function drawWire(event, port) {
		if (!store.canEdit()) return;
		const side = port.dataset.side;
		const start = layout()[port.dataset.node][side === "output" ? "outputs" : "inputs"].find((p) => p.name === port.dataset.port);
		const other = side === "output" ? "input" : "output";
		const found = (sample) => portAt(layout(), pointer(sample), other);
		useDrag(board, event, {
			onMove: (sample) => setDraft({ from: start, to: pointer(sample), side, hot: found(sample) }),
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
				if (!moved) return event.shiftKey || select({ nodes: [], edges: [] });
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
		if (port) drawWire(event, port);
		else if (node) dragNodes(event, node.dataset.nodeId);
		else if (mute) store.canEdit() && send(toggleFlag(document(), "edges", [mute.dataset.muteEdge], "muted"));
		else if (wire) select({ nodes: [], edges: [wire.dataset.edgeId] }, { add: event.shiftKey });
		else sweep(event);
	}

	function wheel(event) {
		event.preventDefault();
		if (event.ctrlKey) {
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
	return el(
		"div.board",
		{ ref: (node) => (board = node), classList: () => ({ panning: spaceHeld(), "ports-hidden": !filters().ports, "bare-frames": filters().bareFrames }), "on:pointerdown": press, "on:contextmenu": (event) => event.preventDefault() },
		h(
			"div.board-world",
			{ style: () => ({ transform: `translate(${view().pan.x}px, ${view().pan.y}px) scale(${view().zoom})` }) },
			h(For, { each: containers }, (id) => el("div.container-box", { classList: () => ({ target: drop() === id }), style: () => boxStyle(containerBox(id, layout(), index())) })),
			WireLayer({ lines, selected: (id) => selectedEdges().has(id), hidden: () => filters().wires === "none", dimmed: (line) => filters().wires === "dim" && !related(line), related }),
			h(For, { each: () => Object.keys(document().nodes) }, (id) => NodeBox({ id, node: () => document().nodes[id], box: () => layout()[id], evaluation, failures, selected: selectedNodes, spotlight, wired, hot: () => draft()?.hot, shown, lit, index, drop })),
			h(Show, { when: marquee }, () => el("div.marquee", { style: () => boxStyle(marquee()) })),
			h(Show, { when: draft }, () => el("svg.edges.draft", h("path.drawing", { classList: () => ({ aimed: Boolean(draft().hot) }), d: () => `M ${draft().from.x} ${draft().from.y} L ${draft().to.x} ${draft().to.y}` }))),
		),
	);
}

// The old connector arrow (v1): a shaft and an open head, pointing east; blue on outputs, faint on free inputs, red on connected ones.
const Arrow = () => h("svg.arrow", { viewBox: "0 0 12 12" }, h("path", { d: "M 1 6 L 11 6 M 6 1 L 11 6 L 6 11" }));

const boxStyle = (box) => ({ left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });

function NodeBox({ id, node, box, evaluation, failures, selected, spotlight, wired, hot, shown, lit, index, drop }) {
	const isFrame = createMemo(() => node()?.component === FRAME);
	const picture = createMemo(() => framePicture(evaluation(), id) ?? EMPTY, undefined, { equals: samePicture });
	const issue = () => evaluation()?.results[id]?.error ?? failures()[node()?.component] ?? (evaluation()?.results[id]?.missingComponent && `${evaluation().results[id].missingComponent} is not loaded`);
	const names = (side) => createMemo(() => box()?.[side].map((p) => p.name) ?? [], [], { equals: sameList });
	const inputs = names("inputs");
	const outputs = names("outputs");
	const port = (side, name) => {
		const arrow = Arrow();
		return el("div.port", { classList: () => ({ [side]: true, connected: side === "input" && wired().has(`${id}\0${name}`), hot: hot()?.node === id && hot()?.name === name }), "data-node": id, "data-port": name, "data-side": side }, ...(side === "input" ? [arrow, name] : [name, arrow]));
	};
	const short = () => (node()?.component ?? "").split("/").pop();
	return el(
		"div.node",
		{
			"data-node-id": id,
			classList: () => ({ frame: isFrame(), marks: box()?.outputs.some((o) => o.kind === "marks"), broken: Boolean(issue()), selected: selected().has(id), target: drop() === id, spotlight: spotlight() === id, dimmed: lit() !== null && !lit().has(id), member: index().containerOf(id) !== null, hidden: !shown().has(id) }),
			style: () => (box() ? boxStyle(box()) : { display: "none" }),
		},
		h("div.node-title", h("span.node-icon", () => short()[0] ?? "?"), h("span.node-name", h("span.node-id", id), h("span.node-component", () => node()?.component))),
		h("div.ports", h("div.inputs", h(For, { each: inputs }, (name) => port("input", name))), h("div.outputs", h(For, { each: outputs }, (name) => port("output", name)))),
		h(Show, { when: () => box()?.picture }, () => el("div.node-body", { style: () => ({ top: `${(box()?.height ?? 0) - 2 - (box()?.picture?.height ?? 0)}px` }) }, FrameDisplay({ picture }))),
		h(Show, { when: issue }, () => el("div.node-issue", issue)),
	);
}
