// The editor around the Board: the toolbar (mode, filters, Spotlight), the Outline and Inspector in <ui-resizable> panels,
// the <ui-command> bar and the static Radial Menu (both from one Command list, app/commands.js), shortcuts and what each
// Command does. Used by app/main.js for an open Document.
import h from "solid-js/h";
import { el } from "./ui/el.js";
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { addNodeOnEdges, collapseView, connectMatching, lockSpotlightView, mergeInto, passThroughNodes, replaceNodes, swapNodes, applyOperations, copyNodes, duplicateNodes, filterView, groupNodes, idAllocator, insert, modeView, panelsView, pasteNodes, pullOutOfContainer, resetView, selectView, spotlightView, toggleFilter, toggleSpotlightView, zoomView, FOCUS_FILTERS, WIRE_FILTERS } from "../engine/index.js";
import { toast } from "@ui-sdk/web/toast.js";
import { Board, deleteSelection } from "./board.js";
import { Inspector } from "./inspector.js";
import { Outline } from "./outline.js";
import { commandFor, commandList, DEFAULT_ARRANGEMENT, rankCommands, resolveCommand, ringAt } from "./commands.js";
import * as radialGesture from "./radial-geometry.js";
import { RadialMenu } from "./radial-menu.js";
import { ConnectBar } from "./connect-bar.js";
import { Presence } from "./presence.js";
import { ComponentIcon } from "./component-icon.js";
import { moduleUrl } from "./components.js";
import { Icon } from "./icons.js";
import { addIntoFrameTransaction, connectTransaction, frameSourcePlacement, toBoard } from "./board/gestures.js";
import { boardLayout, FRAME, portsOf } from "./board/layout.js";
import { ThemeSwitch } from "./theme.js";
import { frameKeys } from "./frame-keys.js";
import { ClockBar } from "./clock-bar.js";
import { HistoryPanel } from "./history-panel.js";
import { UpdateOffers } from "./update-offers.js";
import { EdgeShapeSwitch } from "./edge-shape.js";

const cycle = (list, current) => list[(list.indexOf(current) + 1) % list.length];
const typing = (target) => target?.closest?.("input, textarea, select, [contenteditable]");

// core: what the server offers ({ "core/x": { version } }), so a Document can add a component it does not hold yet.
export function Editor({ id, store, evaluation, components, failures, core, chrome, account }) {
	const [radial, setRadial] = createSignal(null);
	const [bar, setBar] = createSignal(false);
	const [frameBar, setFrameBar] = createSignal(false); // the bar opened by ⏎ on a lone Frame: only what can go into it
	const [barFilter, setBarFilter] = createSignal(null); // optional Set/Array of command ids from radial "More…"
	const [connectOpen, setConnectOpen] = createSignal(false);
	const [following, setFollowing] = createSignal(null);
	const keys = frameKeys(store, evaluation);
	onCleanup(keys.dispose);
	createEffect(() => store.follow?.(following()));
	createEffect(() => {
		const cam = store.camera?.();
		const target = following();
		if (!target || !cam || cam.account !== target) return;
		store.updateView((v) => (v.pan.x === cam.pan.x && v.pan.y === cam.pan.y && v.zoom === cam.zoom ? v : { ...v, pan: cam.pan, zoom: cam.zoom }));
	});
	const view = store.view;
	const offered = createMemo(() => ({ ...Object.fromEntries(Object.keys(core).map((name) => [name, true])), ...Object.fromEntries(Object.keys(store.document()?.components ?? {}).map((name) => [name, true])) }));
	const selected = () => view().selection.nodes.filter((id) => store.document()?.nodes[id]);
	const commands = createMemo(() => commandList(offered(), { nodes: selected(), edges: view().selection.edges, spotlight: view().spotlight }));
	const commandIcon = (id, size) => {
		if (!id.startsWith("add:")) return Icon(id, size);
		const name = id.slice(4);
		return ComponentIcon({ name: () => name, component: () => components()[name], version: () => store.document()?.components?.[name], size });
	};
	const wedgeIcon = (wedge) => {
		if (wedge.kind === "ring") return Icon(wedge.label, 28);
		if (wedge.kind === "selection") return Icon("Selection", 28);
		if (wedge.kind === "more") return Icon("More", 28);
		return commandIcon(wedge.id, 28);
	};
	// ⏎ on a lone Frame lists only the components that can go into it; radial "More…" lists its overflow ids.
	const barCommands = () => {
		if (frameBar()) return commands().filter((c) => c.id.startsWith("add:") && marksOut(c.id.slice(4)));
		if (barFilter()) return commands().filter((c) => barFilter().includes(c.id));
		return commands();
	};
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

	function addNode(name, { shift = false, at: boardAt } = {}) {
		const document = store.document();
		const short = name.split("/")[1];
		let n = 1;
		while (document.nodes[`${short}${n}`]) n++;
		const id = `${short}${n}`;
		const edges = view().selection.edges;
		const missing = document.components?.[name] === undefined && core[name] ? [insert(["components", name], core[name].version)] : [];
		// With wires selected, the new node goes in the middle of them (⇧ makes one per wire).
		if (edges.length) {
			const numbered = idAllocator(document.nodes).numbered;
			const spliced = addNodeOnEdges(document, specs(), edges, { component: name, name: () => numbered(short), each: shift });
			if (spliced) {
				store.transact(spliced.transaction.name, [...missing, ...spliced.transaction.operations]);
				return change((v) => selectView(v, { nodes: spliced.ids, edges: [] }));
			}
		}
		// With ⇧ held and nodes selected, replace them while keeping compatible data & wires.
		if (shift && selected().length) {
			const replaced = replaceNodes(document, specs(), selected(), { component: name });
			if (replaced) {
				store.transact(replaced.transaction.name, [...missing, ...replaced.transaction.operations]);
				return change((v) => selectView(v, { nodes: replaced.ids, edges: [] }));
			}
		}
		const frame = marksOut(name) ? loneFrame() : null;
		const centre = boardAt ?? boardCentre({ x: -80, y: -40 });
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
		connect: () => {
			if (selected().length !== 2) throw new Error("select two nodes");
			setConnectOpen(true);
		},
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
		spotlight: () => change((v) => {
			const frame = selected().find((id) => store.document()?.nodes[id]?.component === FRAME);
			if (frame) return toggleSpotlightView(v, frame);
			if (selected().length) return toggleSpotlightView(v, selected()[0]);
			return spotlightView(v, null);
		}),
		"spotlight-lock": () => change((v) => lockSpotlightView(v, !v.spotlightLocked)),
		wires: () => change((v) => filterView(v, { wires: cycle(WIRE_FILTERS, v.filters.wires) })),
		ports: () => change((v) => toggleFilter(v, "ports")),
		"frames-only": () => change((v) => toggleFilter(v, "framesOnly")),
		"bare-frames": () => change((v) => toggleFilter(v, "bareFrames")),
		focus: () => change((v) => filterView(v, { focus: cycle(FOCUS_FILTERS, v.filters.focus) })),
		"toggle-inspector": () => change((v) => panelsView(v, { inspector: !v.panels.inspector })),
		"toggle-outline": () => change((v) => panelsView(v, { outline: !v.panels.outline })),
		"reset-view": () => change(resetView),
	};
	const perform = (id, options = {}) => {
		radialClose?.();
		setBar(false);
		setBarFilter(null);
		const failed = (error) => toast({ title: error.message, type: "error" });
		try {
			if (id.startsWith("add:")) addNode(id.slice(4), options);
			else Promise.resolve(actions[id]?.(options)).catch(failed); // copy, paste and group may wait on the clipboard or a module
		} catch (error) {
			failed(error);
		}
	};

	// Radial Menu marking-menu session (v1 app/board.js): drag across RING_RADIUS to open nested Rings, release to run
	// or enter click-mode if released inside the dead zone. Supports right-click hold, Q hold, and R click-mode.
	let radialClose = null;
	onCleanup(() => radialClose?.());
	function openRadial(origin, { clickMode = false, onClose } = {}) {
		radialClose?.();
		const rect = board.getBoundingClientRect();
		const boardAt = toBoard(view(), { x: rect.left, y: rect.top }, origin);
		const ringOf = (path) => ringAt(DEFAULT_ARRANGEMENT, path, commands());
		let state = radialGesture.start({ count: ringOf([]).wedges.length, childCount: (path) => ringOf(path)?.wedges.length ?? null });
		let clicking = false;
		let closed = false;
		const local = (e) => ({ x: e.clientX - origin.x, y: e.clientY - origin.y });
		const show = () => {
			const open = state.rings.map((ring) => ring.wedge);
			const levels = state.rings.map((ring, depth) => ({ centre: ring.centre, ring: ringOf(open.slice(0, depth)), wedge: ring.wedge }));
			setRadial({ at: origin, levels });
		};
		const wedgeAt = (path) => ringOf(path.slice(0, -1))?.wedges[path.at(-1)];
		const run = (path, shift) => {
			const wedge = wedgeAt(path);
			if (!wedge || wedge.dimmed) return;
			if (wedge.kind === "more") {
				setBarFilter(wedge.rest ?? null);
				setBar(true);
				return;
			}
			if (wedge.kind !== "command") return;
			const command = resolveCommand(commands(), wedge.id);
			if (command) perform(command.id, { shift, at: boardAt });
		};
		const hover = (e) => {
			state = radialGesture.hover(state, local(e));
			show();
		};
		const press = (e) => {
			e.stopPropagation();
			e.preventDefault();
			const result = radialGesture.click(state, local(e), { shift: e.shiftKey });
			if (result.outcome !== "close" && wedgeAt(result.path)?.dimmed) return;
			if (result.outcome === "open") {
				state = result.state;
				return show();
			}
			session.close();
			if (result.outcome === "run") run(result.path, result.shift);
		};
		const escape = (e) => {
			if (e.key !== "Escape") return;
			e.stopPropagation();
			e.preventDefault();
			session.close();
		};
		globalThis.addEventListener("keydown", escape, true);
		const enterClickMode = () => {
			clicking = true;
			globalThis.addEventListener("pointermove", hover);
			globalThis.addEventListener("pointerdown", press, true);
		};
		const session = {
			move(dx, dy) {
				if (closed || clicking) return;
				state = radialGesture.move(state, { x: dx, y: dy });
				show();
			},
			release({ shift = false } = {}) {
				if (closed || clicking) return;
				const result = radialGesture.release(state, { shift });
				if (result.outcome === "click-mode") return enterClickMode();
				session.close();
				if (result.outcome === "run") run(result.path, result.shift);
			},
			close() {
				if (closed) return;
				closed = true;
				globalThis.removeEventListener("keydown", escape, true);
				globalThis.removeEventListener("pointermove", hover);
				globalThis.removeEventListener("pointerdown", press, true);
				if (radialClose === session.close) radialClose = null;
				setRadial(null);
				onClose?.();
			},
		};
		radialClose = session.close;
		show();
		if (clickMode) enterClickMode();
		return session;
	}

	function openRadialByDrag(event, { nodes = [], edges = [] } = {}) {
		event.stopPropagation();
		const inside = nodes.some((id) => selected().includes(id)) || edges.some((id) => view().selection.edges.includes(id));
		if (!inside && (nodes.length || edges.length)) change((v) => selectView(v, { nodes, edges }));
		const origin = { x: event.clientX, y: event.clientY };
		const session = openRadial(origin);
		const onMove = (e) => session.move(e.clientX - origin.x, e.clientY - origin.y);
		const cleanup = () => {
			globalThis.removeEventListener("pointermove", onMove);
			globalThis.removeEventListener("pointerup", onUp);
			globalThis.removeEventListener("pointercancel", onCancel);
		};
		const onUp = (e) => {
			cleanup();
			session.move(e.clientX - origin.x, e.clientY - origin.y);
			session.release({ shift: e.shiftKey });
		};
		const onCancel = () => {
			cleanup();
			session.close();
		};
		globalThis.addEventListener("pointermove", onMove);
		globalThis.addEventListener("pointerup", onUp);
		globalThis.addEventListener("pointercancel", onCancel);
	}

	function openRadialByKey(origin) {
		const onMove = (e) => session.move(e.clientX - origin.x, e.clientY - origin.y);
		const onUp = (e) => {
			if (e.key.toLowerCase() !== "q") return;
			stop();
			session.release({ shift: e.shiftKey });
		};
		const stop = () => {
			globalThis.removeEventListener("pointermove", onMove);
			globalThis.removeEventListener("keyup", onUp);
			globalThis.removeEventListener("blur", session.close);
		};
		const session = openRadial(origin, { onClose: stop });
		globalThis.addEventListener("pointermove", onMove);
		globalThis.addEventListener("keyup", onUp);
		globalThis.addEventListener("blur", session.close);
	}

	onMount(() => {
		const keydown = (event) => {
			if (event.defaultPrevented || radial() || bar() || connectOpen() || typing(event.target) || event.target.closest?.("[role=dialog]")) return;
			if (event.key === "Escape" && following()) return event.preventDefault(), setFollowing(null);
			if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || event.key === "/") return event.preventDefault(), setBarFilter(null), setBar(true);
			if (event.key.toLowerCase() === "q" && !event.metaKey && !event.ctrlKey && !event.repeat) return event.preventDefault(), openRadialByKey(lastPointer);
			if (event.key === "r" && !event.metaKey && !event.ctrlKey) return event.preventDefault(), openRadial(lastPointer, { clickMode: true });
			if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && loneFrame() && store.canEdit()) return event.preventDefault(), setFrameBar(true), setBarFilter(null), setBar(true);
			if (keys.press(event)) return event.preventDefault();
			const command = commandFor(commands(), event);
			if (command) event.preventDefault(), perform(command.id);
		};
		globalThis.document.addEventListener("keydown", keydown);
		onCleanup(() => globalThis.document.removeEventListener("keydown", keydown));
	});

	let lastPointer = { x: globalThis.innerWidth / 2, y: globalThis.innerHeight / 2 };
	const board = Board({ store, evaluation, components, failures, onRadial: openRadialByDrag, account, onUserCamera: () => setFollowing(null) });
	board.addEventListener("pointermove", (event) => (lastPointer = { x: event.clientX, y: event.clientY }));
	const connectNodes = createMemo(() => {
		if (!connectOpen()) return null;
		const pairIds = selected();
		if (pairIds.length !== 2) return null;
		const doc = store.document();
		const [fromId, toId] = leftToRight(doc, pairIds);
		const connectedTo = new Set(Object.values(doc.edges ?? {}).filter((e) => e.to?.node === toId).map((e) => e.to.input));
		const fromPorts = portsOf(specs()[doc.nodes[fromId]?.component], evaluation()?.results[fromId], doc.nodes[fromId]?.data).outputs;
		const toPorts = portsOf(specs()[doc.nodes[toId]?.component], evaluation()?.results[toId], doc.nodes[toId]?.data).inputs.map((p) => ({ ...p, connected: connectedTo.has(p.name) }));
		return { fromId, toId, from: { label: fromId, outputs: fromPorts }, to: { label: toId, inputs: toPorts } };
	});
	const commitConnectPairs = (pairs) => {
		const target = connectNodes();
		if (!target) return;
		let doc = store.document();
		const alloc = idAllocator(doc.edges);
		const ops = [];
		for (const [outName, inName] of pairs) {
			const tx = connectTransaction(doc, specs(), { node: target.fromId, name: outName }, { node: target.toId, name: inName }, alloc);
			if (tx.operations.length) {
				ops.push(...tx.operations);
				doc = applyOperations(doc, tx.operations).document;
			}
		}
		if (ops.length) store.transact("connect", ops);
	};
	const outline = createMemo(() => view().panels.outline);
	const inspector = createMemo(() => view().panels.inspector);
	// The panels float over the full-width Board: <ui-resizable> lays the Outline, a clear middle and the Inspector out across it,
	// and only the cards (and the handles between) take the pointer.
	const panels = createMemo(() => {
		const sized = (size, ...children) => h("ui-resizable-panel", { "default-size": size, "min-size": "240px" }, ...children);
		return el(
			"ui-resizable.panels",
			...(outline() ? [sized("300px", Outline({ store, components, evaluation })), h("ui-resizable-handle", { "aria-label": "Resize Outline" })] : []),
			h("ui-resizable-panel.clear", { "min-size": 10 }),
			...(inspector() ? [h("ui-resizable-handle", { "aria-label": "Resize Inspector" }), sized("354px", Inspector({ store, components, evaluation, onReveal: (nodeId) => board.revealNode(nodeId) }))] : []),
		);
	});
	return el("div.editor", board, () => panels(), ...Chrome({ view, perform, canEdit: store.canEdit, canEditLive: store.canEditLive, account, chrome, openCommands: () => (setBarFilter(null), setBar(true)), toggleHistory: () => change((v) => panelsView(v, { history: !v.panels.history })) }),
		Presence({ people: store.people, account, following, setFollowing }),
		UpdateOffers({ id, store, core }),
		ClockBar(), h(Show, { when: () => Boolean(id) }, () => HistoryPanel({ id, store, account })), RadialMenu({ menu: radial, wedgeIcon }),
		ConnectBar({ nodes: connectNodes, close: () => setConnectOpen(false), connect: commitConnectPairs }),
		CommandBar({ open: bar, setOpen: (open) => (setBar(open), open || (setFrameBar(false), setBarFilter(null))), commands: barCommands, perform, commandIcon, placeholder: () => (frameBar() ? `Add into ${loneFrame()}…` : "Add a component or run an action…") }));
}

const tool = (perform, id, label, pressed, extra = {}) => h("button.tool", { type: "button", "aria-pressed": pressed, "on:click": () => perform(id), ...extra }, label);

// The chrome floats over the Board as v1's did: Outline and Spotlight top left, edge shape, theme and Inspector top right, the mode
// switch (v1's glyphs: ✎ edit, ≡ tune) bottom centre, the view filters bottom right.
function Chrome({ view, perform, canEdit, canEditLive, account, chrome, openCommands, toggleHistory }) {
	const f = createMemo(() => view().filters, undefined, { equals: (a, b) => a === b || (a.wires === b.wires && a.ports === b.ports && a.framesOnly === b.framesOnly && a.bareFrames === b.bareFrames && a.focus === b.focus) });
	const modeName = createMemo(() => view().mode);
	const spot = createMemo(() => view().spotlight !== null);
	const spotLocked = createMemo(() => view().spotlightLocked);
	const outlineOpen = createMemo(() => view().panels.outline);
	const inspectorOpen = createMemo(() => view().panels.inspector);
	const historyOpen = createMemo(() => view().panels.history);
	const mode = (id, glyph, title, name) => h("button", { type: "button", title, "aria-label": title, "aria-pressed": () => modeName() === name, "on:click": () => perform(id) }, glyph);
	return [
		el("div.card.chrome-left", chrome, h("button.tool", { type: "button", title: "Add a component or run an action", "aria-label": "Open command bar", "on:click": openCommands }, Icon("add", 14)), h("button.tool", { type: "button", "aria-pressed": historyOpen, "on:click": toggleHistory }, "History"), tool(perform, "toggle-outline", "Outline", outlineOpen), tool(perform, "spotlight", "Spotlight", spot), h(Show, { when: spot }, () => h("button.tool.spotlight-lock", { type: "button", "aria-pressed": () => !spotLocked(), "aria-label": () => (spotLocked() ? "Spotlight locked" : "Spotlight unlocked"), title: () => (spotLocked() ? "Spotlight locked: clicks pass through. Click to unlock Handles." : "Spotlight unlocked: Handles work. Click to lock."), "on:click": () => perform("spotlight-lock") }, () => Icon(spotLocked() ? "locked" : "unlocked", 13))), h("span.view-only", () => (canEdit() ? "" : "view only"))),
		h(Show, { when: () => !canEditLive() }, () => el("div.link-banner", account ? "You have view-only access to this Document." : ["View only — ", h("a", { href: `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}` }, "Sign in to edit")])),
		el("div.card.chrome-right", EdgeShapeSwitch(), ThemeSwitch(), tool(perform, "toggle-inspector", "Inspector", inspectorOpen)),
		el("div.mode-switch", mode("mode-graph", "✎", "Graph mode: edit (G)", "graph"), mode("mode-tune", "≡", "Tune mode: Frames only; click one to list what feeds it (T)", "tune")),
		el("div.card.view-filters", tool(perform, "wires", () => `Wires: ${f().wires}`, () => f().wires !== "none"), tool(perform, "ports", "Ports", () => f().ports), tool(perform, "frames-only", "Frames only", () => f().framesOnly), tool(perform, "bare-frames", "Bare frames", () => f().bareFrames), tool(perform, "focus", () => `Focus: ${f().focus}`, () => f().focus !== "all")),
	];
}

// Command bar component (Radial Menu moved to app/radial-menu.js).

// The command bar (v1's): type to find a component to add or an action to run, ↑ ↓ to choose, ⏎ to run, Esc to close.
function CommandBar({ open, setOpen, commands, perform, commandIcon, placeholder }) {
	let input;
	let shiftRun = false;
	const [query, setQuery] = createSignal("");
	// The bar ranks its own list (rankCommands: Adds first), so the SDK's fuzzy filter is off.
	const shown = createMemo(() => rankCommands(commands(), query()));
	// Each opening starts from an empty query, as v1's bar did.
	createEffect(() => {
		if (!open() || !input) return;
		shiftRun = false;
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
				{
					"prop:filter": false,
					"on:action": (e) => {
						const shift = shiftRun;
						shiftRun = false;
						perform(e.detail.value, { shift });
					},
				},
				h("ui-command-input", h("input", {
					ref: (node) => (input = node),
					"aria-label": "Search commands",
					placeholder,
					"on:keydown": (e) => { if (e.key === "Enter") shiftRun = e.shiftKey; },
					"on:input": (e) => setQuery(e.currentTarget.value),
				})),
				h("ui-command-list", () => (shown().length ? shown().map((c) => h("ui-command-item", { value: c.id, keywords: c.keywords ?? c.label }, h("span.command-kind", c.kind), commandIcon(c.id, 20), h("span.command-label", c.label), c.shortcut ? h("kbd", c.shortcut.replace("mod", "⌘").replace("shift+", "⇧").replace("alt+", "⌥").replace("backspace", "Del").toUpperCase()) : null)) : h("p.command-empty", "Nothing matches"))),
				h("div.command-hint", "↑ ↓ choose · ⏎ run · ⇧⏎ replace/per-wire · Esc close"),
			),
		),
	);
}
