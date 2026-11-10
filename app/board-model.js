// Thin reactive boundary: equality-checked parts stop whole-view updates at their consumers.
import { createMemo } from "solid-js";
import { DEFAULT_VIEW, EMPTY_SELECTION, existingIds } from "/core/view-state.js";
import { FULL } from "/core/view-level.js";
import { NO_FOCUS } from "/core/focus.js";
import { sameList } from "/core/stable-list.js";
import { edgeIndex, brokenResults } from "/core/edge-index.js";

const EMPTY = Object.freeze({});
export const sameRecord = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => Object.is(a[key], b[key])));
export function boardModel({ view, read, results }) {
 const part = (key, fallback, equals = Object.is) => createMemo(() => view()?.[key] ?? fallback, undefined, { equals });
 const selection = part("selection", EMPTY_SELECTION, (a, b) => sameList(a.nodes ?? [], b.nodes ?? []) && sameList(a.edges ?? [], b.edges ?? []) && sameList(a.ties ?? [], b.ties ?? []));
 const nodes = createMemo(() => existingIds(selection().nodes, read.node), [], { equals: sameList });
 const edges = createMemo(() => existingIds(selection().edges, read.edge), [], { equals: sameList });
 const ties = createMemo(() => existingIds(selection().ties, read.tie), [], { equals: sameList });
 const broken = createMemo(() => Object.entries(results()).flatMap(([id, result]) => (result?.broken ?? []).map((item) => [id, item.edge, item.input, item.reason])), [], { equals: (a, b) => a.length === b.length && a.every((row, i) => sameList(row, b[i])) });
 const indexedEdges = createMemo(() => edgeIndex(read.edges(), read.nodeIds(), brokenResults(broken())));
 return {
  selection, selectedNodes: nodes, selectedEdges: edges, selectedTies: ties, indexedEdges,
  pan: part("pan", DEFAULT_VIEW.pan, sameRecord), zoom: part("zoom", 1),
  panels: part("panels", DEFAULT_VIEW.panels, sameRecord), pins: part("pinned", EMPTY, sameRecord), nodeViews: part("nodes", EMPTY, sameRecord),
  rawSpotlight: part("spotlight", null), lock: part("spotlightLocked", true),
  viewLevel: part("level", FULL), viewMode: part("mode", "normal"), viewFocus: part("focus", NO_FOCUS), outlineSettings: part("outline", undefined, sameRecord),
 };
}
