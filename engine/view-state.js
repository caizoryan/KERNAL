// View state (ADR 0002): per-viewer, never in the Document. Plain data with pure transitions. DOM-free.
// Two modes (graph, tune) and independent filter toggles; no pinned layer.

export const MODES = Object.freeze(["graph", "tune"]);
export const WIRE_FILTERS = Object.freeze(["all", "dim", "none"]);
export const FOCUS_FILTERS = Object.freeze(["all", "linked", "neighbours", "selected"]);

export const EMPTY_SELECTION = Object.freeze({ nodes: [], edges: [] });
export const DEFAULT_FILTERS = Object.freeze({ wires: "all", ports: true, framesOnly: false, bareFrames: false, focus: "all" });
export const DEFAULT_PANELS = Object.freeze({ inspector: false, outline: false, history: false });
export const DEFAULT_OUTLINE = Object.freeze({ groupBy: "component", sortBy: "fields", folded: Object.freeze([]) });

export const DEFAULT_VIEW = Object.freeze({
	pan: Object.freeze({ x: 0, y: 0 }),
	zoom: 1,
	mode: "graph",
	selection: EMPTY_SELECTION,
	spotlight: null,
	spotlightLocked: true,
	filters: DEFAULT_FILTERS,
	panels: DEFAULT_PANELS,
	outline: DEFAULT_OUTLINE,
	historyPosition: null,
	nodes: Object.freeze({}),
});

const hasAll = (value, defaults) => value != null && typeof value === "object" && Object.keys(defaults).every((key) => Object.hasOwn(value, key));
const withDefaults = (value, defaults) => (hasAll(value, defaults) ? value : { ...defaults, ...value });

// `view` with every missing part filled from the defaults, keeping nested objects intact when already complete.
export const viewWithDefaults = (view = {}) => ({
	...DEFAULT_VIEW,
	...view,
	filters: withDefaults(view.filters, DEFAULT_FILTERS),
	panels: withDefaults(view.panels, DEFAULT_PANELS),
	outline: withDefaults(view.outline, DEFAULT_OUTLINE),
});

const oneOf = (list, value, name) => {
	if (!list.includes(value)) throw new Error(`${name} must be one of ${list.join(", ")}`);
	return value;
};

export const panView = (view, pan) => ({ ...view, pan });
export const resetView = (view) => ({ ...view, pan: { x: 0, y: 0 }, zoom: 1 });

// Zooms to `target` (clamped 0.1 to 4) keeping the Board point `point` (Board coordinates, not screen px) where it is on screen.
export function zoomView(view, point, target) {
	const { pan, zoom } = viewWithDefaults(view);
	const next = Math.min(4, Math.max(0.1, target));
	return { ...view, zoom: next, pan: { x: pan.x + point.x * (zoom - next), y: pan.y + point.y * (zoom - next) } };
}

// Entering tune opens both the Outline and Inspector; leaving keeps panels as they are.
export function modeView(view, mode) {
	oneOf(MODES, mode, "mode");
	if (mode === "tune" && view.mode !== "tune") return { ...view, mode, panels: { ...DEFAULT_PANELS, ...view.panels, outline: true, inspector: true } };
	return { ...view, mode };
}

export const filterView = (view, filters) => {
	if (filters.wires !== undefined) oneOf(WIRE_FILTERS, filters.wires, "filters.wires");
	if (filters.focus !== undefined) oneOf(FOCUS_FILTERS, filters.focus, "filters.focus");
	return { ...view, filters: { ...DEFAULT_FILTERS, ...view.filters, ...filters } };
};
export const toggleFilter = (view, name) => {
	const current = { ...DEFAULT_FILTERS, ...view.filters }[name];
	if (typeof current !== "boolean") throw new Error(`filter ${name} is not a toggle`);
	return filterView(view, { [name]: !current });
};
export const panelsView = (view, panels) => ({ ...view, panels: { ...DEFAULT_PANELS, ...view.panels, ...panels } });
export const outlineView = (view, patch) => ({ ...view, outline: { ...DEFAULT_OUTLINE, ...view.outline, ...patch } });
export const spotlightView = (view, spotlight) => ({ ...view, spotlight });
export const toggleSpotlightView = (view, id) => spotlightView(view, view.spotlight === id ? null : id);
export const lockSpotlightView = (view, spotlightLocked) => ({ ...view, spotlightLocked });
export const nodeView = (view, id, state) => ({ ...view, nodes: { ...view.nodes, [id]: state } });
export const historyView = (view, historyPosition) => ({ ...view, historyPosition });

// A plain pick replaces the selection; `add` adds; `toggle` removes the picked group if all of it is
// selected already, else adds it. An empty modified pick changes nothing.
export function pickSelection(selection = EMPTY_SELECTION, picked, { toggle = false, add = false } = {}) {
	const kinds = ["nodes", "edges"];
	if (!toggle && !add) return Object.fromEntries(kinds.map((kind) => [kind, [...(picked[kind] ?? [])]]));
	return Object.fromEntries(kinds.map((kind) => {
		const previous = selection[kind] ?? [];
		const items = picked[kind] ?? [];
		if (!items.length) return [kind, previous];
		const removing = toggle && items.every((id) => previous.includes(id));
		return [kind, removing ? previous.filter((id) => !items.includes(id)) : [...new Set([...previous, ...items])]];
	}));
}
export const selectView = (view, selection) => ({ ...view, selection: pickSelection(EMPTY_SELECTION, selection) });
export const pickView = (view, picked, options) => ({ ...view, selection: pickSelection(view.selection, picked, options) });

// Folds node `id` to its title bar, or collapses a Container to its header (Board), or opens it again: per viewer.
export function collapseView(view, id) {
	const nodes = { ...view.nodes };
	const { collapsed, ...rest } = nodes[id] ?? {};
	if (collapsed) Object.keys(rest).length ? (nodes[id] = rest) : delete nodes[id];
	else nodes[id] = { ...rest, collapsed: true };
	return { ...view, nodes };
}

// Drops selected ids, a Spotlight and per-node state that no longer exist in `document`.
export function pruneView(view, document) {
	const nodes = document.nodes ?? {};
	const edges = document.edges ?? {};
	const keep = (ids, map) => (ids ?? []).filter((id) => Object.hasOwn(map, id));
	const selection = { nodes: keep(view.selection?.nodes, nodes), edges: keep(view.selection?.edges, edges) };
	const unchanged = selection.nodes.length === (view.selection?.nodes ?? []).length && selection.edges.length === (view.selection?.edges ?? []).length;
	let next = unchanged ? view : { ...view, selection };
	if (next.spotlight && !Object.hasOwn(nodes, next.spotlight)) next = { ...next, spotlight: null };
	return next;
}

// A viewer's View state after node `from` was renamed to `to`: selection, Spotlight and per-node state follow.
export function renameInView(view, from, to) {
	const next = { ...view };
	if (view.selection?.nodes) next.selection = { ...view.selection, nodes: view.selection.nodes.map((id) => (id === from ? to : id)) };
	if (view.nodes && from in view.nodes) next.nodes = Object.fromEntries(Object.entries(view.nodes).map(([id, state]) => [id === from ? to : id, state]));
	if (view.spotlight === from) next.spotlight = to;
	return next;
}
