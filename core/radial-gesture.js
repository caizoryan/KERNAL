// The Radial menu's pointer gesture (see .scratch/radial-menu/spec.md). Pure: no browser imports.
// States are values: start(...) -> state, move(state, point) -> state, release(state, { shift }) -> outcome.
// Points are relative to where the menu opened, in pixels, y growing downward. Wedge 0 is centred on N,
// and wedges run clockwise.
//
// The state is a stack of open Rings, each { centre, count, wedge }: the first is centred on the opening
// point, a nested one where the pointer crossed its parent's outer edge. A Ring's `wedge` is its highlighted
// wedge (for a parent: the Ring wedge that was opened). `childCount(path)` tells the resolver the shape of
// the tree: the wedge count of the Ring at `path` (wedge indexes from the first Ring), or null for a Command.

export const DEAD_ZONE = 28; // inside this radius nothing is highlighted
export const RING_RADIUS = 110; // a Ring's outer edge; crossing it with a Ring wedge highlighted opens that Ring

// The wedge (0..count-1) the point lies in, or null inside the dead zone.
export function wedgeAt(count, point) {
	if (!count || Math.hypot(point.x, point.y) < DEAD_ZONE) return null;
	const turn = Math.atan2(point.x, -point.y) / (2 * Math.PI); // 0 at N, clockwise, -0.5..0.5
	return (((Math.round(turn * count) % count) + count) % count);
}

// Where wedge `index` of `count` is centred, at `radius` from the menu's centre.
export function wedgeCentre(index, count, radius) {
	const angle = (2 * Math.PI * index) / count;
	return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

const none = () => null; // a tree of Commands only: no wedge opens

export const start = ({ count, childCount = none }) => ({ childCount, left: false, rings: [{ centre: { x: 0, y: 0 }, count, wedge: null }] });

// The wedge indexes from the first Ring to the highlighted wedge (the open Rings, then the top Ring's own).
export const pathOf = (state) => state.rings.map((ring) => ring.wedge).filter((wedge) => wedge !== null);

export function move(state, point) {
	let rings = state.rings;
	const parent = rings[rings.length - 2];
	// Back in the parent's dead zone: the nested Ring closes.
	if (parent && Math.hypot(point.x - parent.centre.x, point.y - parent.centre.y) < DEAD_ZONE) rings = [...rings.slice(0, -2), { ...parent, wedge: null }];
	const top = rings[rings.length - 1];
	const rel = { x: point.x - top.centre.x, y: point.y - top.centre.y };
	const wedge = wedgeAt(top.count, rel);
	const above = rings.slice(0, -1);
	const path = [...above.map((ring) => ring.wedge), wedge];
	const count = wedge === null ? null : state.childCount(path);
	const opened = count !== null && Math.hypot(rel.x, rel.y) >= RING_RADIUS;
	const shown = [...above, { ...top, wedge }];
	return { ...state, left: state.left || wedge !== null, rings: opened ? [...shown, { centre: point, count, wedge: null }] : shown };
}

// On release: run the highlighted Command; stay open in click mode when the pointer never left the first Ring's dead zone;
// else cancel (the dead zone after leaving it, or a Ring that never opened). `shift` rides along with the run.
export function release(state, { shift = false } = {}) {
	if (!state.left) return { outcome: "click-mode" };
	const top = state.rings[state.rings.length - 1];
	if (top.wedge === null) return { outcome: "cancel" };
	const path = pathOf(state);
	if (state.childCount(path) !== null) return { outcome: "cancel" };
	return { outcome: "run", path, shift };
}

// ---- click mode: the menu stays open, only the top Ring answers, and nothing opens by crossing an edge.

// The top Ring and the wedge `point` is in, or null outside its disc or inside its dead zone.
const clickedWedge = (state, point) => {
	const top = state.rings[state.rings.length - 1];
	const rel = { x: point.x - top.centre.x, y: point.y - top.centre.y };
	return Math.hypot(rel.x, rel.y) >= RING_RADIUS ? null : wedgeAt(top.count, rel);
};

// Hovering highlights the top Ring's wedge under the pointer.
export function hover(state, point) {
	const top = state.rings[state.rings.length - 1];
	return { ...state, rings: [...state.rings.slice(0, -1), { ...top, wedge: clickedWedge(state, point) }] };
}

// Opens the Ring behind wedge `index` of the top Ring, centred on that wedge's label.
export function open(state, index) {
	const top = state.rings[state.rings.length - 1];
	const at = wedgeCentre(index, top.count, (DEAD_ZONE + RING_RADIUS) / 2);
	const path = [...pathOf({ rings: state.rings.slice(0, -1) }), index];
	const centre = { x: top.centre.x + at.x, y: top.centre.y + at.y };
	return { ...state, rings: [...state.rings.slice(0, -1), { ...top, wedge: index }, { centre, count: state.childCount(path), wedge: null }] };
}

// A click: { outcome: "close" } outside the disc or in the dead zone; "open" (with the new `state`) on a Ring wedge;
// "run" (with `path` and `shift`) on a Command wedge. Whether the wedge is dimmed is for the caller to check.
export function click(state, point, { shift = false } = {}) {
	const wedge = clickedWedge(state, point);
	if (wedge === null) return { outcome: "close" };
	const path = [...pathOf({ rings: state.rings.slice(0, -1) }), wedge];
	if (state.childCount(path) !== null) return { outcome: "open", path, state: open(state, wedge) };
	return { outcome: "run", path, shift };
}
