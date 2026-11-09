// The Board: shows a Document's nodes, edges and clusters, and turns gestures into edits.
//
// What the Document contains changes only through transactions (built in /core/edits.js).
// How this viewer looks at it (pan, zoom, selection, open panels) is view state: kept by the
// server per viewer, never in the Document, never undoable. Gestures show live and send one
// transaction when they end.
//
//   drag background          pan              wheel / two fingers    pan
//   ⇧ drag background        select a region (nodes, edges and ties in it)   ⌘ wheel / pinch   zoom
//   click / ⇧ click a title   select           drag a title           move the selection
//   drag output → input      draw an edge     click an edge          select it
//   click an edge's dot       mute / unmute it (kept, but evaluated as no connection)
//   ⌥ drag background         tie the edges the line crosses (a tie is where they run together)
//   ⌥ drag onto a tie bar     add the edges the line crosses to that tie
//   ⌥ click an edge at a tie  untie it from that tie (the tie goes when no edge is left)
//   click / ⇧ click a tie bar  select a tie     drag a tie bar         move the selection
//   ⌫                         delete selection ⌘C ⌘V                  copy, paste
//   ⌘G                        group selection  ⌘A                     select all
//   I                         show / hide the Inspector
//   ⌘I                        two selected nodes swap connections (when every one fits the other)
//   ⌘M                        merge the first selected node into the second (same component)
//   ⇧C                        connect the first selected node to the second, picking each pair of ports
//   ⌥⌘C                       connect every output of the left node to the right one's input of its name
//   ⌘K                        command bar: add a component, run an action
//   ⌘= / ⌘-                   zoom in / out about the middle of the view
//   ⌘ click a title           pass through: skip the node's transform, hand on what it receives
//   ⌥ click a title           duplicate  ⌘⇧G  ungroup
//   S / V / T                 normal mode / view mode / tune mode   ⌘⌥⇧⏎  reset focus
//   ⇧F                        spotlight the selected Frame (again, or nothing selected: stop)
//   view mode: → ←            less / more      ↓ ↑                    narrower / wider focus (see /core/focus.js)
//   view, tune mode: Esc      back to normal mode, keeping the selection
//   tune mode: click a Frame  spotlight it: the Outline (left) lists what feeds it (see /core/outline.js)

import h from "solid-js/h";
import { For, Show, batch, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import { functionPorts, withDefaults } from "/core/evaluate.js";
import { Icon } from "./icon.js";
import { screenshotView } from "./screenshot.js";
import { crossedEdges, paddedBar, routeAt, routePath, routePoints, tieLayout } from "/core/ties.js";
import { addNode, addNodeOnEdges, connect, connectMatching, copyNodes, duplicateNodes, groupNodes, mergeNodes, moveNodes, pasteNodes, muteEdges, passThroughNodes, removeSelection, renameNode, replaceNodes, resizeNode, swapConnections, tieEdges, ungroupNodes, untieEdge } from "/core/edits.js";
import { centredPan, inView, openingPan } from "/core/opening-view.js";
import { FULL, LEVELS, gridLayout, gridOrigin, levelFlags } from "/core/view-level.js";
import { FOCUS, NO_FOCUS, focusSet } from "/core/focus.js";
import { boardToScreen, pinnedPort, screenToBoard } from "/core/pinned.js";
import { sourceLabel } from "/core/inspector.js";
import { groupMoveFields, nudgeParticipants, nudgeStep, operationsFor } from "/core/handles.js";
import { Inspector } from "./inspector.js";
import { Outline } from "./outline.js";
import { NameInput } from "./name-input.js";
import { CommandBar } from "./command-bar.js";
import { ConnectBar } from "./connect-bar.js";

// Must match --border, --title and --row in tokens.css: edges meet ports at these offsets.
const TITLE = 3 + 60;
// A Frame's title bar is a slim drag strip, no icon or name; mirrored by .is-frame > .node-title.
const FRAME_TITLE = 3 + 24;
const titleHeight = (component) => (component === "frame" ? FRAME_TITLE : TITLE);

// A node's colour says what kind of thing it is: reads the Clock, a variable or function, makes
// marks, is a markdown note (sticky yellow), or anything else (grey).
function category(component) {
	if (!component) return "other";
	if (component.id === "markdown") return "note";
	if (component.time) return "time";
	if (component.relation) return "relation";
	if (Object.values(component.outputs ?? {}).some((port) => port.kind === "marks")) return "marks";
	return "other";
}
const ROW = 18;
const CLUSTER_PADDING = 16;
const MIN_NODE_WIDTH = 180;
const RESIZE_DIRECTIONS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const ZOOM = { min: 0.1, max: 4 };
const WHEEL_STEP = 10; // the most one wheel event zooms by: e^0.1, about 10%
const KEY_STEP = 1.2; // one ⌘= or ⌘- press

const selectionOf = (nodes = []) => ({ nodes, edges: [], ties: [] });
const BLANK_VIEW = { pan: { x: 0, y: 0 }, zoom: 1, selection: selectionOf(), panels: { palette: false, inspector: false } };

export function Board({ document, components, results, transact, preview, view, setView, undo = () => {}, redo = () => {} }) {
	// ---- view state
	const current = () => ({ ...BLANK_VIEW, ...view() });
	const update = (changes) => setView({ ...current(), ...changes });
	const selectedNodes = () => current().selection.nodes.filter((id) => id in document().nodes);
	const selectedEdges = () => current().selection.edges.filter((id) => id in document().edges);
	const selectedTies = () => (current().selection.ties ?? []).filter((id) => id in (document().ties ?? {}));
	const select = (nodes, edges = [], ties = []) => update({ selection: { nodes, edges, ties } });
	// Selects a node, panning to centre it when none of it is on screen (the Inspector's @ chips).
	const reveal = (id) => {
		const node = document().nodes[id];
		if (!node) return;
		const viewport = { width: innerWidth, height: innerHeight };
		const pan = inView(node, current(), viewport) ? current().pan : centredPan(node, current(), viewport);
		update({ pan, selection: selectionOf([id]) });
	};
	const toggle = (list, id) => (list.includes(id) ? list.filter((other) => other !== id) : [...list, id]);

	// Opening onto empty space (every node off screen) goes to the node added last instead. Only once,
	// as the Board opens: panning away to empty space later stays where it is. A window opened in the
	// background may have no size yet, so it waits for its first one. A headless client reproduces a
	// viewer's view exactly, so it is left alone.
	if (!new URLSearchParams(location.search).has("headless")) {
		const open = () =>
			untrack(() => {
				const pan = openingPan(document(), current(), { width: innerWidth, height: innerHeight });
				if (pan) update({ pan });
			});
		if (innerWidth > 0 && innerHeight > 0) open();
		else {
			const sized = () => innerWidth > 0 && innerHeight > 0 && (removeEventListener("resize", sized), open());
			addEventListener("resize", sized);
			onCleanup(() => removeEventListener("resize", sized));
		}
	}

	const run = ({ name, operations, rename }) => operations.length > 0 && transact(name, operations, { rename });
	// Renames a node; returns null, or the reason it was refused (shown by the name field).
	const rename = (id, name) => {
		try {
			run(renameNode(document(), id, name));
			return null;
		} catch (error) {
			return error.message;
		}
	};
	const newId = () => crypto.randomUUID().slice(0, 8);

	// ---- gestures in progress (local, never sent)
	const [drawing, setDrawing] = createSignal(null); // { from: { node, output }, x, y } while drawing an edge
	const [untieHint, setUntieHint] = createSignal(null); // { x, y } (screen) while ⌥ is over an edge at a tie
	const [tieLine, setTieLine] = createSignal(null); // { from, to, hint, screen } (Board points) while ⌥ dragging a tie line
	const [band, setBand] = createSignal(null); // { x0, y0, x1, y1 } while selecting a region

	// Stacking: a node clicked comes up over the others (local to this tab, never saved).
	const [stack, setStack] = createSignal({}); // node id → its place in the stack, higher on top
	let topmost = 0;
	const raise = (id) => stack()[id] !== topmost && setStack({ ...stack(), [id]: ++topmost });
	// A node added since the Board opened (from here, another tab or an agent) comes up on top.
	let known = null;
	createEffect(() => {
		const ids = Object.keys(document().nodes);
		if (known) untrack(() => ids.filter((id) => !known.has(id)).forEach(raise));
		known = new Set(ids);
	});

	const [sizes, setSizes] = createSignal({});
	const observer = new ResizeObserver((entries) => {
		const next = { ...sizes() };
		for (const { target } of entries) next[target.dataset.id] = { width: target.offsetWidth, height: target.offsetHeight };
		setSizes(next);
	});

	// ---- pinned nodes (view state): drawn in their own layer at a fixed screen position and size.
	// `pinned` maps a node id to its screen position, pixels from the Board's top-left corner.
	const pinned = () => current().pinned ?? {};
	const isPinned = (id) => id in pinned() && id in document().nodes;
	const pinnedIds = () => Object.keys(pinned()).filter((id) => id in document().nodes);

	// ---- Spotlight (view state): one Frame whose picture is drawn behind the Board, pinned to the
	// window SPOTLIGHT_MARGIN pixels in from its top left, at one pixel per point, or shrunk to fit
	// the window when larger. A Frame that is deleted (or stops being a Frame) leaves it, for good:
	// undoing the delete brings the node back but not the Spotlight, which is never undoable.
	const isFrame = (id) => document().nodes[id]?.component === "frame";
	const spotlight = () => (isFrame(current().spotlight) ? current().spotlight : null);
	const setSpotlight = (id) => update({ spotlight: id ?? null });
	const toggleSpotlight = (id) => setSpotlight(spotlight() === id ? null : id);
	createEffect(() => {
		const id = current().spotlight;
		if (id && !isFrame(id)) untrack(() => setSpotlight(null));
	});
	// The Spotlight is locked unless unlocked: locked, its picture takes no clicks, so the Board pans
	// and selects through it; unlocked, its Handles work as they do in the Frame.
	const spotlightLocked = () => current().spotlightLocked ?? true;
	// ⇧F: the first selected Frame, or off when it is already spotlit or no Frame is selected.
	const spotlightSelection = () => {
		const frame = selectedNodes().find(isFrame);
		setSpotlight(frame && frame !== spotlight() ? frame : null);
	};
	const [windowSize, setWindowSize] = createSignal({ width: innerWidth, height: innerHeight });
	const onWindowResize = () => setWindowSize({ width: innerWidth, height: innerHeight });
	addEventListener("resize", onWindowResize);
	onCleanup(() => removeEventListener("resize", onWindowResize));

	// ---- view level (view state): how much of the Board shows. At the lowest, Frames are laid out in
	// a grid that exists only in this view: their saved positions are untouched and they can't be dragged.
	const level = () => current().level ?? FULL;
	// Tune mode looks like the "frames only" level whatever the level is; the level itself is kept.
	const TUNE_LEVEL = LEVELS.indexOf("frames only");
	const tune = () => (current().mode ?? "normal") === "tune";
	const flags = createMemo(() => levelFlags(tune() ? TUNE_LEVEL : level()));
	const grid = createMemo(() => {
		if (!flags().grid) return null;
		const frames = Object.keys(document().nodes).filter((id) => document().nodes[id].component === "frame" && !isPinned(id));
		return gridLayout(frames, sizes(), gridOrigin(frames.map((id) => document().nodes[id])));
	});

	// ---- mode and focus (view state). Normal mode edits; view mode turns the arrows into the two view
	// axes, moving the view grid's cursor the way they point: → and ↓ show less. Focus outlives view mode until ⌘⌥⇧⏎ resets it.
	const mode = () => current().mode ?? "normal";
	const focus = () => Math.min(FOCUS.length - 1, current().focus ?? NO_FOCUS); // a view saved with more focus steps
	const visible = createMemo(() => focusSet(document(), selectedNodes(), focus()));
	// Pinned nodes always show: pinning is asking to keep a node on screen. Tune mode sets Focus aside
	// and shows Frames alone; every other node is reached through the Outline.
	const shown = (id) => isPinned(id) || (tune() ? isFrame(id) : !visible() || visible().has(id));
	// Entering tune mode opens the Inspector (what the Outline's rows are edited in) and closes the
	// Palette, whose corner the Outline takes.
	const setMode = (next) => update({ mode: next, ...(next === "tune" && !tune() && { panels: { ...current().panels, inspector: true, palette: false } }) });
	// A node's Display, mounted a second time for its row in the Outline, with what its Display on
	// the Board is given. Null without one, and for a Frame, which tune mode shows on the Board.
	const outlineDisplay = (id) => {
		const node = () => document().nodes[id];
		const component = components[node()?.component];
		if (!component?.display || component.id === "frame") return null;
		return component.display({
			id,
			data: () => withDefaults(component.schema ?? {}, node()?.data),
			result: () => results()[id],
			...fieldEdits({ id, node, transact, preview }),
			view: () => current().nodes?.[id] ?? {},
			setView: (state) => update({ nodes: { ...current().nodes, [id]: state } }),
			editor,
			outgoing: () => Object.entries(document().edges).filter(([, edge]) => edge.from.node === id),
		});
	};
	// Tune mode: a press anywhere on a Frame spotlights it (captured, since the Frame's own press stops
	// there), and a click that left nothing selected selects the Frame itself.
	const onTuneDown = (id) => tune() && isFrame(id) && spotlight() !== id && setSpotlight(id);
	const onTuneClick = (event, id) => tune() && isFrame(id) && !event.shiftKey && selectedNodes().length === 0 && select([id]);

	// Where a node is in Board units: its grid slot, the Board point under its pin, or its saved place.
	const position = (id) => {
		if (isPinned(id)) return screenToBoard(pinned()[id], current());
		if (grid()?.[id]) return grid()[id];
		const node = document().nodes[id];
		return { x: node?.x ?? 0, y: node?.y ?? 0 };
	};
	// Why evaluation ignores a Reference into `node`: `missing` or `kind`, else undefined.
	const reasonOf = (node, edgeId) => results()[node]?.broken?.find((other) => other.edge === edgeId)?.reason;
	const size = (id) => sizes()[id] ?? { width: 0, height: 0 };

	const port = (id, side, name) => {
		const names = portsOf(document(), components, id, results()[id])[side === "output" ? "outputs" : "inputs"];
		const row = Math.max(0, names.indexOf(name));
		// With port names hidden the port rows collapse, so every wire meets the node at its title.
		const offset = { x: side === "output" ? size(id).width : 0, y: flags().noPortNames ? TITLE / 2 : titleHeight(document().nodes[id]?.component) + row * ROW + ROW / 2 };
		if (isPinned(id)) return pinnedPort(pinned()[id], offset, current());
		const { x, y } = position(id);
		return { x: x + offset.x, y: y + offset.y };
	};

	// A Reference may outlive its source (ADR 0011), so only an edge with both ends on the Board is drawn.
	const drawn = (edge) => edge.from.node in document().nodes && edge.to.node in document().nodes;

	// The ties' slots and every edge's route through them (see /core/ties.js), derived each render.
	const layout = createMemo(() => {
		const ends = Object.fromEntries(
			Object.entries(document().edges).filter(([, edge]) => drawn(edge)).map(([id, edge]) => [id, { from: port(edge.from.node, "output", edge.from.output), to: port(edge.to.node, "input", edge.to.input) }])
		);
		return tieLayout({ ties: document().ties ?? {}, edges: document().edges, ends }, tieTokens().pitch);
	});
	const routeOf = (id) => layout().routes[id] ?? [];

	// What an editable Frame needs: the shared selection, results, and an `edit` for any node its
	// Handles are from (the same live/final convention as a node's own editFields).
	const editor = {
		selection: selectedNodes,
		select: (nodes) => select(nodes),
		results,
		zoom: () => current().zoom,
		spotlight,
		toggleSpotlight,
		data: (id) => withDefaults(components[document().nodes[id]?.component]?.schema ?? {}, document().nodes[id]?.data),
		editFor(id) {
			let types = null;
			return (fields, live) => {
				types ??= Object.fromEntries(Object.keys(fields).map((field) => [field, field in document().nodes[id].data ? "set" : "insert"]));
				const operations = Object.entries(fields).map(([field, value]) => ({ type: types[field], path: ["nodes", id, "data", field], value }));
				if (live) return preview(operations);
				types = null;
				transact(`set ${Object.keys(fields).join(" and ")}`, operations);
			};
		},
		// One gesture over several nodes: `(fieldsByNode, live)` previews the operations for all of
		// them, and on release commits them as a single Transaction (one Log entry).
		editMany(name) {
			let types = {};
			return (fieldsByNode, live) => {
				const operations = operationsFor(document(), fieldsByNode, types);
				if (live) return preview(operations);
				types = {};
				const nodes = Object.keys(fieldsByNode);
				transact(name ?? (nodes.length === 1 ? `move ${nodes[0]}` : `move ${nodes.length} nodes`), operations);
			};
		},
	};

	let element;
	const toBoard = (clientX, clientY) => {
		const rect = element.getBoundingClientRect();
		const { pan, zoom } = current();
		return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom };
	};

	const tieShown = (id) => layout().ties[id]?.edges.some((edge) => shown(document().edges[edge]?.from.node) && shown(document().edges[edge]?.to.node));

	// ---- background: pan, or ⇧ select a region; a click without movement clears the selection
	const onBackgroundDown = (event) => {
		if (event.target !== element && !event.target.classList.contains("board-content") && !event.target.closest(".spotlight")) return;
		const start = toBoard(event.clientX, event.clientY);
		const pan = current().pan;
		let moved = false;
		if (event.altKey && !event.shiftKey) return tieGesture(event, start);
		drag(event, {
			move(dx, dy, e) {
				moved ||= Math.hypot(dx, dy) > 3;
				if (event.shiftKey) {
					const at = toBoard(e.clientX, e.clientY);
					setBand({ x0: start.x, y0: start.y, x1: at.x, y1: at.y });
				} else {
					update({ pan: { x: pan.x + dx, y: pan.y + dy } });
				}
			},
			end() {
				if (!moved) return select([]);
				const region = band();
				if (!region) return;
				setBand(null);
				const [left, right] = [Math.min(region.x0, region.x1), Math.max(region.x0, region.x1)];
				const [top, bottom] = [Math.min(region.y0, region.y1), Math.max(region.y0, region.y1)];
				const nodes = Object.keys(document().nodes).filter((id) => {
					if (isPinned(id) || !shown(id)) return false;
					const { x, y } = position(id);
					const { width, height } = size(id);
					return x < right && x + width > left && y < bottom && y + height > top;
				});
				// A connection is caught when any part of its curve passes through the region.
				const edges = Object.entries(document().edges)
					.filter(([, edge]) => edge.from.node in document().nodes && edge.to.node in document().nodes)
					.filter(([, edge]) => shown(edge.from.node) && shown(edge.to.node))
					.filter(([id]) => {
						const points = routePoints(routeOf(id));
						return points.some((p) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom);
					})
					.map(([id]) => id);
				const ties = Object.entries(layout().ties)
					.filter(([id, tie]) => tieShown(id) && tie.x >= left && tie.x <= right && tie.y >= top && tie.y <= bottom)
					.map(([id]) => id);
				select(nodes, edges, ties);
			},
		});
	};

	// ---- ⌥ drag background: a line that ties the edges it crosses, at the mean of the crossings
	const crossedBy = (from, to) => {
		const routes = Object.fromEntries(
			Object.entries(document().edges)
				.filter(([, edge]) => drawn(edge) && shown(edge.from.node) && shown(edge.to.node))
				.map(([id]) => [id, routeOf(id)])
		);
		return crossedEdges({ from, to }, routes);
	};
	// The tie whose bar (with its padding) the point is on, if any.
	const tieAt = (point) => {
		const { padding, width } = tieTokens();
		const reach = Math.max(4, width);
		return Object.entries(layout().ties).find(([id, tie]) => {
			if (!tieShown(id)) return false;
			const [a, b] = paddedBar(tie, padding);
			const [dx, dy] = [b.x - a.x, b.y - a.y];
			const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
			return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)) <= reach;
		})?.[0];
	};
	// The tie an edge passes through at `point`: the one whose slot on the edge is near it.
	const tieOnEdge = (id, point) => {
		const list = (document().edges[id]?.ties ?? []).filter((tie) => tie in (document().ties ?? {}));
		const route = routeOf(id);
		const reach = tieTokens().padding + tieTokens().pitch;
		const near = list.map((tie, i) => ({ tie, distance: Math.hypot(route[i + 1].x - point.x, route[i + 1].y - point.y) })).filter((c) => c.distance <= reach);
		return near.sort((a, b) => a.distance - b.distance)[0]?.tie;
	};
	const tieHint = (start, to) => {
		const crossed = crossedBy(start, to);
		if (!crossed) return "";
		const target = tieAt(to);
		if (target) {
			const adding = crossed.edges.filter((edge) => !document().edges[edge].ties?.includes(target)).length;
			return adding ? `add ${adding} edge${adding === 1 ? "" : "s"} to tie` : "";
		}
		const count = crossed.edges.length;
		return count === 1 ? "add a bend" : `tie ${count} edges`;
	};
	const tieGesture = (event, start) => {
		const rect = element.getBoundingClientRect();
		drag(event, {
			move(_dx, _dy, e) {
				const to = toBoard(e.clientX, e.clientY);
				const hint = tieHint(start, to);
				setTieLine({ from: start, to, hint, screen: { x: e.clientX - rect.left, y: e.clientY - rect.top } });
			},
			end(_dx, _dy, e) {
				setTieLine(null);
				const end = toBoard(e.clientX, e.clientY);
				const crossed = crossedBy(start, end);
				if (!crossed) return;
				const target = tieAt(end);
				if (target) return run(tieEdges(document(), crossed.edges, { id: target, crossings: crossed.crossings }));
				run(tieEdges(document(), crossed.edges, { id: newId(), x: Math.round(crossed.at.x), y: Math.round(crossed.at.y), crossings: crossed.crossings }));
			},
			cancel: () => setTieLine(null),
		});
	};

	// Zooms to `target` (held within ZOOM), keeping the point under (clientX, clientY) in place.
	const zoomAt = (clientX, clientY, target) => {
		const { pan, zoom } = current();
		const next = Math.min(ZOOM.max, Math.max(ZOOM.min, target));
		const at = toBoard(clientX, clientY);
		update({ zoom: next, pan: { x: pan.x + at.x * (zoom - next), y: pan.y + at.y * (zoom - next) } });
	};

	const onWheel = (event) => {
		const content = event.target.closest?.(".node-content");
		if (
			!event.ctrlKey &&
			!event.metaKey &&
			content &&
			(content.scrollHeight > content.clientHeight || content.scrollWidth > content.clientWidth)
		)
			return;
		event.preventDefault();
		const { pan, zoom } = current();
		if (event.ctrlKey || event.metaKey) {
			// A mouse wheel notch reports ±100, a pinch a few: capping the delta keeps a notch to a small step.
			const delta = Math.max(-WHEEL_STEP, Math.min(WHEEL_STEP, event.deltaY));
			zoomAt(event.clientX, event.clientY, zoom * Math.exp(-delta * 0.01));
		} else {
			update({ pan: { x: pan.x - event.deltaX, y: pan.y - event.deltaY } });
		}
	};

	// ---- moving nodes: the whole drag is previewed in this tab and sent as one "move nodes" transaction
	const moveSelection = (event, ids, ties = selectedTies()) => {
		if (event.button !== 0 || flags().grid) return;
		event.preventDefault();
		const { zoom } = current();
		const before = document();
		let moved = null;
		drag(event, {
			move(dx, dy) {
				moved = moveNodes(before, ids, dx / zoom, dy / zoom, { ties });
				preview(moved.operations);
			},
			end: () => (moved ? run(moved) : preview(null)),
		});
	};

	// ---- resizing nodes: screen deltas become Board units; one release is one transaction.
	const onResizeDown = (event, id, direction) => {
		if (event.button !== 0 || flags().grid) return;
		event.preventDefault();
		event.stopPropagation();
		select([id]);
		const before = document();
		const node = before.nodes[id];
		const box = event.currentTarget.closest(".node");
		const initial = { width: box.offsetWidth, height: box.offsetHeight };
		const zoom = current().zoom;
		const minHeight = nodeMinHeight(portsOf(before, components, id, results()[id]), node.component);
		let resized = null;
		drag(event, {
			move(dx, dy) {
				dx /= zoom;
				dy /= zoom;
				const bounds = {};
				if (direction.includes("e") || direction.includes("w")) {
					bounds.width = Math.max(MIN_NODE_WIDTH, initial.width + (direction.includes("w") ? -dx : dx));
					if (direction.includes("w")) bounds.x = node.x + initial.width - bounds.width;
				}
				if (direction.includes("n") || direction.includes("s")) {
					bounds.height = Math.max(minHeight, initial.height + (direction.includes("n") ? -dy : dy));
					if (direction.includes("n")) bounds.y = node.y + initial.height - bounds.height;
				}
				resized = resizeNode(before, id, bounds);
				preview(resized.operations);
			},
			end() {
				if (resized?.operations.length) run(resized);
				else preview(null);
			},
			cancel: () => preview(null),
		});
	};

	const duplicate = (ids) => {
		const copy = duplicateNodes(document(), ids, { dx: 30, dy: 30, newId });
		batch(() => {
			run(copy.transaction);
			select(copy.ids);
		});
	};

	// Pins nodes where they are on screen now. Unpinning drops the pin, so a node goes back to its
	// saved place on the Board, which pinning never changed.
	const pin = (ids) => {
		const next = { ...pinned() };
		for (const id of ids) next[id] = boardToScreen(position(id), current());
		update({ pinned: next });
	};
	const unpin = (ids) => {
		const next = { ...pinned() };
		for (const id of ids) delete next[id];
		update({ pinned: next });
	};
	const togglePin = (id) => (isPinned(id) ? unpin([id]) : pin([id]));

	// Dragging a pinned node moves its screen position: view state, never a transaction.
	const movePinned = (event, id) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const start = pinned()[id];
		drag(event, { move: (dx, dy) => update({ pinned: { ...pinned(), [id]: { x: start.x + dx, y: start.y + dy } } }) });
	};

	const onTitleDown = (event, id) => {
		event.stopPropagation();
		if (isPinned(id) && !event.shiftKey) return select([id]), movePinned(event, id);
		if (event.shiftKey) return select(toggle(selectedNodes(), id), selectedEdges(), selectedTies());
		const ids = selectedNodes().includes(id) ? selectedNodes() : [id];
		if (event.metaKey || event.ctrlKey) return run(passThroughNodes(document(), ids));
		if (event.altKey) return duplicate(ids);
		if (!selectedNodes().includes(id)) select(ids);
		moveSelection(event, ids);
	};

	// ---- drawing an edge from an output to an input
	const onOutputDown = (event, from) => {
		event.stopPropagation();
		drag(event, {
			move: (_dx, _dy, e) => setDrawing({ from, ...toBoard(e.clientX, e.clientY) }),
			end(_dx, _dy, e) {
				setDrawing(null);
				const target = globalThis.document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-input]");
				if (!target) return;
				run(
					connect(document(), {
						id: newId(),
						from,
						to: { node: target.dataset.node, ...(target.dataset.input && { input: target.dataset.input }) },
					})
				);
			},
		});
	};

	const onEdgeDown = (event, id) => {
		event.stopPropagation();
		const tie = event.altKey && event.button === 0 ? tieOnEdge(id, toBoard(event.clientX, event.clientY)) : undefined;
		if (tie) return run(untieEdge(document(), id, tie));
		select(selectedNodes(), event.shiftKey ? toggle(selectedEdges(), id) : [id], event.shiftKey ? selectedTies() : []);
	};

	// A tie's bar: click selects it (⇧ adds, or takes it out again), a drag moves the selection.
	const onTieDown = (event, id) => {
		event.stopPropagation();
		if (event.button !== 0) return;
		if (event.shiftKey) return select(selectedNodes(), selectedEdges(), toggle(selectedTies(), id));
		const keep = selectedTies().includes(id);
		if (!keep) select([], [], [id]);
		moveSelection(event, keep ? selectedNodes() : [], keep ? selectedTies() : [id]);
	};

	// ---- adding a node from the palette, in the middle of the visible Board
	// With connections selected it goes in the middle of those it can splice (see addNodeOnEdges).
	// With nodes selected (and no connections), `replace` puts it in their place instead (see replaceNodes).
	const add = (component, { each = false, replace = false } = {}) => {
		if (replace && !selectedEdges().length && selectedNodes().length) {
			const replaced = replaceNodes(document(), components, selectedNodes(), { component, newId });
			if (replaced)
				return batch(() => {
					run(replaced.transaction);
					update({ selection: selectionOf(replaced.ids), panels: { ...current().panels, palette: false } });
				});
		}
		if (selectedEdges().length) {
			const spliced = addNodeOnEdges(document(), components, selectedEdges(), { component, newId, each });
			if (spliced)
				return batch(() => {
					run(spliced.transaction);
					update({ selection: selectionOf(spliced.ids), panels: { ...current().panels, palette: false } });
				});
		}
		const rect = element.getBoundingClientRect();
		const { x, y } = toBoard(rect.left + rect.width / 2, rect.top + rect.height / 2);
		const id = `${component}-${newId()}`;
		batch(() => {
			run(addNode(document(), { id, component, x: Math.round(x), y: Math.round(y) }));
			update({ selection: selectionOf([id]), panels: { ...current().panels, palette: false } });
		});
	};

	// ---- keyboard and clipboard (ignored while typing in a control)
	const typing = (event) => event.target.closest?.("input, textarea, select, [contenteditable]");
	const deleteSelection = () => {
		batch(() => {
			run(removeSelection(document(), { nodes: selectedNodes(), edges: selectedEdges(), ties: selectedTies() }));
			select([]);
		});
	};
	const toggleInspector = () => update({ panels: { ...current().panels, inspector: !current().panels.inspector } });
	const group = () => run(groupNodes(document(), selectedNodes(), { id: newId() }));
	// Two selected nodes trade connections when all of them fit the other (see swapConnections).
	const swappable = () => selectedNodes().length === 2 && swapConnections(document(), components, selectedNodes(), results()) !== null;
	const swap = () => {
		const swapped = selectedNodes().length === 2 && swapConnections(document(), components, selectedNodes(), results());
		if (swapped) run(swapped);
	};
	// The first selected node merges into the second, its connections moving over (see mergeNodes).
	const mergeable = () => selectedNodes().length === 2 && mergeNodes(document(), components, selectedNodes(), results()) !== null;
	const merge = () => {
		const [, into] = selectedNodes();
		const merged = into && mergeNodes(document(), components, selectedNodes(), results());
		if (merged)
			batch(() => {
				run(merged);
				select([into]);
			});
	};
	const ungroup = () => {
		const edit = ungroupNodes(document(), selectedNodes());
		if (edit.operations.length) run(edit);
	};

	// ---- connecting the first selected node to the second: by hand in the connect bar (⇧C), or
	// every port of the same name at once, from the left node into the right one (⌥⌘C, see connectMatching)
	const [connecting, setConnecting] = createSignal(null); // [from, to] while the connect bar is open
	const twoSelected = () => selectedNodes().length === 2;
	const matching = () => {
		const [a, b] = [...selectedNodes()].sort((one, other) => position(one).x - position(other).x);
		const ports = { outputs: portsOf(document(), components, a, results()[a]).outputs, inputs: portsOf(document(), components, b, results()[b]).inputs };
		return twoSelected() ? connectMatching(document(), components, [a, b], ports, { newId }) : null;
	};
	const connectMatchingPorts = () => {
		const edit = matching();
		if (edit) run(edit);
	};
	const openConnectBar = () => twoSelected() && setConnecting(selectedNodes());
	const connectBarNodes = () => {
		const [a, b] = connecting() ?? [];
		if (!document().nodes[a] || !document().nodes[b]) return null;
		const kind = (id, side, port) => {
			const declared = components[document().nodes[id].component]?.[side];
			return typeof declared === "object" ? declared[port]?.kind : undefined;
		};
		const taken = (input) => Object.values(document().edges).some((edge) => edge.to.node === b && edge.to.input === input);
		return {
			from: { label: `${document().nodes[a].component} · ${a}`, outputs: portsOf(document(), components, a, results()[a]).outputs.map((name) => ({ name, kind: kind(a, "outputs", name) })) },
			to: { label: `${document().nodes[b].component} · ${b}`, inputs: portsOf(document(), components, b, results()[b]).inputs.map((name) => ({ name, kind: kind(b, "inputs", name), connected: taken(name) })) },
		};
	};
	// Every connection picked in the connect bar, as one transaction.
	const connectPorts = (pairs) => {
		const [a, b] = connecting() ?? [];
		const operations = pairs.flatMap(([output, input]) => connect(document(), { id: newId(), from: { node: a, output }, to: { node: b, ...(input !== undefined && { input }) } }).operations);
		run({ name: "connect", operations });
	};

	// ---- the command bar (⌘K): every component to add, and the actions the keyboard also reaches
	const [commandBarOpen, setCommandBarOpen] = createSignal(false);
	const hasNodes = () => selectedNodes().length > 0;
	const hasSelection = () => hasNodes() || selectedEdges().length > 0 || selectedTies().length > 0;
	const inCluster = () => Object.values(document().clusters ?? {}).some((cluster) => cluster.nodes.some((node) => selectedNodes().includes(node)));
	// A function, not a memo: reloading swaps components in place, and the bar reads this when it opens.
	const commands = () => [
		...Object.keys(components)
			.sort()
			.map((component) => ({
				kind: "Add",
				label: component,
				icon: () => Icon(components[component], 32),
				run: ({ shift } = {}) => add(component, { each: shift, replace: shift }),
				hint: () => (selectedEdges().length > 1 ? "⏎ one for all selected connections · ⇧⏎ one per connection" : selectedEdges().length ? "⏎ goes in the middle of the selected connection" : selectedNodes().length ? "⏎ add in the middle of the view · ⇧⏎ replace the selected node, keeping compatible connections" : null),
			})),
		{ kind: "Action", label: "Undo", run: undo },
		{ kind: "Action", label: "Redo", run: redo },
		{ kind: "Action", label: "Select all", run: () => select(Object.keys(document().nodes)) },
		{ kind: "Action", label: "Pin selection to the screen", run: () => pin(selectedNodes().filter((id) => !isPinned(id))), enabled: () => selectedNodes().some((id) => !isPinned(id)) },
		{ kind: "Action", label: "Unpin selection", run: () => unpin(selectedNodes()), enabled: () => selectedNodes().some(isPinned) },
		{ kind: "Action", label: "Spotlight the selected Frame", run: spotlightSelection, enabled: () => selectedNodes().some((id) => isFrame(id) && id !== spotlight()) },
		{ kind: "Action", label: "Stop the Spotlight", run: () => setSpotlight(null), enabled: () => spotlight() !== null },
		{ kind: "Action", label: "Duplicate selection", run: () => duplicate(selectedNodes()), enabled: hasNodes },
		{ kind: "Action", label: "Group selection", run: group, enabled: hasNodes },
		{ kind: "Action", label: "Swap the two selected nodes' connections", run: swap, enabled: swappable },
		{ kind: "Action", label: "Merge the first selected node into the second", run: merge, enabled: mergeable },
		{ kind: "Action", label: "Connect the first selected node to the second…", run: openConnectBar, enabled: twoSelected },
		{ kind: "Action", label: "Connect the left selected node's outputs to the right one's inputs of the same name", run: connectMatchingPorts, enabled: () => matching() !== null },
		{ kind: "Action", label: "Ungroup selection", run: ungroup, enabled: inCluster },
		{ kind: "Action", label: "Delete selection", run: deleteSelection, enabled: hasSelection },
		{ kind: "Action", label: "Show or hide the Inspector", run: toggleInspector },
		{ kind: "Action", label: "Reset view", run: () => update({ pan: { x: 0, y: 0 }, zoom: 1 }) },
		{ kind: "Action", label: "Clear selection", run: () => select([]), enabled: hasSelection },
	];

	// ---- nudging: arrows move the selected nodes with a movable Handle by 1 point (10 with ⇧). A run
	// of presses accumulates one offset from where it began, previews live, and commits as a single
	// "nudge" Transaction once the keys go quiet (or the selection or mode changes).
	const NUDGE_QUIET = 450;
	let nudging = null;
	const commitNudge = () => {
		if (!nudging) return;
		const run = nudging;
		nudging = null;
		clearTimeout(run.timer);
		run.edit(groupMoveFields(run.participants, run.dx, run.dy), false);
	};
	const nudge = (event) => {
		const step = nudgeStep(event.key, event.shiftKey);
		if (!step || mode() !== "normal") return false;
		// A focused Display that handles arrows itself, or a handler that already used the key, keeps it.
		if (event.defaultPrevented || event.target.closest?.(".node-content")) return false;
		if (!nudging) {
			const participants = nudgeParticipants(results(), selectedNodes());
			if (!participants.length) return false;
			nudging = { participants, dx: 0, dy: 0, edit: editor.editMany("nudge") };
		}
		nudging.dx += step[0];
		nudging.dy += step[1];
		nudging.edit(groupMoveFields(nudging.participants, nudging.dx, nudging.dy), true);
		clearTimeout(nudging.timer);
		nudging.timer = setTimeout(commitNudge, NUDGE_QUIET);
		return true;
	};
	// A string, so previews (which rebuild the selection's array) don't count as a change.
	const nudgeScope = createMemo(() => `${mode()}\n${selectedNodes().join("\n")}`);
	createEffect(() => {
		nudgeScope();
		untrack(commitNudge);
	});
	onCleanup(() => untrack(commitNudge));

	const onKeyDown = (event) => {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
			event.preventDefault();
			return setCommandBarOpen(!commandBarOpen());
		}
		const command = event.metaKey || event.ctrlKey;
		if (command && (event.key === "=" || event.key === "+" || event.key === "-")) {
			event.preventDefault();
			const rect = element.getBoundingClientRect();
			return zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, current().zoom * (event.key === "-" ? 1 / KEY_STEP : KEY_STEP));
		}
		if (typing(event)) return;
		if (!command && !event.altKey && nudge(event)) return event.preventDefault();
		if (event.key === "Backspace" || event.key === "Delete") deleteSelection();
		else if (!command && !event.altKey && event.key === "i") toggleInspector();
		else if (command && !event.altKey && event.key.toLowerCase() === "i") swap();
		else if (command && !event.altKey && event.key.toLowerCase() === "m") merge();
		else if (!command && !event.altKey && event.shiftKey && event.code === "KeyC") openConnectBar();
		else if (!command && !event.altKey && event.shiftKey && event.code === "KeyF") spotlightSelection();
		else if (command && event.altKey && !event.shiftKey && event.code === "KeyC") (event.preventDefault(), connectMatchingPorts());
		else if (!command && !event.altKey && event.key === "s") setMode("normal");
		else if (!command && !event.altKey && event.key === "v") setMode("view");
		else if (!command && !event.altKey && event.key === "t") setMode("tune");
		else if (command && event.altKey && event.shiftKey && event.key === "Enter") update({ focus: NO_FOCUS });
		else if (mode() !== "normal" && event.key === "Escape") setMode("normal");
		else if (mode() === "view" && !command && (event.key === "ArrowLeft" || event.key === "ArrowRight"))
			update({ level: Math.max(0, Math.min(FULL, level() + (event.key === "ArrowRight" ? -1 : 1))) });
		else if (mode() === "view" && !command && (event.key === "ArrowUp" || event.key === "ArrowDown"))
			update({ focus: Math.max(0, Math.min(FOCUS.length - 1, focus() + (event.key === "ArrowDown" ? 1 : -1))) });
		else if (event.key === "Escape") update({ selection: selectionOf(), panels: { ...current().panels, palette: false } });
		else if (command && event.key === "a") select(Object.keys(document().nodes).filter(shown));
		else if (command && event.shiftKey && event.key.toLowerCase() === "g" && selectedNodes().length > 0) ungroup();
		else if (command && event.key === "g" && selectedNodes().length > 0) group();
		else return;
		event.preventDefault();
	};

	// A copy also records the Board point at the middle of the view. Pasting after the view has
	// moved shifts the nodes by how far that point moved, so they land where they sat on screen.
	// Pasting again without moving cascades each copy 30 further down and right.
	const CLIPBOARD = "local-publisher/nodes";
	const VIEW = "local-publisher/view";
	const viewMiddle = () => {
		const rect = element.getBoundingClientRect();
		return toBoard(rect.left + rect.width / 2, rect.top + rect.height / 2);
	};
	let lastPaste = { key: null, count: 0 };
	const onCopy = (event) => {
		const ids = selectedNodes().filter(shown);
		if (typing(event) || ids.length === 0) return;
		event.preventDefault();
		event.clipboardData.setData("text/plain", JSON.stringify({ [CLIPBOARD]: copyNodes(document(), ids), [VIEW]: viewMiddle() }));
	};
	const onPaste = (event) => {
		if (typing(event)) return;
		const text = event.clipboardData.getData("text/plain");
		let clipboard, copiedView;
		try {
			({ [CLIPBOARD]: clipboard, [VIEW]: copiedView } = JSON.parse(text));
		} catch {}
		if (!clipboard) return;
		event.preventDefault();
		const middle = viewMiddle();
		const moved = copiedView ? { x: Math.round(middle.x - copiedView.x), y: Math.round(middle.y - copiedView.y) } : { x: 0, y: 0 };
		const key = `${moved.x},${moved.y} ${text}`;
		lastPaste = { key, count: lastPaste.key === key ? lastPaste.count + 1 : moved.x || moved.y ? 0 : 1 };
		const offset = 30 * lastPaste.count;
		const { transaction, ids } = pasteNodes(document(), clipboard, { dx: moved.x + offset, dy: moved.y + offset, newId });
		batch(() => {
			run(transaction);
			select(ids);
		});
	};

	addEventListener("keydown", onKeyDown);
	addEventListener("copy", onCopy);
	addEventListener("paste", onPaste);
	onCleanup(() => {
		removeEventListener("keydown", onKeyDown);
		removeEventListener("copy", onCopy);
		removeEventListener("paste", onPaste);
	});

	// ---- rendering
	// One node, on the Board or in the pinned layer (where its position is in screen pixels).
	const nodeView = (id) =>
		NodeView({
			id,
			node: () => document().nodes[id],
			position: () => (isPinned(id) ? pinned()[id] : position(id)),
			pinned: () => isPinned(id),
			onPin: () => togglePin(id),
			onRename: (name) => rename(id, name),
			layer: () => stack()[id] ?? 0,
			onRaise: () => raise(id),
			selected: () => selectedNodes().includes(id),
			hidden: () => !shown(id),
			spotlit: () => tune() && spotlight() === id,
			onTuneDown: () => onTuneDown(id),
			onTuneClick: (event) => onTuneClick(event, id),
			components,
			connected: (input) => Object.entries(document().edges).some(([edgeId, edge]) => !edge.muted && edge.to.node === id && edge.to.input === input && !reasonOf(id, edgeId)),
			// The References into an input, each with why it isn't live, if it isn't.
			references: (input) =>
				Object.entries(document().edges)
					.filter(([, edge]) => edge.reference && !edge.muted && edge.to.node === id && edge.to.input === input)
					.map(([edgeId, edge]) => ({ source: sourceLabel(edge.from), node: edge.from.node, variable: edge.from.variable, reason: reasonOf(id, edgeId) })),
			// A Variable is selected through its writer.
			onReference: (source, variable) => {
				if (variable === undefined) return source in document().nodes && select([source]);
				const writers = Object.entries(document().nodes).filter(([, node]) => components[node.component]?.relation === "variable-writer" && node.data?.name === variable);
				if (writers.length) select([writers.at(-1)[0]]);
			},
			result: () => results()[id],
			ports: () => portsOf(document(), components, id, results()[id]),
			transact,
			preview,
			observer,
			view: () => current().nodes?.[id] ?? {},
			setView: (state) => update({ nodes: { ...current().nodes, [id]: state } }),
			outgoing: () => Object.entries(document().edges).filter(([, edge]) => edge.from.node === id),
			onTitleDown: (event) => onTitleDown(event, id),
			onResizeDown: (event, direction) => onResizeDown(event, id, direction),
			editor,
			onOutputDown: (event, output) => onOutputDown(event, { node: id, ...(output !== undefined && { output }) }),
		});

	const nodeIds = () => Object.keys(document().nodes);
	const edgeIds = () => Object.keys(document().edges).filter((id) => drawn(document().edges[id]));
	const tieIds = () => Object.keys(layout().ties);
	const clusterIds = () => Object.keys(document().clusters ?? {});

	element = h(
		"div.board",
		{
			onPointerDown: onBackgroundDown,
			onWheel,
			classList: () => ({
				"dim-edges": flags().dimEdges,
				"no-port-names": flags().noPortNames,
				"no-edges": flags().noEdges,
				"previews-only": flags().previewsOnly,
				"frames-only": flags().framesOnly,
				"bare-frames": flags().bareFrames,
				"frame-grid": flags().grid,
				tune: tune(),
			}),
		},
		// The Spotlight's picture is not drawn in tune mode, where the Spotlight says which Frame the Outline lists.
		h(Show, { when: () => (tune() ? null : spotlight()), keyed: true }, (id) =>
			SpotlightView({
				id,
				component: () => components.frame,
				data: () => withDefaults(components.frame?.schema ?? {}, document().nodes[id]?.data),
				result: () => results()[id],
				editor: { ...editor, zoom: () => 1 },
				windowSize,
				locked: spotlightLocked,
			})
		),
		h(
			"div.board-content",
			{ style: () => ({ transform: `translate(${current().pan.x}px, ${current().pan.y}px) scale(${current().zoom})` }) },
			h(For, { each: clusterIds }, (id) =>
				ClusterView({
					id,
					cluster: () => document().clusters?.[id],
					position,
					size,
					transact,
					onLabelDown: (event, members) => {
						event.stopPropagation();
						select(members);
						moveSelection(event, members);
					},
				})
			),
			h(
				"svg.edges",
				EdgeMarkers(),
				h(For, { each: edgeIds }, (id) =>
					EdgeView({
						edge: () => document().edges[id],
						route: () => routeOf(id),
						selected: () => selectedEdges().includes(id),
						hidden: () => !shown(document().edges[id]?.from.node) || !shown(document().edges[id]?.to.node),
						related: () => [document().edges[id]?.from.node, document().edges[id]?.to.node].some((node) => selectedNodes().includes(node)),
						onPointerDown: (event) => onEdgeDown(event, id),
						onPointerMove: (event) => {
							const rect = element.getBoundingClientRect();
							setUntieHint(event.altKey && tieOnEdge(id, toBoard(event.clientX, event.clientY)) ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null);
						},
						onPointerLeave: () => setUntieHint(null),
						onMute: () => run(muteEdges(document(), [id])),
					})
				),
				h(For, { each: tieIds }, (id) =>
					TieView({
						tie: () => layout().ties[id],
						hidden: () => !tieShown(id),
						selected: () => selectedTies().includes(id),
						onPointerDown: (event) => onTieDown(event, id),
						padding: tieTokens().padding,
					})
				),
				h(Show, { when: tieLine }, () => h("path.drawing", { d: () => `M ${tieLine().from.x} ${tieLine().from.y} L ${tieLine().to.x} ${tieLine().to.y}` })),
				h(Show, { when: drawing }, () => {
					const start = () => port(drawing().from.node, "output", drawing().from.output);
					return h("path.drawing", { d: () => routePath([start(), drawing()]) });
				})
			),
			h(For, { each: () => nodeIds().filter((id) => !isPinned(id)) }, (id) => nodeView(id)),
			h(Show, { when: band }, () =>
				h("div.band", {
					style: () => ({
						left: `${Math.min(band().x0, band().x1)}px`,
						top: `${Math.min(band().y0, band().y1)}px`,
						width: `${Math.abs(band().x1 - band().x0)}px`,
						height: `${Math.abs(band().y1 - band().y0)}px`,
					}),
				})
			)
		),
		h(Show, { when: () => tieLine()?.hint }, () => h("div.tie-hint", { style: () => ({ left: `${tieLine().screen.x + 14}px`, top: `${tieLine().screen.y + 14}px` }) }, () => tieLine().hint)),
		h(Show, { when: untieHint }, () => h("div.tie-hint", { style: () => ({ left: `${untieHint().x + 14}px`, top: `${untieHint().y + 14}px` }) }, "untie")),
		h("div.pinned-layer", h(For, { each: pinnedIds }, (id) => nodeView(id))),
		CommandBar({ open: commandBarOpen, setOpen: setCommandBarOpen, commands }),
		ConnectBar({ nodes: connectBarNodes, close: () => setConnecting(null), connect: connectPorts }),
		// The Outline takes the Palette's corner in tune mode.
		h(Show, {
			when: tune,
			fallback: () =>
				Palette({
					open: () => current().panels.palette,
					setOpen: (palette) => update({ panels: { ...current().panels, palette } }),
					components,
					add,
					spotlight,
					spotlightLocked,
					setSpotlightLocked: (spotlightLocked) => update({ spotlightLocked }),
				}),
		}, () =>
			Outline({
				document,
				components,
				frame: spotlight,
				settings: () => current().outline,
				setSettings: (outline) => update({ outline }),
				selection: selectedNodes,
				select: (nodes) => select(nodes),
				display: outlineDisplay,
			})
		),
		ModeSwitch({ mode, setMode }),
		ViewLevel({ level, setLevel: (next) => update({ level: next }), focus, setFocus: (next) => update({ focus: next }), mode }),
		Inspector({
			open: () => Boolean(current().panels.inspector),
			setOpen: (inspector) => update({ panels: { ...current().panels, inspector } }),
			document,
			components,
			results,
			selection: selectedNodes,
			transact,
			preview,
			rename,
			reveal,
		})
	)();
	return element;
}

// Normal, view or tune mode, bottom centre (also S, V and T).
function ModeSwitch({ mode, setMode }) {
	const button = (name, glyph, title) =>
		h("button", { classList: () => ({ active: mode() === name }), title, onClick: () => setMode(name) }, glyph);
	return h(
		"div.mode-switch",
		{ onPointerDown: (event) => event.stopPropagation() },
		button("normal", "✎", "Normal mode: edit (S)"),
		button("view", "◉", "View mode: ←/→ view level, ↑/↓ focus (V)"),
		button("tune", "≡", "Tune mode: Frames only; click one to list what feeds it (T)")
	);
}

// The view grid, bottom right: one dot per view level (columns) and Focus (rows). The top-left is
// everything showing; each step right or down shows less, down to frames in a grid, selection only. Dragging the cursor jumps it from dot to dot, always
// the nearest one, and the view follows live.
const CELL = 14;
function ViewLevel({ level, setLevel, focus, setFocus, mode }) {
	const rows = FOCUS.length;
	const clamp = (value, max) => Math.max(0, Math.min(max, value));
	const at = (grid, event) => {
		const rect = grid.getBoundingClientRect();
		return { x: clamp(event.clientX - rect.left - CELL / 2, FULL * CELL), y: clamp(event.clientY - rect.top - CELL / 2, (rows - 1) * CELL) };
	};
	const settle = ({ x, y }) => {
		const nextLevel = FULL - Math.round(x / CELL);
		const nextFocus = Math.round(y / CELL);
		if (nextLevel !== level()) setLevel(nextLevel);
		if (nextFocus !== focus()) setFocus(nextFocus);
	};
	const onGridDown = (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const grid = event.currentTarget;
		settle(at(grid, event));
		drag(event, { move: (dx, dy, e) => settle(at(grid, e)) });
	};
	const cursor = () => ({ x: (FULL - level()) * CELL, y: focus() * CELL });
	return h(
		"div.view-level",
		{
			classList: () => ({ "view-mode": mode() === "view" }),
			onPointerDown: (event) => event.stopPropagation(),
			onWheel: (event) => event.stopPropagation(),
		},
		h(
			"div.view-grid",
			{
				title: () => `${LEVELS[level()]} · focus: ${FOCUS[focus()]}`,
				style: { width: `${(FULL + 1) * CELL}px`, height: `${rows * CELL}px`, "--cell": `${CELL}px` },
				onPointerDown: onGridDown,
			},
			h("div.view-grid-cursor", {
				style: () => ({ left: `${cursor().x + CELL / 2}px`, top: `${cursor().y + CELL / 2}px` }),
			})
		)
	);
}

// Saves what is on screen now, without the panels, as this Document's preview on the Documents page.
function PreviewButton() {
	const [state, setState] = createSignal("idle"); // idle | saving | saved | failed
	const name = decodeURIComponent(location.pathname.split("/")[2] ?? "");
	const save = async () => {
		setState("saving");
		globalThis.document.body.classList.add("capturing");
		try {
			const { data } = await screenshotView();
			const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
			const response = await fetch(`/api/documents/${encodeURIComponent(name)}/preview`, { method: "POST", headers: { "content-type": "image/png" }, body: bytes });
			if (!response.ok) throw new Error(await response.text());
			setState("saved");
		} catch (error) {
			console.warn("preview image not saved:", error);
			setState("failed");
		} finally {
			globalThis.document.body.classList.remove("capturing");
			setTimeout(() => setState("idle"), 1500);
		}
	};
	const labels = { idle: "use as preview image", saving: "saving…", saved: "saved", failed: "couldn't save" };
	return h("button", { onClick: save, disabled: () => state() === "saving" }, () => labels[state()]);
}

function Palette({ open, setOpen, components, add, spotlight = () => null, spotlightLocked = () => true, setSpotlightLocked = () => {} }) {
	return h(
		"div.palette",
		{ onPointerDown: (event) => event.stopPropagation() },
		h("div.palette-buttons", h("button", { onClick: () => setOpen(!open()) }, () => (open() ? "×" : "+")),
			PreviewButton(),
			// The Spotlight's lock, shown while a Frame is spotlit.
			h(Show, { when: spotlight }, () =>
				h(
					"button.spotlight-lock",
					{
						classList: () => ({ active: !spotlightLocked() }),
						title: () => (spotlightLocked() ? "The Spotlight is locked: clicks pass through it to the Board. Click to unlock and edit in it." : "The Spotlight is unlocked: its Handles can be used. Click to lock."),
						onClick: () => setSpotlightLocked(!spotlightLocked()),
					},
					() => (spotlightLocked() ? "spotlight locked" : "spotlight unlocked")
				)
			)
		),
		h(Show, { when: open }, () =>
			h(
				"ul",
				Object.keys(components)
					.sort()
					.map((component) => h("li", h("button", { onClick: () => add(component) }, component)))
			)
		)
	);
}

function ClusterView({ id, cluster, position, size, transact, onLabelDown }) {
	const members = () => cluster()?.nodes ?? [];
	const box = () => {
		const boxes = members().map((node) => ({ ...position(node), ...size(node) }));
		if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
		const left = Math.min(...boxes.map((b) => b.x)) - CLUSTER_PADDING;
		const top = Math.min(...boxes.map((b) => b.y)) - CLUSTER_PADDING;
		const right = Math.max(...boxes.map((b) => b.x + b.width)) + CLUSTER_PADDING;
		const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + CLUSTER_PADDING;
		return { x: left, y: top, width: right - left, height: bottom - top };
	};
	const rename = () => {
		const label = prompt("Group label", cluster().label);
		if (label !== null && label !== cluster().label)
			transact("rename group", [{ type: "set", path: ["clusters", id, "label"], value: label }]);
	};
	return h(
		"div.cluster",
		{
			style: () => ({ left: `${box().x}px`, top: `${box().y}px`, width: `${box().width}px`, height: `${box().height}px` }),
		},
		h("div.cluster-label", { onPointerDown: (event) => onLabelDown(event, members()), onDblClick: rename }, () => cluster()?.label)
	)(); // built here so its effects belong to this For item, not to the insert effect that re-runs on every edit
}

// The old edge ends: an X where an edge leaves, an open arrow where it arrives. Coloured by .edge-marker.
// The X sits just outside its node (refX 1) and the arrow's tip touches the input (refX 9), so neither hides under a node.
function EdgeMarkers() {
	const marker = (id, refX, d) =>
		h("marker", { id, viewBox: "0 0 10 10", refX, refY: 5, markerWidth: 4, markerHeight: 4, orient: "auto" }, h("path.edge-marker", { d }));
	return h("defs", marker("edge-x", 1, "M 2 2 L 8 8 M 8 2 L 2 8"), marker("edge-arrow", 9, "M 5 1 L 9 5 L 5 9"));
}

// Near its end an edge has a dot that mutes it: a muted edge is drawn dashed and evaluates as no connection.
const MUTE_AT = 0.85;

function EdgeView({ edge, route, selected, hidden = () => false, related, onPointerDown, onPointerMove, onPointerLeave, onMute }) {
	const d = () => routePath(route());
	const dot = () => routeAt(route(), MUTE_AT);
	return h(
		"g.edge",
		{ classList: () => ({ selected: selected(), related: related(), muted: !!edge()?.muted, reference: !!edge()?.reference, "focus-hidden": hidden() }), onPointerDown, onPointerMove, onPointerLeave },
		h("path.edge-hit", { d }),
		h("path.edge-line", { d, "marker-start": "url(#edge-x)", "marker-end": "url(#edge-arrow)" }),
		h(
			"circle.edge-mute",
			{
				cx: () => dot().x,
				cy: () => dot().y,
				r: 5,
				onPointerDown: (event) => event.stopPropagation(),
				onClick: (event) => (event.stopPropagation(), onMute()),
			},
			h("title", () => (edge()?.muted ? "unmute: let this connection through again" : "mute: keep this connection but pass nothing along it"))
		)
	)(); // see ClusterView
}

// A tie: a bar across the bundle of edges passing through it (the ends of the bar come from tieLayout).
function TieView({ tie, hidden = () => false, selected = () => false, onPointerDown, padding }) {
	const end = (sign) => paddedBar(tie(), padding)[sign < 0 ? 0 : 1];
	return h(
		"g.tie",
		{ classList: () => ({ "focus-hidden": hidden(), selected: selected() }), onPointerDown },
		h("line.tie-hit", { x1: () => end(-1).x, y1: () => end(-1).y, x2: () => end(1).x, y2: () => end(1).y }),
		h("line.tie-bar", { x1: () => end(-1).x, y1: () => end(-1).y, x2: () => end(1).x, y2: () => end(1).y })
	)();
}

// A number from a design token (a unitless custom property, as --edge-width is), or `fallback`.
function tokenNumber(name, fallback) {
	const value = parseFloat(getComputedStyle(globalThis.document.documentElement).getPropertyValue(name));
	return Number.isFinite(value) ? value : fallback;
}

// The tie tokens (see tokens.css), read once per use; the fallbacks are the token values.
function tieTokens() {
	return { pitch: tokenNumber("--tie-pitch", 6), width: tokenNumber("--tie-width", 4), padding: tokenNumber("--tie-padding", 6) };
}

// A node's ports, named. A function's ports come from its create-function's `args`; any other "ANY"
// node (a variable) has one open input that takes the name of whatever output is dropped on it.
// Outputs include the keys a node produces beyond its declared ones. The same lists position
// edges and render ports.
function portsOf(document, components, id, result) {
	const component = components[document.nodes[id]?.component];
	const declared = functionPorts(document, components, id);
	const inputs = declared?.inputs ?? (typeof component?.inputs === "string" ? [undefined] : Object.keys(component?.inputs ?? {}));
	const outputs = [...new Set([...(declared?.outputs ?? []), ...Object.keys(component?.outputs ?? {}), ...Object.keys(result?.outputs ?? {})])];
	return { inputs, outputs };
}

// The old connector arrow (old/public/svg.js svgArrow, pointing east): a shaft and an open head.
const Arrow = () => h("svg.arrow", { viewBox: "0 0 12 12" }, h("path", { d: "M 1 6 L 11 6 M 6 1 L 11 6 L 6 11" }));

function nodeMinHeight({ inputs, outputs }, component) {
	return titleHeight(component) + Math.max(inputs.length, outputs.length) * ROW + 40;
}

// The spotlit Frame, drawn by the Frame's own Display as a backdrop: SPOTLIGHT_MARGIN pixels in from
// the window's top left, at its size in points or, when that is larger than the window allows,
// scaled down to fit (never up). It neither pans nor zooms with the Board.
const SPOTLIGHT_MARGIN = 35;
export const spotlightScale = ({ width, height }, windowSize, margin = SPOTLIGHT_MARGIN) =>
	Math.max(0, Math.min(1, (windowSize.width - margin) / width, (windowSize.height - margin) / height)) || 0;

function SpotlightView({ id, component, data, result, editor, windowSize, locked = () => false }) {
	const size = () => ({ width: result()?.inputs?.width ?? data().width, height: result()?.inputs?.height ?? data().height });
	return h(
		"div.spotlight",
		{
			classList: () => ({ locked: locked() }),
			style: () => ({
				left: `${SPOTLIGHT_MARGIN}px`,
				top: `${SPOTLIGHT_MARGIN}px`,
				transform: `scale(${spotlightScale(size(), windowSize())})`,
			}),
		},
		untrack(() => component()?.display?.({ id, data, result, editor, backdrop: true, view: () => ({}), setView: () => {}, edit: () => {}, editFields: () => {}, outgoing: () => [] }))
	);
}

// The two ways a Display edits its node's data (see NodeView, and the Outline's Displays): `edit`
// one field, `editFields` several in one gesture and one undo step.
function fieldEdits({ id, node, transact, preview }) {
	// A gesture's live edits show on top of the Document, so whether the field is already stored
	// is decided once, when the gesture starts, and kept for its final edit.
	let type = null;
	const edit = (field, value, live) => {
		type ??= field in node().data ? "set" : "insert";
		const operations = [{ type, path: ["nodes", id, "data", field], value }];
		if (live) return preview(operations);
		type = null;
		transact(`set ${field}`, operations);
	};

	// Rich controls can change several data fields in one gesture and one undo step.
	let fieldTypes = null;
	// `extra` operations (a rename moving the edges that leave the renamed output) join the same
	// transaction, so undo puts everything back at once. `name` names the transaction in the Log in
	// place of the fields it sets.
	const editFields = (fields, live, extra = [], name = `set ${Object.keys(fields).join(" and ")}`) => {
		fieldTypes ??= Object.fromEntries(Object.keys(fields).map((field) => [field, field in node().data ? "set" : "insert"]));
		const operations = [
			...Object.entries(fields).map(([field, value]) => ({
				type: fieldTypes[field],
				path: ["nodes", id, "data", field],
				value,
			})),
			...extra,
		];
		if (live) return preview(operations);
		fieldTypes = null;
		transact(name, operations);
	};
	return { edit, editFields };
}

function NodeView({
	id,
	node,
	position,
	selected,
	hidden = () => false,
	spotlit = () => false,
	onTuneDown = () => {},
	onTuneClick = () => {},
	components,
	connected,
	references = () => [],
	onReference = () => {},
	result,
	ports: nodePorts,
	pinned = () => false,
	onPin = () => {},
	onRename = () => null,
	layer = () => 0,
	onRaise = () => {},
	transact,
	preview,
	observer,
	view,
	setView,
	outgoing,
	onTitleDown,
	onResizeDown,
	onOutputDown,
	editor,
}) {
	const [renaming, setRenaming] = createSignal(false);
	const component = () => components[node()?.component];
	const data = () => withDefaults(component()?.schema ?? {}, node()?.data);

	const { edit, editFields } = fieldEdits({ id, node, transact, preview });

	const ports = () =>
		h(
			"div.ports",
			h(
				"div.inputs",
				h(For, { each: () => nodePorts().inputs }, (input) =>
					h(
						"div.port.input",
						{ "data-node": id, "data-input": input ?? "", classList: () => ({ connected: connected(input) }) },
						Arrow(),
						input ?? "any",
						h(For, { each: () => references(input) }, (reference) =>
							h(
								"span.reference-marker",
								{
									title: reference.reason ? `${reference.source} (${reference.reason})` : reference.source,
									classList: () => ({ broken: !!reference.reason }),
									onPointerDown: (event) => event.stopPropagation(),
									onClick: (event) => (event.stopPropagation(), onReference(reference.node, reference.variable)),
								},
								"@"
							)
						)
					)
				)
			),
			h(
				"div.outputs",
				h(For, { each: () => nodePorts().outputs }, (output) =>
					h("div.port.output", { onPointerDown: (event) => onOutputDown(event, output) }, output, Arrow())
				)
			)
		);

	const element = h(
		"div.node",
		{
			"data-id": id,
			classList: () => ({
				errored: Boolean(result()?.error),
				selected: selected(),
				"passing-through": Boolean(node()?.passThrough),
				"focus-hidden": hidden(),
				spotlit: spotlit(),
				"has-display": Boolean(component()?.display),
				"is-frame": node()?.component === "frame",
				// Resized to a width of its own: a Display may then shrink below its default width.
				sized: node()?.width != null,
				pinned: pinned(),
				[`category-${category(component())}`]: true,
			}),
			style: () => ({
				left: `${position().x}px`,
				top: `${position().y}px`,
				"z-index": layer(),
				width: node()?.width == null ? undefined : `${Math.max(MIN_NODE_WIDTH, node().width)}px`,
				height: node()?.height == null ? undefined : `${Math.max(nodeMinHeight(nodePorts(), node()?.component), node().height)}px`,
				"min-height": `${nodeMinHeight(nodePorts(), node()?.component)}px`,
			}),
		},
		h(
			"div.node-title",
			{ onPointerDown: onTitleDown },
			() => Icon(component(), 32),
			h(
				Show,
				{
					when: renaming,
					fallback: h(
						"span.node-name",
						{ title: "Double-click to rename", onDblClick: () => setRenaming(true) },
						h("span.node-id", id),
						h("span.node-component", () => node()?.component)
					),
				},
				() => NameInput({ value: () => id, rename: onRename, done: () => setRenaming(false) })
			),
			h("button.node-pin", { title: () => (pinned() ? "Unpin from the screen" : "Pin to the screen"), onPointerDown: (event) => event.stopPropagation(), onClick: onPin }, () => (pinned() ? "unpin" : "pin"))
		),
		// Untracked: reading `component()` here would rebuild the controls on every edit, which
		// would drop a control mid-gesture.
		h(Show, { when: component }, () =>
			untrack(() => [
				ports(),
				h(
					"div.node-content",
					component().display?.({ id, data, result, edit, editFields, view, setView, editor, outgoing })
				),
			])
		),
		h(Show, { when: () => result()?.error }, () => h("div.node-error", () => result().error)),
		RESIZE_DIRECTIONS.map((direction) =>
			h("div.node-resize", {
				"data-direction": direction,
				title: `Resize ${direction.toUpperCase()}`,
				onPointerDown: (event) => onResizeDown(event, direction),
			})
		)
	)();
	// Captured, so a click anywhere on the node raises it, even where a Display stops the event.
	element.addEventListener("pointerdown", onRaise, true);
	element.addEventListener("pointerdown", onTuneDown, true);
	element.addEventListener("click", onTuneClick);
	observer.observe(element);
	onCleanup(() => observer.unobserve(element));
	return element;
}

// Follows one pointer from pointerdown to pointerup, reporting movement in screen pixels.
function drag(event, { move, end, cancel }) {
	const start = { x: event.clientX, y: event.clientY };
	const onMove = (e) => move(e.clientX - start.x, e.clientY - start.y, e);
	const cleanup = () => {
		removeEventListener("pointermove", onMove);
		removeEventListener("pointerup", onUp);
		removeEventListener("pointercancel", onCancel);
	};
	const onUp = (e) => {
		cleanup();
		end?.(e.clientX - start.x, e.clientY - start.y, e);
	};
	const onCancel = () => {
		cleanup();
		cancel?.();
	};
	addEventListener("pointermove", onMove);
	addEventListener("pointerup", onUp);
	if (cancel) addEventListener("pointercancel", onCancel);
}
