// View state helpers (ADR 0002), DOM-free: the parts of a viewer's View state that follow what happens
// to the Document. Used by the browser (app/channel.js) and the server (server/view-states.js).

// A viewer's View state after a node was renamed: its selection, pinned nodes, Spotlight and
// per-node settings follow the node. Anything not mentioning the old id is returned as it was.
export function renameInView(view, from, to) {
	const rekey = (map) => (map && from in map ? Object.fromEntries(Object.entries(map).map(([key, value]) => [key === from ? to : key, value])) : map);
	const next = { ...view };
	if (view?.selection?.nodes) next.selection = { ...view.selection, nodes: view.selection.nodes.map((node) => (node === from ? to : node)) };
	if (view?.pinned) next.pinned = rekey(view.pinned);
	if (view?.nodes) next.nodes = rekey(view.nodes);
	if (view?.spotlight === from) next.spotlight = to;
	return next;
}

// A modifier pick toggles a group; a region adds instead. Empty modified picks keep everything.
export function pickSelection(selection, picked, { toggle = false, add = false } = {}) {
 const kinds = ['nodes', 'edges', 'ties'];
 if (!toggle && !add) return Object.fromEntries(kinds.map((kind) => [kind, picked[kind] ?? []]));
 return Object.fromEntries(kinds.map((kind) => {
  const previous = selection[kind] ?? [], items = picked[kind] ?? [];
  if (!items.length) return [kind, previous];
  const remove = toggle && items.every((id) => previous.includes(id));
  return [kind, remove ? previous.filter((id) => !items.includes(id)) : [...new Set([...previous, ...items])]];
 }));
}


export const EMPTY_SELECTION = Object.freeze({ nodes: [], edges: [], ties: [] });
export const DEFAULT_VIEW = Object.freeze({ pan: { x: 0, y: 0 }, zoom: 1, selection: EMPTY_SELECTION, panels: { palette: false, inspector: false } });
export const viewWithDefaults = (view) => ({ ...DEFAULT_VIEW, ...view });
export const panView = (view, pan) => ({ ...view, pan });
export const selectView = (view, selection) => ({ ...view, selection: pickSelection(EMPTY_SELECTION, selection) });
export const pickView = (view, picked, options) => ({ ...view, selection: pickSelection(view.selection ?? EMPTY_SELECTION, picked, options) });
export const levelView = (view, level) => ({ ...view, level });
export const focusView = (view, focus) => ({ ...view, focus });
export const spotlightView = (view, spotlight) => ({ ...view, spotlight });
export const lockSpotlightView = (view, spotlightLocked) => ({ ...view, spotlightLocked });
export const panelsView = (view, panels) => ({ ...view, panels: { ...DEFAULT_VIEW.panels, ...view.panels, ...panels } });
export const outlineView = (view, outline) => ({ ...view, outline });
export const nodeView = (view, id, state) => ({ ...view, nodes: { ...view.nodes, [id]: state } });
export const pinView = (view, pins) => ({ ...view, pinned: { ...view.pinned, ...pins } });
export const unpinView = (view, ids) => ({ ...view, pinned: Object.fromEntries(Object.entries(view.pinned ?? {}).filter(([id]) => !ids.includes(id))) });
export const modeView = (view, mode) => ({ ...view, mode, ...(mode === "tune" && view.mode !== "tune" ? { panels: { ...DEFAULT_VIEW.panels, ...view.panels, inspector: true, palette: false } } : {}) });
export const resetView = (view) => ({ ...view, pan: { x: 0, y: 0 }, zoom: 1 });
export function zoomView(view, point, target) {
 const { pan, zoom } = viewWithDefaults(view);
 const next = Math.min(4, Math.max(0.1, target));
 return { ...view, zoom: next, pan: { x: pan.x + point.x * (zoom - next), y: pan.y + point.y * (zoom - next) } };
}
export function pruneSelection(view, document) {
 const selection = view?.selection;
 if (!selection) return view;
 const collections = { nodes: document.nodes, edges: document.edges, ties: document.ties };
 const next = Object.fromEntries(Object.entries(collections).map(([kind, entries]) => [kind, (selection[kind] ?? []).filter((id) => id in (entries ?? {}))]));
 return Object.keys(next).every((kind) => next[kind].length === (selection[kind] ?? []).length) ? view : { ...view, selection: next };
}
// Applied only at the remote transaction seam, after following its rename. Local deletes and
// previews deliberately keep their stored ids, preserving local undo behaviour (ADR 0002).
export function receiveView(view, document, entry, viewer, previous) {
 const renamed = entry.rename ? renameInView(view, entry.rename.from, entry.rename.to) : view;
 if (entry.author === viewer) return renamed;
 if (!previous) return pruneSelection(renamed, document);
 const surviving = {};
 for (const kind of ["nodes", "edges", "ties"]) {
  const removed = new Set(Object.keys(previous[kind] ?? {}).filter((id) => !(id in (document[kind] ?? {}))));
  surviving[kind] = Object.fromEntries((renamed?.selection?.[kind] ?? []).filter((id) => !removed.has(id)).map((id) => [id, true]));
 }
 return pruneSelection(renamed, surviving);
}

// A title press retains the multi-selection until release; crossing the drag threshold cancels
// narrowing. Other surfaces pick immediately. Board Command remains pass-through, not a modifier.
export function pickIntent(selection, picked, { surface = "board", shiftKey = false, metaKey = false, ctrlKey = false, altKey = false, region = false, defer = false } = {}) {
 const modified = shiftKey || (surface === "outline" && (metaKey || ctrlKey));
 const options = region || !Object.values(picked).some((ids) => ids.length) ? { add: modified } : { toggle: modified };
 const next = pickSelection(selection, picked, options);
 if (surface === "edge" && !modified) next.nodes = selection.nodes ?? [];
 const kind = Object.keys(picked)[0];
 const retained = defer && !modified && picked[kind]?.every((id) => selection[kind]?.includes(id));
 // ⌥ duplicates; ⌥⌘ (⌥ Ctrl) duplicates without connections; ⌘ alone passes through.
 const action =
  surface !== "title" || shiftKey ? null
  : altKey ? (metaKey || ctrlKey ? "duplicate-unconnected" : "duplicate")
  : metaKey || ctrlKey ? "pass-through"
  : null;
 const move = defer && !modified && !action;
 if (surface === "tie" && retained) return { press: selection, release: null, move, action };
 return { press: retained ? selection : next, release: retained ? next : null, move, action };
}

// The equality-checked selection memo is a gesture token: unrelated View changes retain it,
// while a remote rename/removal or another pick invalidates the captured release selection.
export const deferredPickSelection = (picked, pressedSelection, currentSelection) => pressedSelection === currentSelection ? picked.release : null;

export const toggleSpotlightView = (view, id) => spotlightView(view, view.spotlight === id ? null : id);
export const spotlightSelectionView = (view, ids, isFrame) => toggleSpotlightView(view, ids.find(isFrame) ?? null);
export const existingIds = (ids, exists) => (ids ?? []).filter((id) => exists(id));
