// The Board: shows a Document's nodes, edges and Container boxes, and turns gestures into edits.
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
//   ⌘I                        two selected nodes swap places and the connections that fit the other
//   ⌘M                        merge the first selected node into the second (same component)
//   ⇧C                        connect the first selected node to the second, picking each pair of ports
//   ⌥⌘C                       connect every output of the left node to the right one's input of its name
//   ⌘K                        command bar: add a component, run an action
//   ⏎ (only a Frame selected) command bar of components with marks, added wired into the Frame
//   ⌘= / ⌘-                   zoom in / out about the middle of the view
//   ⌘ click a title           pass through: skip the node's transform, hand on what it receives
//   ⌥ click a title           duplicate  ⌘⇧G  ungroup
//   ⌥⌘ click a title          duplicate without connections (only edges between the copies)
//   ⌥ / ⌥⌘ click a Handle     duplicate its node below it, with / without connections
//   S / V / T                 normal mode / view mode / tune mode   ⌘⌥⇧⏎  reset focus
//   ⇧F                        spotlight the selected Frame (again, or nothing selected: stop)
//   view mode: → ←            less / more      ↓ ↑                    narrower / wider focus (see /core/focus.js)
//   view, tune mode: Esc      back to normal mode, keeping the selection
//   tune mode: click a Frame  spotlight it: the Outline (left) lists what feeds it (see /core/outline.js)

import h from "solid-js/h";
import { For, Show, batch, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import { portKind, withDefaults } from "/core/evaluate.js";
import { blockedHandleInputs, carriesMarks, handlesMuted, routeHandleEdits } from "/core/handle-edits.js";
import { aimedInput, aimedNode } from "/core/connect-target.js";
import { expressionReferences, isExpressionSource } from "/core/expression.js";
import { componentName, findComponent, isCore } from "/core/component-versions.js";
import { Icon } from "./icon.js";
import { screenshotView } from "./screenshot.js";
import { crossedEdges, paddedBar, tieAtPoint, tieOnRoute, tieGestureHint, routeAt, routePath } from "/core/ties.js";
import { applyTransaction } from "/core/operations.js";
import { containerIndex, isStub } from "/core/containers.js";
import { addNode, addNodeIntoFrame, addToContainer, groupSelection, removeFromContainer, markComponents, addNodeOnEdges, connect, connectEach, connectMatching, copyNodes, duplicateNodes, mergeNodes, moveNodes, pasteNodes, muteEdges, muteHandles, passThroughNodes, removeSelection, renameNode, reorderWires, replaceNodes, resizeNode, swapConnections, tieEdges, untieEdge, wireEdges } from "/core/edits.js";
import { centredPan, inView, openingPan } from "/core/opening-view.js";
import { FULL, LEVELS, gridLayout, gridOrigin, levelFlags } from "/core/view-level.js";
import { FOCUS, NO_FOCUS, focusSet } from "/core/focus.js";
import { boardToScreen, screenToBoard } from "/core/pinned.js";
import { ROW, nodeShown, nodePosition, regionSelection, pastePlacement, spotlightScale, portsOf, actionableNodes, shiftedPoint, movedPastClick, boardDelta, regionBounds, resizedNode, wheelZoom, stepLevel, stepFocus, gridCursor, viewGridPoint, viewGridSelection, listedOutline, relativePoint, centrePoint, roundedPoint, frameSourcePlacement, titleParticipants, limitedFocus, horizontalOrder, keyZoom } from "/core/board-layout.js";
import { sourceLabel } from "/core/inspector.js";
import { nudgeController } from "./nudge-controller.js";
import { clock } from "./clock.js";
import { parentSelection } from "/core/handles.js";
import { editGesture } from "/core/edit-gesture.js";
import { Inspector } from "./inspector.js";
import { Outline } from "./outline.js";
import { viewWithDefaults, panView, selectView, pickIntent, deferredPickSelection, modeView, levelView, focusView, spotlightView, toggleSpotlightView, spotlightSelectionView, lockSpotlightView, panelsView, outlineView, nodeView as setNodeView, pinView, unpinView, zoomView, resetView } from "/core/view-state.js";
import { boardModel } from "./board-model.js";
import { boardRoutes } from "./board-routes.js";
import { tieTokens } from "./tie-tokens.js";
import { outline } from "/core/outline.js";
import { sameList } from "/core/stable-list.js";
import { otherSelections, presenceColour } from "/core/presence.js";
import { CURSOR_INTERVAL, otherCursors } from "/core/cursors.js";
import { cameraOf, sameCamera, tookOver } from "/core/follow.js";
import { documentReaders } from "./readers.js";
import { edgeShape } from "./edge-shape.js";
import { NameInput } from "./name-input.js";
import { CommandBar } from "./command-bar.js";
import { RadialMenu } from "./radial-menu.js";
import { DEFAULT_ARRANGEMENT, ringAt, resolveCommand } from "/core/radial-menu.js";
import * as gesture from "/core/radial-gesture.js";
import { ConnectBar } from "./connect-bar.js";
import { BACK, CAMERA, LOCKED, PIN, PINNED, PLUS, UNLOCKED } from "./glyph.js";

// Must match --node-border, --title and --row in tokens.css: edges meet ports at these offsets.
const TITLE = 1 + 60;
// A Frame's title bar is a slim drag strip, no icon or name; mirrored by .is-frame > .node-title.
const FRAME_TITLE = 1 + 24;
const titleHeight = (component) => (isCore(component, "frame") ? FRAME_TITLE : TITLE);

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
const CONTAINER_PADDING = 16;
const CONTAINER_HEADER = 64;
const COLLAPSED_WIDTH = 260; // a collapsed Container: its header alone
const COLLAPSED_HEIGHT = 52; // the strip naming the Container along its box's top edge
const MIN_NODE_WIDTH = 180;
const RESIZE_DIRECTIONS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
// `people`/`username`: who else has the Document open, and who I am (accounts only): their selections are drawn in their colours.
// `cursors`/`cursor`/`viewer`: other people's pointers to draw, a way to tell the room where mine is, and this tab's id (to hide my own).
// The node a Reference marker selects: its source, or the first node an Expression reads.
const sourceNode = (from) => (isExpressionSource(from) ? expressionReferences(from.expression).find((ref) => ref.node !== undefined)?.node : from.node);

export function Board({ document, components, results, transact, preview, view, setView, undo = () => {}, redo = () => {}, allowEdit = () => true, people = () => [], username = null, cursors = () => ({}), cursor = () => {}, viewer = null, followed = () => null, camera = () => null, stopFollowing = () => {}, arrangement = () => DEFAULT_ARRANGEMENT }) {
	const others = createMemo(() => otherSelections(people(), username));
	const pointers = createMemo(() => otherCursors(cursors(), { viewer, username }));
	const pointerIds = createMemo(() => pointers().map((pointer) => pointer.viewer), [], { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });
	const hideOnHidden = () => globalThis.document.visibilityState === "hidden" && cursor(null); // `document` here is the Document signal
	globalThis.document.addEventListener("visibilitychange", hideOnHidden);
	onCleanup(() => globalThis.document.removeEventListener("visibilitychange", hideOnHidden));
	const heldBy = (kind, id) => others().filter((person) => person[kind].includes(id)).map((person) => person.colour);
	const read = documentReaders(document);
	const { selection, pan, zoom, panels, pins, nodeViews, rawSpotlight, lock, viewLevel, viewMode, viewFocus, outlineSettings, selectedNodes, selectedEdges, selectedTies, indexedEdges } = boardModel({ view, read, results });
	const current = () => viewWithDefaults(view());
	const changeView = (step, ...args) => setView(step(current(), ...args));
	// Following: the followed person's camera becomes mine (pan and zoom only). `applied` is what was last
	// set that way; any other camera of mine means I moved myself, which stops following. Setting the view
	// goes through the usual throttled send, and an unchanged camera is not set, so two followers never loop.
	let applied = null;
	createEffect(() => {
		const next = camera();
		const who = untrack(followed);
		if (!who || next?.username !== who) return;
		untrack(() => {
			applied = next.camera;
			if (!sameCamera(next.camera, cameraOf(current()))) setView({ ...current(), pan: next.camera.pan, zoom: next.camera.zoom });
		});
	});
	createEffect(() => {
		const mine = cameraOf({ pan: pan(), zoom: zoom() });
		if (!untrack(followed)) applied = null;
		else if (tookOver(applied, mine)) stopFollowing();
	});
	const geometry = () => ({ pan: pan(), zoom: zoom() });
	const select = (nodes, edges = [], ties = []) => changeView(selectView, { nodes, edges, ties });
	const intent = (picked, options) => pickIntent(selection(), picked, options);
	const pick = (picked, options) => changeView(selectView, intent(picked, options).press);
	// Selects a node, panning to centre it when none of it is on screen (the Inspector's @ chips).
	const reveal = (id) => {
		const node = read.node(id);
		if (!node) return;
		const viewport = { width: innerWidth, height: innerHeight };
		const pan = inView(node, current(), viewport) ? current().pan : centredPan(node, current(), viewport);
		setView(selectView(panView(current(), pan), { nodes: [id] }));
	};

	// Opening onto empty space (every node off screen) goes to the node added last instead. Only once,
	// as the Board opens: panning away to empty space later stays where it is. A window opened in the
	// background may have no size yet, so it waits for its first one. A headless client reproduces a
	// viewer's view exactly, so it is left alone.
	if (!new URLSearchParams(location.search).has("headless")) {
		const open = () =>
			untrack(() => {
				const pan = openingPan(document(), current(), { width: innerWidth, height: innerHeight });
				if (pan) changeView(panView, pan);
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
	const [drawing, setDrawing] = createSignal(null); // { from: { node, output }, x, y, target? } while drawing an edge
	const [untieHint, setUntieHint] = createSignal(null); // { x, y } (screen) while ⌥ is over an edge at a tie
	const [tieLine, setTieLine] = createSignal(null); // { from, to, hint, screen } (Board points) while ⌥ dragging a tie line
	const [band, setBand] = createSignal(null); // { x0, y0, x1, y1 } while selecting a region

	// Stacking: a node clicked comes up over the others (local to this tab, never saved).
	const [stack, setStack] = createSignal({}); // node id → its place in the stack, higher on top
	let topmost = 0;
	// Raising a node raises the Containers holding it too (outermost last, so highest): a Container and
	// everything in it stack as one unit, and the unit comes up whole when any part of it is pressed.
	const raise = (id) => {
		const chain = [];
		for (let up = id; up !== null && up !== undefined && !chain.includes(up); up = containment().index.containerOf(up)) chain.push(up);
		if (chain.length === 1 && stack()[id] === topmost) return;
		setStack({ ...stack(), ...Object.fromEntries(chain.map((one) => [one, ++topmost])) });
	};
	// A node added since the Board opened (from here, another tab or an agent) comes up on top.
	let known = null;
	createEffect(() => {
		const ids = read.nodeIds();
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
	const pinned = () => pins();
	const isPinned = (id) => id in pinned() && !!read.node(id);
	const pinnedIds = createMemo(() => Object.keys(pinned()).filter((id) => read.node(id)), [], { equals: sameList });

	// ---- Spotlight (view state): one Frame whose picture is drawn behind the Board, pinned to the
	// window SPOTLIGHT_MARGIN pixels in from its top left, at one pixel per point, or shrunk to fit
	// the window when larger. A Frame that is deleted (or stops being a Frame) leaves it, for good:
	// undoing the delete brings the node back but not the Spotlight, which is never undoable.
	const isFrame = (id) => isCore(read.node(id)?.component, "frame");
	const spotlight = () => (isFrame(rawSpotlight()) ? rawSpotlight() : null);
	const setSpotlight = (id) => changeView(spotlightView, id ?? null);
	const toggleSpotlight = (id) => changeView(toggleSpotlightView, id);
	createEffect(() => {
		const id = rawSpotlight();
		if (id && !isFrame(id)) untrack(() => setSpotlight(null));
	});
	// The Spotlight is locked unless unlocked: locked, its picture takes no clicks, so the Board pans
	// and selects through it; unlocked, its Handles work as they do in the Frame.
	const spotlightLocked = () => lock();
	// ⇧F: the first selected Frame, or off when it is already spotlit or no Frame is selected.
	const spotlightSelection = () => changeView(spotlightSelectionView, actionNodes(), isFrame);
	const [windowSize, setWindowSize] = createSignal({ width: innerWidth, height: innerHeight });
	const onWindowResize = () => setWindowSize({ width: innerWidth, height: innerHeight });
	addEventListener("resize", onWindowResize);
	onCleanup(() => removeEventListener("resize", onWindowResize));

	// ---- view level (view state): how much of the Board shows. At the lowest, Frames are laid out in
	// a grid that exists only in this view: their saved positions are untouched and they can't be dragged.
	const level = () => viewLevel();
	// Tune mode looks like the "frames only" level whatever the level is; the level itself is kept.
	const TUNE_LEVEL = LEVELS.indexOf("frames only");
	const tune = () => (viewMode()) === "tune";
	const flags = createMemo(() => levelFlags(tune() ? TUNE_LEVEL : level()));
	const grid = createMemo(() => {
		if (!flags().grid) return null;
		const frames = read.nodeIds().filter((id) => isCore(read.node(id).component, "frame") && !isPinned(id));
		return gridLayout(frames, sizes(), gridOrigin(frames.map((id) => read.node(id))));
	});

	// ---- mode and focus (view state). Normal mode edits; view mode turns the arrows into the two view
	// axes, moving the view grid's cursor the way they point: → and ↓ show less. Focus outlives view mode until ⌘⌥⇧⏎ resets it.
	const mode = () => viewMode();
	const focus = () => limitedFocus(viewFocus(), FOCUS.length); // a view saved with more focus steps
	const visible = createMemo(() => focusSet({ nodes: Object.fromEntries(read.nodeIds().map((id) => [id, true])), edges: read.edges() }, selectedNodes(), focus(), indexedEdges()));
	// Pinned nodes always show: pinning is asking to keep a node on screen. Tune mode sets Focus aside
	// and shows Frames alone; every other node is reached through the Outline.
	const shown = (id) => {
		const pinned = isPinned(id);
		const inTune = !pinned && tune();
		return nodeShown({ id, pinned, tune: inTune, frame: !pinned && isFrame(id), flags: flags(), display: !!components[read.node(id)?.component]?.display, visible: !pinned && !inTune ? visible() : null });
	};
	const listed = createMemo(() => listedOutline(tune() ? outline(document(), components, spotlight(), outlineSettings()) : [], tune()));
	const actionNodes = createMemo(() => actionableNodes(selectedNodes(), { shown, listed: listed() }), [], { equals: sameList });
	// Entering tune mode opens the Inspector (what the Outline's rows are edited in) and closes the
	// Palette, whose corner the Outline takes.
	const setMode = (next) => changeView(modeView, next);
	// A node's Display, mounted a second time for its row in the Outline, with what its Display on
	// the Board is given. Null without one, and for a Frame, which tune mode shows on the Board.
	const outlineDisplay = (id) => {
		const node = () => read.node(id);
		const component = components[node()?.component];
		if (!component?.display || component.id === "frame") return null;
		return component.display({
			id,
			data: () => withDefaults(component.schema ?? {}, node()?.data),
			result: () => results()[id],
			...fieldEdits({ id, gestures }),
			view: () => nodeViews()?.[id] ?? {},
			setView: (state) => changeView(setNodeView, id, state),
			editor,
			outgoing: () => indexedEdges().outgoing(id),
		});
	};
	// Tune mode: a press anywhere on a Frame spotlights it (captured, since the Frame's own press stops
	// there), and a click that left nothing selected selects the Frame itself.
	const onTuneDown = (id) => tune() && isFrame(id) && spotlight() !== id && setSpotlight(id);
	const onTuneClick = (event, id) => tune() && isFrame(id) && !event.shiftKey && selectedNodes().length === 0 && select([id]);

	// Where a node is in Board units: its grid slot, the Board point under its pin, or its saved place.
	const position = (id) => {
		const pin = isPinned(id) ? pinned()[id] : null;
		return nodePosition({ node: read.node(id), pin, grid: pin ? null : grid()?.[id], view: pin ? geometry() : null });
	};
	// Why evaluation ignores a Reference into `node`: `missing` or `kind`, else undefined.
	const reasonOf = (node, edgeId) => indexedEdges().reason(edgeId);
	const size = (id) => sizes()[id] ?? { width: 0, height: 0 };

	const tokens = tieTokens();
	// Containers (ADR 0032): who holds whom, derived from the Document; a new value only when memberships change, so dragging does not re-route.
	const containment = createMemo(() => {
		const index = containerIndex(document(), components);
		const list = Object.keys(document().nodes ?? {}).filter((id) => index.isContainer(id)).map((id) => ({ id, members: index.descendantsOf(id) })).sort((a, b) => b.members.length - a.members.length);
		return { index, list, key: list.map((one) => `${one.id}:${index.membersOf(one.id).join(",")}>${one.members.join(",")}`).join(";") };
	}, undefined, { equals: (a, b) => a.key === b.key });
	const [dropTarget, setDropTarget] = createSignal(null); // the Container box a release would drop into
	// A Stub (a member's edge into its Container's drop input) is drawn as a short line off the member's output.
	const stubIds = createMemo(() => Object.entries(read.edges()).filter(([, edge]) => isStub(document(), components, edge, containment().index)).map(([id]) => id).sort(), [], { equals: sameList });
	const stubSet = createMemo(() => new Set(stubIds()));
	// A collapsed Container (this viewer's node view) shows only its header: its card and everything in
	// it are hidden, and edges crossing its edge attach to the header. `collapsedOwner(id)` is the
	// outermost collapsed Container whose box holds `id` (itself included), or null.
	const isCollapsed = (id) => Boolean(nodeViews()?.[id]?.collapsed);
	const toggleCollapsed = (id) => changeView(setNodeView, id, { ...(nodeViews()?.[id] ?? {}), collapsed: !isCollapsed(id) });
	const collapsedOwner = (id) => {
		const { index } = containment();
		let owner = null;
		for (let up = id; up !== null; up = index.containerOf(up)) if (isCollapsed(up) && index.membersOf(up).length) owner = up;
		return owner;
	};
	// A Container's box, from what shows inside it: its own card, each direct member's card (a folded
	// node measures as its title bar), and for a member that is itself a Container, that member's box
	// (just its header when collapsed), worked out the same way. Nodes hidden in a collapsed box keep
	// their full size on the Board, so they must not count.
	const boxRect = (id) => {
		const { index } = containment();
		const rects = [{ ...position(id), ...size(id) }, ...index.membersOf(id).map((member) => (index.membersOf(member).length ? boxRect(member) : { ...position(member), ...size(member) }))];
		const full = boxAround(rects);
		return isCollapsed(id) ? { x: full.x, y: full.y, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT } : full;
	};
	// A folded node (any node but a Container with a box, which collapses its box instead) shows only its
	// title bar; its edges attach to that bar's ends.
	const isFolded = (id) => isCollapsed(id) && !containment().index.membersOf(id).length;
	const collapsedAt = (id) => {
		const owner = collapsedOwner(id);
		if (owner !== null) return boxRect(owner);
		return isFolded(id) && !isPinned(id) ? { ...position(id), ...size(id) } : null;
	};
	const routes = boardRoutes({ stubs: stubSet, collapsedAt, read, results, components, size, pin: (id) => isPinned(id) ? pinned()[id] : null, grid, geometry, noPortNames: () => flags().noPortNames, pitch: () => tokens().pitch });
	const port = routes.port;
	const drawn = (edge) => edge.from.node in read.nodes() && edge.to.node in read.nodes();
	const layout = routes.all;
	const routeOf = routes.route;

	const gestures = editGesture({ document, preview, transact });
	const handleGestures = editGesture({ document, preview, transact, route: (fields, base, timedHandles) => routeHandleEdits(results(), fields, base, { playing: clock.playing(), timedHandles }) });
	const marksEdge = (edge) => {
		if (!edge) return false;
		const doc = document();
		const source = portKind(doc, components, edge.from.node, "outputs", edge.from.output);
		const target = portKind(doc, components, edge.to.node, "inputs", edge.to.input);
		if (source === "marks" || target === "marks") return true;
		if ((source && source !== "any") || (target && target !== "any")) return false;
		const value = results()[edge.from.node]?.outputs?.[edge.from.output];
		return (value === undefined || typeof value === "object") && carriesMarks(edge);
	};

	// What an editable Frame needs: the shared selection, results, and an `edit` for any node its
	// Handles are from (the same live/final convention as a node's own editFields).
	const editor = {
		selection: selectedNodes,
		select: (nodes, options) => pick({ nodes }, options),
		results,
		zoom: zoom,
		spotlight,
		toggleSpotlight,
		data: (id) => withDefaults(components[read.node(id)?.component]?.schema ?? {}, read.node(id)?.data),
		blockedInputs: (id) => blockedHandleInputs(results(), id, { playing: clock.playing() }),
		editFor: (id) => handleGestures.node(id),
		// The `@node.output` chip text of what feeds a node's input (the Inspector's), or null: a Handle's note when it can't edit a wired field.
		source: (id, input) => {
			const edge = indexedEdges().feeding(id, input).honoured;
			return edge ? sourceLabel(edge[1].from) : null;
		},
		// One gesture over several nodes: `(fieldsByNode, live)` previews the operations for all of
		// them, and on release commits them as a single Transaction (one Log entry).
		editMany: (name) => handleGestures.nodes(name),
		// One reorder gesture over a node's collecting input (a Handle dragging a column): the wires are
		// read once, from the Document as the drag began; `(order, live)` previews the new edge order and
		// on release commits it as one Transaction. `order[i]` is the wire that goes i-th.
		reorderWires: (id, input) => {
			const base = document();
			const wires = wireEdges(base, results(), id, input);
			const edit = handleGestures.node(id);
			return (order, live) => edit({}, live, reorderWires(base, wires, order).operations, `reorder ${input}`);
		},
		duplicateBelow: (id, options) => duplicateBelow(id, options), // declared further down
	};

	let element;
	const toBoard = (clientX, clientY) => screenToBoard(relativePoint({ x: clientX, y: clientY }, element.getBoundingClientRect()), geometry());

	// An Expression's References drawn faintly, like a Reference, from each node it reads to its input
	// (ADR 0029): { key, from, to: { node, input } } per node, while both ends are on the Board.
	const expressionLinks = createMemo(() =>
		Object.entries(read.edges()).flatMap(([id, edge]) =>
			isExpressionSource(edge.from) && !edge.muted && edge.to.node in read.nodes()
				? [...new Set(expressionReferences(edge.from.expression).map((ref) => ref.node))]
						.filter((node) => node !== undefined && node in read.nodes())
						.map((node) => ({ key: `${id}\0${node}`, from: node, to: edge.to }))
				: []
		),
		[],
		{ equals: (a, b) => a.length === b.length && a.every((link, i) => link.key === b[i].key) }
	);

	const tieShown = (id) => routes.tie(id)?.edges.some((edge) => shown(read.edge(edge)?.from.node) && shown(read.edge(edge)?.to.node));

	// ---- background: pan, or ⇧ select a region; a click without movement clears the selection
	const onBackgroundDown = (event) => {
		if (event.target !== element && !event.target.classList.contains("board-content") && !event.target.closest(".spotlight")) return;
		const start = toBoard(event.clientX, event.clientY);
		const pan = current().pan;
		let moved = false;
		if (event.altKey && !event.shiftKey) return tieGesture(event, start);
		dragBoardPointer(event, {
			move(dx, dy, e) {
				moved ||= movedPastClick(dx, dy);
				if (event.shiftKey) {
					const at = toBoard(e.clientX, e.clientY);
					setBand({ x0: start.x, y0: start.y, x1: at.x, y1: at.y });
				} else {
					changeView(panView, shiftedPoint(pan, dx, dy));
				}
			},
			end() {
				const region = band();
				setBand(null);
				if (!moved) return pick({}, { shiftKey: event.shiftKey, region: true });
				if (!region) return;
				const { nodes, edges, ties } = regionSelection(region, {
					nodeIds: read.nodeIds(), edges: read.edges(), ties: layout().ties,
					pinned: isPinned, shown, position, size, route: routeOf, tieShown, shape: edgeShape(),
				});
				pick({ nodes, edges, ties }, { shiftKey: event.shiftKey, region: true });
			},
			cancel: () => setBand(null),
		});
	};

	// ---- ⌥ drag background: a line that ties the edges it crosses, at the mean of the crossings
	const crossedBy = (from, to) => {
		const routes = Object.fromEntries(
			Object.entries(read.edges())
				.filter(([, edge]) => drawn(edge) && shown(edge.from.node) && shown(edge.to.node))
				.map(([id]) => [id, routeOf(id)])
		);
		return crossedEdges({ from, to }, routes, 48, edgeShape());
	};
	// The tie whose bar (with its padding) the point is on, if any.
	const tieAt = (point) => tieAtPoint(point, layout().ties, tieShown, tokens());
	const tieOnEdge = (id, point) => tieOnRoute(point, (read.edge(id)?.ties ?? []).filter((tie) => tie in read.ties()), routeOf(id), tokens());
	const tieHint = (start, to) => tieGestureHint(crossedBy(start, to), tieAt(to), read.edges());

	const tieGesture = (event, start) => {
		const rect = element.getBoundingClientRect();
		dragBoardPointer(event, {
			move(_dx, _dy, e) {
				const to = toBoard(e.clientX, e.clientY);
				const hint = tieHint(start, to);
				setTieLine({ from: start, to, hint, screen: relativePoint({ x: e.clientX, y: e.clientY }, rect) });
			},
			end(_dx, _dy, e) {
				setTieLine(null);
				const end = toBoard(e.clientX, e.clientY);
				const crossed = crossedBy(start, end);
				if (!crossed) return;
				const target = tieAt(end);
				if (target) return run(tieEdges(document(), crossed.edges, { id: target, crossings: crossed.crossings }));
				run(tieEdges(document(), crossed.edges, { id: newId(), ...roundedPoint(crossed.at), crossings: crossed.crossings }));
			},
			cancel: () => setTieLine(null),
		});
	};

	// Zooms to `target` (held within ZOOM), keeping the point under (clientX, clientY) in place.
	const zoomAt = (clientX, clientY, target) => {
		changeView(zoomView, toBoard(clientX, clientY), target);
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
			zoomAt(event.clientX, event.clientY, wheelZoom(zoom, event.deltaY));
		} else {
			changeView(panView, shiftedPoint(pan, -event.deltaX, -event.deltaY));
		}
	};

	// ---- moving nodes: the whole drag is previewed in this tab and sent as one "move nodes" transaction
	// Where a release would put `ids` (see ADR 0032, decisions 7-9): into the deepest Container box under the
	// pointer for loose nodes; for members only with ⌘/Ctrl held, into another box, or out when over none.
	// Boxes are measured without the dragged nodes, so a member can be pulled out of its own box.
	const dropPlan = (ids, point, release) => {
		const { index, list } = containment();
		const dragged = new Set(ids);
		for (const id of ids) index.descendantsOf(id).forEach((node) => dragged.add(node));
		let hit = null, hitArea = Infinity;
		for (const { id } of list) {
			if (dragged.has(id)) continue;
			if (index.containerOf(id) !== null && collapsedOwner(index.containerOf(id)) !== null) continue; // hidden in a collapsed box
			const draggingOut = index.descendantsOf(id).some((node) => dragged.has(node));
			const box = draggingOut ? containerBox([id, ...index.descendantsOf(id).filter((node) => !dragged.has(node) && collapsedOwner(node) === null)], position, size) : boxRect(id);
			const inside = point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
			if (inside && box.width * box.height <= hitArea) [hit, hitArea] = [id, box.width * box.height];
		}
		const add = [], remove = [];
		for (const id of ids) {
			let held = false; // a descendant of another dragged node keeps its place
			for (let up = index.containerOf(id); up !== null; up = index.containerOf(up)) held ||= ids.includes(up);
			if (held) continue;
			const own = index.containerOf(id);
			if (hit && own !== hit && (own === null || release)) add.push(id);
			else if (!hit && own !== null && release) remove.push(id);
		}
		return { hit, add, remove };
	};
	// The move plus any membership change, as one Transaction: membership is worked out against the moved Document.
	const withMembership = (before, moved, plan) => {
		const operations = [...moved.operations];
		try {
			let after = applyTransaction(before, { operations });
			if (plan.add.length) {
				const added = addToContainer(after, components, plan.add, plan.hit, { newId });
				operations.push(...added.operations);
				after = applyTransaction(after, { operations: added.operations });
			}
			if (plan.remove.length) operations.push(...removeFromContainer(after, components, plan.remove).operations);
		} catch (error) {
			console.warn("container drop skipped:", error.message);
			return moved;
		}
		return { name: moved.name, operations };
	};
	// `releasing`: the drag began with ⌘ held, so members leave their Container on release whatever ⌘ does later.
	const moveSelection = (event, ids, ties = selectedTies(), onClick = () => {}, { releasing = false } = {}) => {
		if (event.button !== 0 || flags().grid) return;
		event.preventDefault();
		const { zoom } = current();
		const before = document();
		let moved = null;
		let release = false;
		const planFor = (e) => {
			release = releasing || e.metaKey || e.ctrlKey; // ⌘ at press, or held as the drag goes
			const at = toBoard(e.clientX, e.clientY);
			return dropPlan(ids, at, release);
		};
		dragBoardPointer(event, {
			move(dx, dy, e) {
				if (!moved && !movedPastClick(dx, dy)) return;
				const delta = boardDelta(dx, dy, zoom);
				moved = moveNodes(before, ids, delta.dx, delta.dy, { ties, components });
				preview(moved.operations);
				const plan = planFor(e);
				setDropTarget(plan.add.length ? plan.hit : null);
			},
			end: (dx, dy, e) => {
				setDropTarget(null);
				if (!moved) { preview(null); onClick(); return; }
				const plan = planFor(e);
				run(plan.add.length || plan.remove.length ? withMembership(before, moved, plan) : moved);
			},
			cancel: () => { setDropTarget(null); preview(null); },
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
		dragBoardPointer(event, {
			move(dx, dy) {
				resized = resizeNode(before, id, resizedNode(node, initial, direction, dx, dy, zoom, MIN_NODE_WIDTH, minHeight));
				preview(resized.operations);
			},
			end() {
				if (resized?.operations.length) run(resized);
				else preview(null);
			},
			cancel: () => preview(null),
		});
	};

	// `connections: false` copies only the edges between the duplicated nodes (⌥⌘).
	const duplicate = (ids, { connections = true } = {}) => {
		const copy = duplicateNodes(document(), ids, { dx: 30, dy: 30, newId, connections });
		batch(() => {
			run(copy.transaction);
			select(copy.ids);
		});
	};

	// ⌘G: a new group node, just right of the selection's top, takes the selection in (core/edits.js
	// groupSelection: shared Frame edges move to the group); the group is then selected.
	// ⇧⌘G: takes the selection out of its Containers.
	const GROUP_GAP = 60;
	const group = (ids) => {
		const component = components["core/group"] ? "core/group" : "group";
		const boxes = ids.map((id) => ({ ...position(id), ...size(id) }));
		const at = roundedPoint({ x: Math.max(...boxes.map((b) => b.x + b.width)) + GROUP_GAP, y: Math.min(...boxes.map((b) => b.y)) });
		const id = `group-${newId()}`;
		try {
			const made = groupSelection(document(), components, ids, { id, component, newId, ...at });
			batch(() => {
				run(made);
				select([id]);
			});
		} catch (error) {
			console.warn("couldn't group:", error);
		}
	};
	const ungroup = (ids) => run(removeFromContainer(document(), components, ids));

	// ⌥-press on a selected node's Handle: one copy, connections kept (⌥⌘: none kept), placed under
	// the node on the Board (its measured height plus a gap) and selected in its place.
	const DUPLICATE_GAP = 30;
	const duplicateBelow = (id, { connections = true } = {}) => {
		const copy = duplicateNodes(document(), [id], { dx: 0, dy: size(id).height + DUPLICATE_GAP, newId, connections });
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
		changeView(pinView, next);
	};
	const unpin = (ids) => changeView(unpinView, ids);
	const togglePin = (id) => (isPinned(id) ? unpin([id]) : pin([id]));

	// Dragging a pinned node moves its screen position: view state, never a transaction.
	const movePinned = (event, id, onClick = () => {}) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const start = pinned()[id];
		let moved = false;
		dragBoardPointer(event, { move: (dx, dy) => { if (!moved && !movedPastClick(dx, dy)) return; moved = true; changeView(pinView, { [id]: shiftedPoint(start, dx, dy) }); }, end: () => { if (!moved) onClick(); } });
	};

	const onTitleDown = (event, id) => {
		if (event.button === 2) return radialOn(event, { nodes: [id] });
		event.stopPropagation();
		const picked = intent({ nodes: [id] }, { surface: "title", shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, defer: true });
		const ids = titleParticipants(actionNodes(), id);
		// ⌘ at press: a click toggles pass-through; a drag moves the nodes with ⌘ held, which takes members
		// out of their Container (or into another box) on release (ADR 0032).
		if (picked.action === "pass-through") {
			if (isPinned(id)) return run(passThroughNodes(document(), ids));
			return moveSelection(event, ids, selectedTies(), () => run(passThroughNodes(document(), ids)), { releasing: true });
		}
		if (picked.action === "duplicate") return duplicate(ids);
		if (picked.action === "duplicate-unconnected") return duplicate(ids, { connections: false });
		changeView(selectView, picked.press);
		if (!picked.move) return;
		const pressedSelection = selection();
		const release = () => {
			const next = deferredPickSelection(picked, pressedSelection, selection());
			if (next) changeView(selectView, next);
		};
		if (isPinned(id)) return movePinned(event, id, release);
		moveSelection(event, ids, selectedTies(), release);
	};

	// ---- drawing an edge from an output to an input. Dropped on an input port it goes there; anywhere
	// else, to the node under the pointer or the one the drag is aimed at, into the input that fits
	// (/core/connect-target.js). While dragging, the line snaps to where it would land.
	const aimedTarget = (from, point, e) => {
		const over = globalThis.document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-input]");
		if (over && over.dataset.node !== from.node) return { node: over.dataset.node, ...(over.dataset.input && { input: over.dataset.input }) };
		const rects = read.nodeIds()
			.filter((id) => id !== from.node && shown(id))
			.map((id) => ({ id, ...position(id), ...size(id) }))
			.filter((rect) => rect.width > 0 && rect.height > 0);
		const node = aimedNode(port(from.node, "output", from.output), point, rects);
		if (node === null) return null;
		const names = portsOf(document(), components, node, results()[node]).inputs;
		const inputs = names.map((name) => ({ name, kind: name === undefined ? undefined : portKind(document(), components, node, "inputs", name), point: port(node, "input", name) }));
		const found = aimedInput({ output: from.output, kind: portKind(document(), components, from.node, "outputs", from.output) }, inputs, point);
		return found && { node, ...(found.input !== undefined && { input: found.input }) };
	};
	const onOutputDown = (event, from) => {
		event.stopPropagation();
		dragBoardPointer(event, {
			move: (_dx, _dy, e) => {
				const point = toBoard(e.clientX, e.clientY);
				setDrawing({ from, ...point, target: aimedTarget(from, point, e) });
			},
			end(_dx, _dy, e) {
				const target = drawing() ? aimedTarget(from, toBoard(e.clientX, e.clientY), e) : null;
				setDrawing(null);
				if (!target) return;
				run(connect(document(), { id: newId(), from, to: target }));
			},
		});
	};

	const onEdgeDown = (event, id) => {
		if (event.button === 2) return radialOn(event, { edges: [id] });
		event.stopPropagation();
		const tie = event.altKey && event.button === 0 ? tieOnEdge(id, toBoard(event.clientX, event.clientY)) : undefined;
		if (tie) return run(untieEdge(document(), id, tie));
		pick({ edges: [id] }, { surface: "edge", shiftKey: event.shiftKey });
	};

	// A tie's bar: click selects it (⇧ adds, or takes it out again), a drag moves the selection.
	const onTieDown = (event, id) => {
		event.stopPropagation();
		if (event.button !== 0) return;
		const picked = intent({ ties: [id] }, { surface: "tie", shiftKey: event.shiftKey, defer: true });
		changeView(selectView, picked.press);
		if (!picked.move) return;
		moveSelection(event, actionNodes(), selectedTies(), () => picked.release && changeView(selectView, picked.release));
	};

	// ---- adding a node from the palette, in the middle of the visible Board
	// With connections selected it goes in the middle of those it can splice (see addNodeOnEdges).
	// With nodes selected (and no connections), `replace` puts it in their place instead (see replaceNodes).
	const add = (component, { each = false, replace = false, at = null } = {}) => {
		if (replace && !selectedEdges().length && selectedNodes().length) {
			const replaced = replaceNodes(document(), components, selectedNodes(), { component, newId });
			if (replaced)
				return batch(() => {
					run(replaced.transaction);
					setView(panelsView(selectView(current(), { nodes: replaced.ids }), { palette: false }));
				});
		}
		if (selectedEdges().length) {
			const spliced = addNodeOnEdges(document(), components, selectedEdges(), { component, newId, each });
			if (spliced)
				return batch(() => {
					run(spliced.transaction);
					setView(panelsView(selectView(current(), { nodes: spliced.ids }), { palette: false }));
				});
		}
		// `at` (a Board point, from the Radial menu) only places the plain add; the rules above ignore it.
		const rect = element.getBoundingClientRect();
		const { x, y } = at ?? screenToBoard(relativePoint(centrePoint(rect), rect), geometry());
		const id = `${componentName(component)}-${newId()}`;
		batch(() => {
			run(addNode(document(), { id, component, ...roundedPoint({ x, y }) }));
			setView(panelsView(selectView(current(), { nodes: [id] }), { palette: false }));
		});
	};

	// Adds `component` wired into `frame` (marks, and Handle when it has one), under the Frame's other
	// sources, and selects it.
	const addIntoFrame = (frame, component) => {
		const sources = Object.values(read.edges())
			.filter((edge) => edge.to.node === frame && components[read.node(edge.to.node)?.component]?.inputs?.[edge.to.input]?.kind === "marks")
			.map((edge) => edge.from.node)
			.filter((node, index, all) => all.indexOf(node) === index && read.node(node))
			.map((node) => ({ x: read.node(node).x, y: read.node(node).y, height: size(node).height }));
		const id = `${componentName(component)}-${newId()}`;
		const transaction = addNodeIntoFrame(document(), components, frame, { component, id, newId, ...roundedPoint(frameSourcePlacement(read.node(frame), sources)) });
		if (!transaction) return;
		batch(() => {
			run(transaction);
			setView(panelsView(selectView(current(), { nodes: [id] }), { palette: false }));
		});
	};

	// ---- keyboard and clipboard (ignored while typing in a control)
	const typing = (event) => event.target.closest?.("input, textarea, select, [contenteditable]");
	const deleteSelection = () => {
		batch(() => {
			run(removeSelection(document(), { nodes: actionNodes(), edges: selectedEdges(), ties: selectedTies() }));
			select([]);
		});
	};
	const toggleInspector = () => changeView(panelsView, { inspector: !panels().inspector });
	// Two selected nodes trade places and the connections that fit the other; none fitting, nothing moves (see swapConnections).
	const swappable = () => actionNodes().length === 2 && swapConnections(document(), components, actionNodes(), results()) !== null;
	const swap = () => {
		const swapped = actionNodes().length === 2 && swapConnections(document(), components, actionNodes(), results());
		if (swapped) run(swapped);
	};
	// The first selected node merges into the second, its connections moving over (see mergeNodes).
	const mergeable = () => actionNodes().length === 2 && mergeNodes(document(), components, actionNodes(), results()) !== null;
	const merge = () => {
		const [, into] = actionNodes();
		const merged = into && mergeNodes(document(), components, actionNodes(), results());
		if (merged)
			batch(() => {
				run(merged);
				select([into]);
			});
	};

	// ---- connecting the first selected node to the second: by hand in the connect bar (⇧C), or
	// every port of the same name at once, from the left node into the right one (⌥⌘C, see connectMatching)
	const [connecting, setConnecting] = createSignal(null); // [from, to] while the connect bar is open
	const twoSelected = () => actionNodes().length === 2;
	const matching = () => {
		const [a, b] = horizontalOrder(actionNodes(), position);
		const ports = { outputs: portsOf(document(), components, a, results()[a]).outputs, inputs: portsOf(document(), components, b, results()[b]).inputs };
		return twoSelected() ? connectMatching(document(), components, [a, b], ports, { newId }) : null;
	};
	const connectMatchingPorts = () => {
		const edit = matching();
		if (edit) run(edit);
	};
	const openConnectBar = () => twoSelected() && setConnecting(actionNodes());
	const connectBarNodes = () => {
		const [a, b] = connecting() ?? [];
		if (!read.node(a) || !read.node(b)) return null;
		const kind = (id, side, port) => {
			const declared = components[read.node(id).component]?.[side];
			return typeof declared === "object" ? declared[port]?.kind : undefined;
		};
		const taken = (input) => Object.values(read.edges()).some((edge) => edge.to.node === b && edge.to.input === input);
		return {
			from: { label: `${read.node(a).component} · ${a}`, outputs: portsOf(document(), components, a, results()[a]).outputs.map((name) => ({ name, kind: kind(a, "outputs", name) })) },
			to: { label: `${read.node(b).component} · ${b}`, inputs: portsOf(document(), components, b, results()[b]).inputs.map((name) => ({ name, kind: kind(b, "inputs", name), connected: taken(name) })) },
		};
	};
	// Every connection picked in the connect bar, as one transaction.
	const connectPorts = (pairs) => {
		const [a, b] = connecting() ?? [];
		run(connectEach(document(), pairs.map(([output, input]) => ({ id: newId(), from: { node: a, output }, to: { node: b, ...(input !== undefined && { input }) } }))));
	};

	// ---- the command bar (⌘K): every component to add, and the actions the keyboard also reaches
	const [commandBarOpen, setCommandBarOpen] = createSignal(false);
	// ⏎ with only a Frame selected opens the bar for that Frame: just the components with a marks output,
	// each added wired into it. Null is the ordinary bar.
	const [commandFrame, setCommandFrame] = createSignal(null);
	// A third source: the Command ids a Radial menu More… wedge carries. When set the bar lists just those, in order.
	const [commandIds, setCommandIds] = createSignal(null);
	const openCommandBar = (frame = null, ids = null) => batch(() => (setCommandFrame(frame), setCommandIds(ids), setCommandBarOpen(true)));
	const closeCommandBar = (open) => batch(() => (setCommandBarOpen(open), open || setCommandIds(null)));
	const loneFrame = () => (actionNodes().length === 1 && !selectedEdges().length && !selectedTies().length && isFrame(actionNodes()[0]) ? actionNodes()[0] : null);
	const frameCommands = (frame) =>
		markComponents(components).map((component) => ({
			kind: "Add",
			id: component,
			label: component,
			icon: () => Icon(components[component], 32),
			run: () => addIntoFrame(frame, component),
			hint: () => `⏎ add into ${frame}, its marks and Handle wired in`,
		}));
	const hasNodes = () => actionNodes().length > 0;
	const hasSelection = () => hasNodes() || selectedEdges().length > 0 || selectedTies().length > 0;
	// A function, not a memo: reloading swaps components in place, and the bar reads this when it opens.
	const commands = () => {
		if (commandFrame()) return frameCommands(commandFrame());
		const all = allCommands();
		return commandIds() ? commandIds().map((id) => resolveCommand(all, id)).filter(Boolean) : all;
	};
	const allCommands = () => [
		...Object.keys(components)
			.sort()
			.map((component) => ({
				kind: "Add",
				id: component,
				label: component,
				icon: () => Icon(components[component], 32),
				run: ({ shift, at } = {}) => add(component, { each: shift, replace: shift, at }),
				hint: () => (selectedEdges().length > 1 ? "⏎ one for all selected connections · ⇧⏎ one per connection" : selectedEdges().length ? "⏎ goes in the middle of the selected connection" : actionNodes().length ? "⏎ add in the middle of the view · ⇧⏎ replace the selected node, keeping compatible connections" : null),
			})),
		{ kind: "Action", id: "mode-normal", label: "Normal mode (edit)", run: () => setMode("normal") },
		{ kind: "Action", id: "mode-view", label: "View mode", run: () => setMode("view") },
		{ kind: "Action", id: "mode-tune", label: "Tune mode", run: () => setMode("tune") },
		{ kind: "Action", id: "undo", label: "Undo", run: undo },
		{ kind: "Action", id: "redo", label: "Redo", run: redo },
		{ kind: "Action", id: "select-all", label: "Select all", run: () => select([...read.nodeIds()]) },
		{ kind: "Action", id: "pin-selection", label: "Pin selection to the screen", run: () => pin(actionNodes().filter((id) => !isPinned(id))), enabled: () => actionNodes().some((id) => !isPinned(id)) },
		{ kind: "Action", id: "unpin-selection", label: "Unpin selection", run: () => unpin(actionNodes()), enabled: () => actionNodes().some(isPinned) },
		{ kind: "Action", id: "spotlight-selection", label: "Spotlight the selected Frame", run: spotlightSelection, enabled: () => actionNodes().some((id) => isFrame(id) && id !== spotlight()) },
		{ kind: "Action", id: "spotlight-stop", label: "Stop the Spotlight", run: () => setSpotlight(null), enabled: () => spotlight() !== null },
		{ kind: "Action", id: "group-selection", label: "Group the selection (⌘G)", run: () => group(actionNodes()), enabled: hasNodes },
		{ kind: "Action", id: "ungroup-selection", label: "Take the selection out of its Container (⇧⌘G)", run: () => ungroup(actionNodes()), enabled: () => actionNodes().some((id) => read.node(id)?.container !== undefined) },
		{ kind: "Action", id: "duplicate-selection", label: "Duplicate selection", run: () => duplicate(actionNodes()), enabled: hasNodes },
		{ kind: "Action", id: "swap", label: "Swap the two selected nodes", run: swap, enabled: swappable },
		{ kind: "Action", id: "merge", label: "Merge the first selected node into the second", run: merge, enabled: mergeable },
		{ kind: "Action", id: "connect", label: "Connect the first selected node to the second…", run: openConnectBar, enabled: twoSelected },
		{ kind: "Action", id: "connect-matching", label: "Connect the left selected node's outputs to the right one's inputs of the same name", run: connectMatchingPorts, enabled: () => matching() !== null },
		{ kind: "Action", id: "delete-selection", label: "Delete selection", run: deleteSelection, enabled: hasSelection },
		{ kind: "Action", id: "toggle-inspector", label: "Show or hide the Inspector", run: toggleInspector },
		{ kind: "Action", id: "reset-view", label: "Reset view", run: () => changeView(resetView) },
		{ kind: "Action", id: "clear-selection", label: "Clear selection", run: () => select([]), enabled: hasSelection },
	];

	// ---- the Radial menu: holding right-click or Q opens the first Ring at the pointer; moving highlights a
	// wedge, crossing a Ring wedge's outer edge opens that Ring there, releasing runs the Command (or cancels).
	// Released without leaving the dead zone, it stays open in click mode (hover, click a wedge, Esc or a click outside closes).
	// One session serves both triggers: they feed it move(dx, dy) and release({ shift }) and call close() on teardown.
	const [radial, setRadial] = createSignal(null);
	let radialClose = null; // closes the open session, if any
	let lastPointer = null; // the pointer over the Board in screen pixels: where Q opens the menu
	const openRadial = (origin, { onClose } = {}) => {
		radialClose?.();
		const rect = element.getBoundingClientRect();
		const at = toBoard(origin.x, origin.y); // where an Add lands
		const ringOf = (path) => ringAt(arrangement(), path, commands());
		let state = gesture.start({ count: ringOf([]).wedges.length, childCount: (path) => ringOf(path)?.wedges.length ?? null });
		let clicking = false;
		let closed = false;
		const local = (e) => ({ x: e.clientX - origin.x, y: e.clientY - origin.y });
		const show = () => {
			const open = state.rings.map((ring) => ring.wedge);
			const levels = state.rings.map((ring, depth) => ({ centre: ring.centre, ring: ringOf(open.slice(0, depth)), wedge: ring.wedge }));
			setRadial({ at: relativePoint(origin, rect), levels });
		};
		const wedgeAt = (path) => ringOf(path.slice(0, -1)).wedges[path.at(-1)];
		const run = (path, shift) => {
			const wedge = wedgeAt(path);
			// More… with `rest` lists just those Commands; the opening point isn't carried, so an Add goes mid-view like the bar's.
			if (wedge.kind === "more") return openCommandBar(null, wedge.rest ?? null);
			if (wedge.kind !== "command") return;
			const command = resolveCommand(commands(), wedge.id);
			// An Add of a mark component with a lone Frame selected goes into it, as in the command bar's Frame list.
			if (command?.kind === "Add" && loneFrame() && markComponents(components).includes(command.id)) addIntoFrame(loneFrame(), command.id);
			else if (command?.kind === "Add") command.run({ shift, at });
			else command?.run({ shift });
		};
		const hover = (e) => {
			state = gesture.hover(state, local(e));
			show();
		};
		// Click mode swallows presses so the Board underneath does nothing; a dimmed wedge is inert and keeps the menu open.
		const press = (e) => {
			e.stopPropagation();
			e.preventDefault();
			const result = gesture.click(state, local(e), { shift: e.shiftKey });
			if (result.outcome !== "close" && wedgeAt(result.path).dimmed) return;
			if (result.outcome === "open") {
				state = result.state;
				return show();
			}
			session.close();
			if (result.outcome === "run") run(result.path, result.shift);
		};
		// Esc closes in either mode and is kept from the Board's own Esc work.
		const escape = (e) => {
			if (e.key !== "Escape") return;
			e.stopPropagation();
			e.preventDefault();
			session.close();
		};
		addEventListener("keydown", escape, true);
		const session = {
			move(dx, dy) {
				if (closed || clicking) return;
				state = gesture.move(state, { x: dx, y: dy });
				show();
			},
			release({ shift = false } = {}) {
				if (closed || clicking) return;
				const result = gesture.release(state, { shift });
				if (result.outcome === "click-mode") {
					clicking = true;
					addEventListener("pointermove", hover);
					addEventListener("pointerdown", press, true);
					return;
				}
				session.close();
				if (result.outcome === "run" && !wedgeAt(result.path).dimmed) run(result.path, result.shift);
			},
			close() {
				if (closed) return;
				closed = true;
				removeEventListener("keydown", escape, true);
				removeEventListener("pointermove", hover);
				removeEventListener("pointerdown", press, true);
				if (radialClose === session.close) radialClose = null;
				setRadial(null);
				onClose?.();
			},
		};
		radialClose = session.close;
		show();
		return session;
	};
	const openRadialByDrag = (event) => {
		const origin = { x: event.clientX, y: event.clientY };
		const session = openRadial(origin);
		dragBoardPointer(event, {
			move: (dx, dy) => session.move(dx, dy),
			end(dx, dy, e) {
				session.move(dx, dy);
				session.release({ shift: e.shiftKey });
			},
			cancel: session.close,
		});
	};
	// Q held: the pointer's moves (no button down) drive the gesture, releasing Q resolves it. Never touches the selection.
	const openRadialByKey = () => {
		if (!lastPointer) return;
		const origin = lastPointer;
		const onMove = (e) => session.move(e.clientX - origin.x, e.clientY - origin.y);
		const onUp = (e) => {
			if (e.key.toLowerCase() !== "q") return;
			stop();
			session.release({ shift: e.shiftKey });
		};
		const stop = () => {
			removeEventListener("pointermove", onMove);
			removeEventListener("keyup", onUp);
			removeEventListener("blur", session.close);
		};
		const session = openRadial(origin, { onClose: stop });
		addEventListener("pointermove", onMove);
		addEventListener("keyup", onUp);
		addEventListener("blur", session.close);
	};
	// Right-click on a node or edge: one outside the selection is selected (just it) first, one inside keeps
	// the whole selection; then the menu opens. Controls inside a node keep their own right-click.
	const radialOn = (event, { nodes = [], edges = [] }) => {
		if (typing(event)) return;
		event.stopPropagation();
		const inside = nodes.some((id) => selectedNodes().includes(id)) || edges.some((id) => selectedEdges().includes(id));
		if (!inside) select(nodes, edges);
		openRadialByDrag(event);
	};
	const onBoardDown = (event) => {
		if (event.button === 2) return openRadialByDrag(event);
		onBackgroundDown(event);
	};
	// The browser's context menu is suppressed on the Board only, never in inputs or the panels.
	const onContextMenu = (event) => {
		if (!typing(event) && !event.target.closest(".inspector, .outline, .palette, .command-bar")) event.preventDefault();
	};

	// ---- nudging: arrows move the selected nodes with a movable Handle by 1 point (10 with ⇧) and
	// step selected sliders by one step (10 with ⇧). A run of presses accumulates one offset from
	// where it began, previews live, and commits as a single "nudge" Transaction once the keys go
	// quiet (or the selection or mode changes).
	// Selected nodes whose component steps on arrows (a slider) take part too, from their data as it is now.
	const steppers = (selection) =>
		selection.flatMap((id) => {
			const step = components[read.node(id)?.component]?.arrowStep;
			if (!step) return [];
			const origin = editor.data(id);
			const wired = results()[id]?.wired ?? [];
			return [{ node: id, step: (steps) => step(origin, steps, wired) }];
		});
	const nudging = nudgeController({ mode, selection: actionNodes, results, editMany: editor.editMany, steppers, playing: clock.playing });
	const nudge = (event) => !event.defaultPrevented && !event.target.closest?.(".node-content") && nudging.press(event.key, event.shiftKey);

	const onKeyDown = (event) => {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
			event.preventDefault();
			return commandBarOpen() ? closeCommandBar(false) : openCommandBar();
		}
		const command = event.metaKey || event.ctrlKey;
		if (command && (event.key === "=" || event.key === "+" || event.key === "-")) {
			event.preventDefault();
			const rect = element.getBoundingClientRect();
			return zoomAt(centrePoint(rect).x, centrePoint(rect).y, keyZoom(zoom(), event.key));
		}
		if (typing(event)) return;
		if (!command && !event.altKey && nudge(event)) return event.preventDefault();
		if (event.key === "Backspace" || event.key === "Delete") deleteSelection();
		else if (!command && !event.altKey && !event.shiftKey && event.key === "Enter" && loneFrame()) openCommandBar(loneFrame());
		else if (!command && !event.altKey && event.key.toLowerCase() === "q") {
			if (!event.repeat) openRadialByKey();
		}
		else if (!command && !event.altKey && event.key === "i") toggleInspector();
		else if (command && !event.altKey && event.key.toLowerCase() === "i") swap();
		else if (command && !event.altKey && event.key.toLowerCase() === "m") merge();
		else if (!command && !event.altKey && event.shiftKey && event.code === "KeyC") openConnectBar();
		else if (!command && !event.altKey && event.shiftKey && event.code === "KeyF") spotlightSelection();
		else if (command && event.altKey && !event.shiftKey && event.code === "KeyC") (event.preventDefault(), connectMatchingPorts());
		else if (!command && !event.altKey && event.key === "s") setMode("normal");
		else if (!command && !event.altKey && event.key === "v") setMode("view");
		else if (!command && !event.altKey && event.key === "t") setMode("tune");
		else if (command && event.altKey && event.shiftKey && event.key === "Enter") changeView(focusView, NO_FOCUS);
		else if (mode() !== "normal" && event.key === "Escape") setMode("normal");
		else if (mode() === "view" && !command && (event.key === "ArrowLeft" || event.key === "ArrowRight"))
			changeView(levelView, stepLevel(level(), event.key, FULL));
		else if (mode() === "view" && !command && (event.key === "ArrowUp" || event.key === "ArrowDown"))
			changeView(focusView, stepFocus(focus(), event.key, FOCUS.length));
		else if (event.key === "Escape" && followed()) stopFollowing();
		// Esc steps out of an entered group (ADR 0027), and clears the selection at the top.
		else if (event.key === "Escape") setView(panelsView(selectView(current(), { nodes: parentSelection(results(), selectedNodes()) }), { palette: false }));
		else if (command && event.key === "a") select(read.nodeIds().filter(shown));
		else if (command && event.shiftKey && event.key.toLowerCase() === "g" && actionNodes().length > 0) ungroup(actionNodes());
		else if (command && event.key === "g" && actionNodes().length > 0) group(actionNodes());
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
		return screenToBoard(relativePoint(centrePoint(rect), rect), geometry());
	};
	let lastPaste = { key: null, count: 0 };
	const onCopy = (event) => {
		const ids = actionNodes();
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
		const placement = pastePlacement(lastPaste, text, copiedView, viewMiddle());
		lastPaste = placement.state;
		const { transaction, ids } = pasteNodes(document(), clipboard, { ...placement.offset, newId });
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
	// One edge, drawn in the layer under the Container boxes or the one over them.
	const edgeView = (id) =>
		EdgeView({
			id,
			edge: () => read.edge(id),
			route: () => routeOf(id),
			selected: () => selectedEdges().includes(id),
			others: () => heldBy("edges", id),
			hidden: () => folded(id) || !shown(read.edge(id)?.from.node) || !shown(read.edge(id)?.to.node),
			stub: () => stubSet().has(id),
			related: () => [read.edge(id)?.from.node, read.edge(id)?.to.node].some((node) => selectedNodes().includes(node)),
			onPointerDown: (event) => onEdgeDown(event, id),
			onPointerMove: (event) => {
				const rect = element.getBoundingClientRect();
				setUntieHint(event.altKey && tieOnEdge(id, toBoard(event.clientX, event.clientY)) ? relativePoint({ x: event.clientX, y: event.clientY }, rect) : null);
			},
			onPointerLeave: () => setUntieHint(null),
			onMute: () => run(muteEdges(document(), [id])),
			marks: () => marksEdge(read.edge(id)),
			valueHandle: () => {
				const from = read.edge(id)?.from;
				return from?.output !== undefined && !!results()[from.node]?.ownHandle?.editOutput;
			},
			onMuteHandles: () => run(muteHandles(document(), [id], marksEdge)),
		});

	const nodeView = (id) => {
		const result = createMemo(() => results()[id]);
		const ports = createMemo(() => {
			const node = read.node(id);
			// Only function calls look up another node's declaration. Ordinary ports need no
			// dependency on the entire Document (including every other node's position).
			const nodes = components[node?.component]?.relation === "function-call" ? read.nodes() : { [id]: node };
			return portsOf({ nodes }, components, id, result());
		}, undefined, { equals: (a, b) => !!a && sameList(a.inputs, b.inputs) && sameList(a.outputs, b.outputs) });
		return NodeView({
			id,
			node: () => read.node(id),
			boxed: () => boxIds().includes(id),
			collapsedAway: () => collapsedOwner(id) !== null,
			folded: () => isFolded(id),
			onFold: () => toggleCollapsed(id),
			position: () => (isPinned(id) ? pinned()[id] : position(id)),
			pinned: () => isPinned(id),
			onPin: () => togglePin(id),
			onRename: (name) => rename(id, name),
			layer: () => zOrder().node[id] ?? 0,
			onRaise: () => raise(id),
			selected: () => selectedNodes().includes(id),
			others: () => heldBy("nodes", id),
			hidden: () => !shown(id),
			spotlit: () => tune() && spotlight() === id,
			onTuneDown: () => onTuneDown(id),
			onTuneClick: (event) => onTuneClick(event, id),
			components,
			connected: (input) => !!indexedEdges().feeding(id, input).honoured,
			// The References into an input, each with why it isn't live, if it isn't.
			references: (input) =>
				indexedEdges().input(id, input)
					.filter(([, edge]) => edge.reference && !edge.muted)
					.map(([edgeId, edge]) => ({ source: sourceLabel(edge.from), node: sourceNode(edge.from), variable: edge.from.variable, reason: reasonOf(id, edgeId) })),
			// A Variable is selected through its writer.
			onReference: (source, variable) => {
				if (variable === undefined) return source in read.nodes() && select([source]);
				const writers = Object.entries(read.nodes()).filter(([, node]) => components[node.component]?.relation === "variable-writer" && node.data?.name === variable);
				if (writers.length) select([writers.at(-1)[0]]);
			},
			result,
			ports,
			transact,
			preview,
			gestures,
			observer,
			view: () => nodeViews()?.[id] ?? {},
			setView: (state) => changeView(setNodeView, id, state),
			outgoing: () => indexedEdges().outgoing(id),
			onTitleDown: (event) => onTitleDown(event, id),
			onRadial: (event) => radialOn(event, { nodes: [id] }),
			onResizeDown: (event, direction) => onResizeDown(event, id, direction),
			editor,
			onOutputDown: (event, output) => onOutputDown(event, { node: id, ...(output !== undefined && { output }) }),
		});
	};

	const nodeIds = read.nodeIds;
	const edgeIds = createMemo(() => read.edgeIds().filter((id) => drawn(read.edge(id))), [], { equals: sameList });
	const tieIds = routes.tieIds;
	const boxIds = createMemo(() => {
		const { index, list } = containment();
		const inCollapsed = (id) => index.containerOf(id) !== null && collapsedOwner(index.containerOf(id)) !== null;
		return list.filter((one) => (one.members.length > 0 || one.id === dropTarget()) && !inCollapsed(one.id)).map((one) => one.id);
	}, [], { equals: sameList });
	// Stacking (z-index), from the bottom: edges between loose nodes, then each top-level unit in raise
	// order. A unit is a loose node, or a Container with its box: the box, then its own edge layer, then
	// its card and its members (each member a unit of its own, so nested boxes stack inside their outer one).
	const zOrder = createMemo(() => {
		const { index } = containment();
		const boxes = new Set(boxIds());
		const ranks = stack();
		const byRank = (a, b) => (ranks[a] ?? 0) - (ranks[b] ?? 0);
		const z = { node: {}, box: {}, edges: {} };
		let n = 0;
		const emit = (id) => {
			if (!boxes.has(id)) return void (z.node[id] = ++n);
			z.box[id] = ++n;
			z.edges[id] = ++n;
			z.node[id] = ++n;
			index.membersOf(id).sort(byRank).forEach(emit);
		};
		read.nodeIds().filter((id) => index.containerOf(id) === null).sort(byRank).forEach(emit);
		return z;
	});
	// The innermost box an edge end sits in (a boxed Container counts as in its own box), or null.
	const boxOf = (node) => {
		const boxes = boxIds();
		const { index } = containment();
		for (let up = node; up !== null && up !== undefined; up = index.containerOf(up)) if (boxes.includes(up)) return up;
		return null;
	};
	// An edge is drawn in the edge layer of the box of whichever end stacks higher, so it shows over that
	// box and under that box's nodes; an edge with neither end in a box goes in the bottom layer.
	const edgeBoxes = createMemo(() => {
		const { box } = zOrder();
		const into = new Map();
		for (const id of edgeIds()) {
			const edge = read.edge(id);
			const ends = [boxOf(edge?.from.node), boxOf(edge?.to.node)].filter((one) => one !== null);
			const top = ends.sort((a, b) => (box[b] ?? 0) - (box[a] ?? 0))[0] ?? null;
			into.set(top, [...(into.get(top) ?? []), id]);
		}
		return into;
	});
	const edgesUnder = createMemo(() => edgeBoxes().get(null) ?? [], [], { equals: sameList });
	const edgesIn = (box) => edgeBoxes().get(box) ?? [];
	// Both ends hidden in the same collapsed box: nothing to draw.
	const folded = (id) => {
		const edge = read.edge(id);
		const owner = edge && collapsedOwner(edge.from.node);
		return owner !== null && owner !== undefined && owner === collapsedOwner(edge.to.node);
	};

	element = h(
		"div.board",
		{
			onPointerDown: onBoardDown,
			onContextMenu,
			onPointerMove: (event) => {
				lastPointer = { x: event.clientX, y: event.clientY };
				cursor(toBoard(event.clientX, event.clientY));
			},
			onPointerLeave: () => {
				lastPointer = null;
				cursor(null);
			},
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
				component: () => findComponent(components, "frame"),
				data: () => withDefaults(findComponent(components, "frame")?.schema ?? {}, read.node(id)?.data),
				result: () => results()[id],
				editor: { ...editor, zoom: () => 1 },
				windowSize,
				locked: spotlightLocked,
			})
		),
		h(
			"div.board-content",
			{ style: () => ({ transform: `translate(${pan().x}px, ${pan().y}px) scale(${zoom()})`, "--cursor-interval": `${CURSOR_INTERVAL}ms` }) },
			// Other people's pointers: placed at Board coordinates, counter-scaled to a constant screen size.
			h(For, { each: pointerIds }, (id) => CursorView({ pointer: () => pointers().find((one) => one.viewer === id) ?? { name: "", at: { x: 0, y: 0 } }, zoom })),
			h(
				"svg.edges",
				EdgeMarkers(),
				h(For, { each: edgesUnder }, edgeView),
				h(For, { each: expressionLinks }, (link) =>
					h(
						"g.edge.reference.expression-link",
						{ classList: () => ({ related: [link.from, link.to.node].some((node) => selectedNodes().includes(node)), "focus-hidden": !shown(link.from) || !shown(link.to.node) }) },
						h("path.edge-line", { d: () => routePath([port(link.from, "output"), port(link.to.node, "input", link.to.input)], edgeShape()), "marker-end": "url(#edge-arrow)" })
					)
				),
				h(For, { each: tieIds }, (id) =>
					TieView({
						tie: () => routes.tie(id),
						hidden: () => !tieShown(id),
						selected: () => selectedTies().includes(id),
						others: () => heldBy("ties", id),
						onPointerDown: (event) => onTieDown(event, id),
						padding: tokens().padding,
					})
				),
				h(Show, { when: tieLine }, () => h("path.drawing", { d: () => `M ${tieLine().from.x} ${tieLine().from.y} L ${tieLine().to.x} ${tieLine().to.y}` })),
				h(Show, { when: drawing }, () => {
					const start = () => port(drawing().from.node, "output", drawing().from.output);
					const end = () => (drawing().target ? port(drawing().target.node, "input", drawing().target.input) : drawing());
					return h("path.drawing", { classList: () => ({ aimed: !!drawing().target }), d: () => routePath([start(), end()], edgeShape()) });
				})
			),
			h(For, { each: boxIds }, (id) =>
				ContainerBox({
					id,
					rect: () => boxRect(id),
					z: () => zOrder().box[id] ?? 0,
					collapsed: () => isCollapsed(id),
					onToggle: () => toggleCollapsed(id),
					dropping: () => dropTarget() === id,
					component: () => components[read.node(id)?.component],
					selected: () => selectedNodes().includes(id),
					onHeaderDown: (event) => (raise(id), onTitleDown(event, id)),
				})
			),
			h(For, { each: boxIds }, (id) => {
				const each = createMemo(() => edgesIn(id), [], { equals: sameList });
				return h("svg.edges.edges-over", { style: () => ({ "z-index": zOrder().edges[id] ?? 0 }) }, h(For, { each }, edgeView))();
			}),
			h(For, { each: () => nodeIds().filter((id) => !isPinned(id)) }, (id) => nodeView(id)),
			h(Show, { when: band }, () =>
				h("div.band", {
					style: () => Object.fromEntries(Object.entries(regionBounds(band())).map(([key, value]) => [key, `${value}px`])),
				})
			)
		),
		h(Show, { when: () => tieLine()?.hint }, () => h("div.tie-hint", { style: () => ({ left: `${shiftedPoint(tieLine().screen, 14, 14).x}px`, top: `${shiftedPoint(tieLine().screen, 14, 14).y}px` }) }, () => tieLine().hint)),
		h(Show, { when: untieHint }, () => h("div.tie-hint", { style: () => ({ left: `${shiftedPoint(untieHint(), 14, 14).x}px`, top: `${shiftedPoint(untieHint(), 14, 14).y}px` }) }, "untie")),
		h("div.pinned-layer", h(For, { each: pinnedIds }, (id) => nodeView(id))),
		RadialMenu({ menu: radial }),
		CommandBar({
			open: commandBarOpen,
			setOpen: closeCommandBar,
			commands,
			placeholder: () => (commandIds() ? "More…" : commandFrame() ? `Add into ${commandFrame()}: a component with marks…` : "Add a component or run an action…"),
		}),
		ConnectBar({ nodes: connectBarNodes, close: () => setConnecting(null), connect: connectPorts }),
		// The Outline takes the Palette's corner in tune mode.
		h(Show, {
			when: tune,
			fallback: () =>
				Palette({
					openCommandBar: () => openCommandBar(),
					allowEdit,
					spotlight,
					spotlightLocked,
					setSpotlightLocked: (spotlightLocked) => changeView(lockSpotlightView, spotlightLocked),
				}),
		}, () =>
			Outline({
				document,
				components,
				frame: spotlight,
				settings: () => outlineSettings(),
				setSettings: (outline) => changeView(outlineView, outline),
				selection: selectedNodes,
				select: (nodes, options) => pick({ nodes }, options),
				display: outlineDisplay,
			})
		),
		ModeSwitch({ mode, setMode }),
		ViewLevel({ level, setLevel: (next) => changeView(levelView, next), focus, setFocus: (next) => changeView(focusView, next), mode }),
		Inspector({
			open: () => Boolean(panels().inspector),
			setOpen: (inspector) => changeView(panelsView, { inspector }),
			width: () => panels().inspectorWidth ?? null,
			setWidth: (inspectorWidth) => changeView(panelsView, { inspectorWidth }),
			document,
			readers: read,
			edges: indexedEdges,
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
	const at = (grid, event) => {
		const rect = grid.getBoundingClientRect();
		return viewGridPoint({ x: event.clientX - rect.left, y: event.clientY - rect.top }, FULL, rows, CELL);
	};
	const settle = (point) => {
		const next = viewGridSelection(point, FULL, CELL);
		setLevel(next.level);
		setFocus(next.focus);
	};
	const onGridDown = (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const grid = event.currentTarget;
		settle(at(grid, event));
		dragBoardPointer(event, { move: (dx, dy, e) => settle(at(grid, e)) });
	};
	const cursor = () => gridCursor(level(), focus(), FULL, CELL);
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
function PreviewButton(allowEdit) {
	const [state, setState] = createSignal("idle"); // idle | saving | saved | failed
	const name = decodeURIComponent(location.pathname.split("/")[2] ?? "");
	const save = async () => {
		if (!allowEdit()) return;
		setState("saving");
		globalThis.document.body.classList.add("capturing");
		try {
			const { data } = await screenshotView();
			if (!allowEdit()) return;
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
	const labels = { idle: "Use as preview image", saving: "Saving the preview image…", saved: "Preview image saved", failed: "Couldn't save the preview image" };
	return h(
		"button.icon-button.preview-button",
		{ onClick: save, disabled: () => state() === "saving", title: () => labels[state()], "aria-label": () => labels[state()], "data-state": state },
		CAMERA()
	);
}

// The top-left corner: back to the Documents page, + for the command bar (where nodes are added),
// the preview image, and the Spotlight's lock.
function Palette({ openCommandBar, allowEdit, spotlight = () => null, spotlightLocked = () => true, setSpotlightLocked = () => {} }) {
	return h(
		"div.palette",
		{ onPointerDown: (event) => event.stopPropagation() },
		h("div.palette-buttons",
			h("a.icon-button.back-button", { href: "/", title: "Back to Documents", "aria-label": "Back to Documents" }, BACK()),
			h("button.icon-button", { onClick: openCommandBar, title: "Add a node or run a command (⌘K)", "aria-label": "Open the command bar" }, PLUS()),
			PreviewButton(allowEdit),
			// The Spotlight's lock, shown while a Frame is spotlit.
			h(Show, { when: spotlight }, () =>
				h(
					"button.icon-button.spotlight-lock",
					{
						classList: () => ({ active: !spotlightLocked() }),
						"aria-label": () => (spotlightLocked() ? "Spotlight locked" : "Spotlight unlocked"),
						title: () => (spotlightLocked() ? "The Spotlight is locked: clicks pass through it to the Board. Click to unlock and edit in it." : "The Spotlight is unlocked: its Handles can be used. Click to lock."),
						onClick: () => setSpotlightLocked(!spotlightLocked()),
					},
					() => (spotlightLocked() ? LOCKED() : UNLOCKED())
				)
			)
		)
	);
}

// The box behind a Container and everything in it: its own card plus every descendant, with padding.
// Recomputed from live positions, so it grows as members move. `dropping`: a release would add to it.
// Its header names the Container (icon, id, component) so which node holds the box reads at a
// glance; pressing the header acts like pressing the Container's title (select, drag), and clicking
// its icon collapses the box to the header alone (or opens it again).
function ContainerBox({ id, rect, z, collapsed, onToggle, dropping, component, selected, onHeaderDown }) {
	return h(
		"div.container-box",
		{
			// Tinted like its Container's card (the category background), not a colour of its own.
			classList: () => ({ "drop-target": dropping(), selected: selected(), collapsed: collapsed(), [`category-${category(component())}`]: true }),
			style: () => ({ left: `${rect().x}px`, top: `${rect().y}px`, width: `${rect().width}px`, height: `${rect().height}px`, "z-index": z() }),
		},
		h(
			"div.container-header",
			{ onPointerDown: onHeaderDown },
			h(
				"button.container-toggle",
				{ title: () => (collapsed() ? "Open this Container" : "Collapse this Container"), onPointerDown: (event) => event.stopPropagation(), onClick: onToggle },
				() => Icon(component(), 24)
			),
			h("span.container-name", h("span.node-id", id), h("span.node-component", () => component()?.id ?? ""))
		)
	)(); // built here so its effects belong to this For item, not to the insert effect that re-runs on every edit
}

// The smallest box around the cards of `ids`, plus padding.
function containerBox(ids, position, size) {
	return boxAround(ids.map((node) => ({ ...position(node), ...size(node) })));
}

// The box around `boxes` (each { x, y, width, height }): padding on every side, and room for the header on top.
function boxAround(boxes) {
	const left = Math.min(...boxes.map((b) => b.x)) - CONTAINER_PADDING;
	const top = Math.min(...boxes.map((b) => b.y)) - CONTAINER_PADDING - CONTAINER_HEADER;
	const right = Math.max(...boxes.map((b) => b.x + b.width)) + CONTAINER_PADDING;
	const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + CONTAINER_PADDING;
	return { x: left, y: top, width: right - left, height: bottom - top };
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
const MUTE_HANDLES_AT = 0.77;
const SQUARE = 8;

function EdgeView({ id, edge, route, stub = () => false, selected, others = () => [], hidden = () => false, related, onPointerDown, onPointerMove, onPointerLeave, onMute, marks, valueHandle, onMuteHandles }) {
	const locked = () => handlesMuted(edge(), marks());
	const d = () => (stub() ? `M ${cap0().x} ${cap0().y} L ${cap().x} ${cap().y}` : routePath(route(), edgeShape(), id));
	const cap0 = () => routeAt(route(), 0, edgeShape(), id);
	const dot = () => routeAt(route(), MUTE_AT, edgeShape(), id);
	const cap = () => routeAt(route(), 1, edgeShape(), id);
	const square = () => routeAt(route(), MUTE_HANDLES_AT, edgeShape(), id);
	return h(
		"g.edge",
		{ classList: () => ({ stub: stub(), selected: selected(), related: related(), muted: !!edge()?.muted, "handles-muted": locked(), reference: !!edge()?.reference, "focus-hidden": hidden() }), onPointerDown, onPointerMove, onPointerLeave },
		h("path.edge-hit", { d }),
		h("path.edge-line", { d, style: () => (others().length && !selected() ? { stroke: others()[0] } : {}), "marker-start": "url(#edge-x)", "marker-end": () => (stub() ? null : "url(#edge-arrow)") }),
		() => stub() && h("circle.stub-cap", { cx: () => cap().x, cy: () => cap().y, r: 3 })(),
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
		),
		() =>
			(marks() || valueHandle()) &&
			h(
				"rect.edge-mute-handles",
				{
					x: () => square().x - SQUARE / 2,
					y: () => square().y - SQUARE / 2,
					width: SQUARE,
					height: SQUARE,
					onPointerDown: (event) => event.stopPropagation(),
					onClick: (event) => (event.stopPropagation(), onMuteHandles()),
				},
				h("title", () => locked() ? "unmute Handles: allow edits through this connection" : "mute Handles: keep the connection, but block edits through it")
			)()
	)(); // see ContainerBox
}

// A tie: a bar across the bundle of edges passing through it (the ends of the bar come from tieLayout).
function TieView({ tie, hidden = () => false, selected = () => false, others = () => [], onPointerDown, padding }) {
	const end = (sign) => paddedBar(tie(), padding)[sign < 0 ? 0 : 1];
	return h(
		"g.tie",
		{ classList: () => ({ "focus-hidden": hidden(), selected: selected() }), onPointerDown },
		h("line.tie-hit", { x1: () => end(-1).x, y1: () => end(-1).y, x2: () => end(1).x, y2: () => end(1).y }),
		h("line.tie-bar", { style: () => (others().length && !selected() ? { stroke: others()[0] } : {}), x1: () => end(-1).x, y1: () => end(-1).y, x2: () => end(1).x, y2: () => end(1).y })
	)();
}

// The old connector arrow (old/public/svg.js svgArrow, pointing east): a shaft and an open head.
const Arrow = () => h("svg.arrow", { viewBox: "0 0 12 12" }, h("path", { d: "M 1 6 L 11 6 M 6 1 L 11 6 L 6 11" }));

function nodeMinHeight({ inputs, outputs }, component) {
	return titleHeight(component) + Math.max(inputs.length, outputs.length) * ROW + 4 + 40; // + the .ports 2px padding above and below
}

// The spotlit Frame, drawn by the Frame's own Display as a backdrop: SPOTLIGHT_MARGIN pixels in from
// the window's top left, at its size in points or, when that is larger than the window allows,
// scaled down to fit (never up). It neither pans nor zooms with the Board.
const SPOTLIGHT_MARGIN = 35;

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
// one field, `editFields` several in one gesture and one undo step. `extra` operations (a rename
// moving the edges that leave the renamed output) join the same transaction; `name` names it in
// the Log in place of the fields it sets. `edit.cancel()` ends a live `edit` with nothing committed.
function fieldEdits({ id, gestures }) {
	const one = gestures.node(id);
	const many = gestures.node(id);
	const edit = (field, value, live) => one.field(field, value, live);
	edit.cancel = one.cancel; // drop a live edit uncommitted (see core/edit-gesture.js)
	return { edit, editFields: many };
}

function NodeView({
	id,
	node,
	boxed = () => false,
	collapsedAway = () => false,
	folded = () => false,
	onFold = () => {},
	position,
	selected,
	others = () => [],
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
	onRadial = () => {},
	onResizeDown,
	onOutputDown,
	editor,
	gestures,
}) {
	const [renaming, setRenaming] = createSignal(false);
	const component = createMemo(() => components[node()?.component]);
	const rawData = createMemo(() => node()?.data);
	const data = createMemo(() => withDefaults(component()?.schema ?? {}, rawData()));

	const { edit, editFields } = fieldEdits({ id, gestures });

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
								// `@` for an output or Variable, `#` for a field, `=` for an Expression.
								reference.source[0]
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
			// Right-click anywhere on the node (its title handles its own) targets it for the Radial menu.
			onPointerDown: (event) => event.button === 2 && onRadial(event),
			classList: () => ({
				errored: Boolean(result()?.error),
				selected: selected(),
				"passing-through": Boolean(node()?.passThrough),
				"focus-hidden": hidden(),
				spotlit: spotlit(),
				"has-display": Boolean(component()?.display),
				"is-frame": isCore(node()?.component, "frame"),
				// A Container drawn with its box: the box's header stands for its title bar, so the card shows only its fields.
				"container-card": boxed(),
				// Inside a collapsed Container: hidden (kept laid out, so its size stays measured).
				"collapsed-away": collapsedAway(),
				// Folded: only the title bar shows (click the icon to fold or unfold).
				folded: folded(),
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
				height: folded() || node()?.height == null ? undefined : `${Math.max(nodeMinHeight(nodePorts(), node()?.component), node().height)}px`,
				"min-height": folded() ? undefined : `${nodeMinHeight(nodePorts(), node()?.component)}px`,
				// Others' selections: a ring of each person's colour (mine, when selected, is the red outline).
				...(others().length ? { outline: selected() ? undefined : `2px solid ${others()[0]}`, "box-shadow": others().map((colour, i) => `0 0 0 ${2 + 3 * i + (selected() ? 3 : 0)}px ${colour}`).join(", ") } : {}),
			}),
		},
		h(
			"div.node-title",
			{ onPointerDown: onTitleDown },
			h(
				"button.node-fold",
				{ title: () => (folded() ? "Unfold" : "Fold to the title bar"), onPointerDown: (event) => event.stopPropagation(), onClick: onFold },
				() => Icon(component(), 32)
			),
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
			h("button.icon-button.node-pin", { title: () => (pinned() ? "Unpin from the screen" : "Pin to the screen"), "aria-label": () => (pinned() ? "Unpin from the screen" : "Pin to the screen"), onPointerDown: (event) => event.stopPropagation(), onClick: onPin }, () => (pinned() ? PINNED() : PIN()))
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

// One other person's pointer: an arrow and their name in their presence colour, at its Board position.
// The outer layer moves (and eases over one cursor interval); the inner one undoes the Board's zoom.
function CursorView({ pointer, zoom }) {
	const colour = () => presenceColour(pointer().name);
	return h(
		"div.live-cursor",
		{ style: () => ({ transform: `translate(${pointer().at.x}px, ${pointer().at.y}px)`, "--cursor-colour": colour() }) },
		h(
			"div.live-cursor-body",
			{ style: () => ({ transform: `scale(${1 / zoom()})` }) },
			h("svg.live-cursor-arrow", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true" }, h("path", { d: "M1 1 L1 13 L4.5 9.8 L7.2 15 L9.4 14 L6.8 8.9 L11.5 8.9 Z" })),
			h("span.live-cursor-name", () => pointer().name),
		),
	);
}

// Follows one pointer from pointerdown to pointerup, reporting movement in screen pixels.
function dragBoardPointer(event, { move, end, cancel }) {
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
