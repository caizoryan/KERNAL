// The Radial Menu's geometry and marking-menu gesture state machine, ported from v1 core/radial-gesture.js. Pure.

export const DEAD_ZONE = 28; // inside this radius nothing is highlighted; pressing/releasing here goes back or enters click-mode
export const RING_RADIUS = 110; // a Ring's outer edge; crossing it with a Ring wedge highlighted opens that Ring

// The wedge (0..count-1) the point lies in, or null inside the dead zone.
export function wedgeAt(count, point) {
	if (!count || Math.hypot(point.x, point.y) < DEAD_ZONE) return null;
	const turn = Math.atan2(point.x, -point.y) / (2 * Math.PI); // 0 at N, clockwise, -0.5..0.5
	return (((Math.round(turn * count) % count) + count) % count);
}

// Where wedge `index` of `count` is centred, `radius` from the menu's centre: wedge 0 at the top, clockwise.
export function wedgeCentre(index, count, radius) {
	const angle = (2 * Math.PI * index) / count;
	return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

const none = () => null;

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

const clickedWedge = (state, point) => {
	const top = state.rings[state.rings.length - 1];
	const rel = { x: point.x - top.centre.x, y: point.y - top.centre.y };
	return Math.hypot(rel.x, rel.y) >= RING_RADIUS ? null : wedgeAt(top.count, rel);
};

// Hovering in click-mode highlights the top Ring's wedge under the pointer.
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

// A click in click-mode: { outcome: "close" } outside the disc or in the dead zone; "open" on a Ring wedge; "run" on a Command wedge.
export function click(state, point, { shift = false } = {}) {
	const wedge = clickedWedge(state, point);
	if (wedge === null) return { outcome: "close" };
	const path = [...pathOf({ rings: state.rings.slice(0, -1) }), wedge];
	if (state.childCount(path) !== null) return { outcome: "open", path, state: open(state, wedge) };
	return { outcome: "run", path, shift };
}
