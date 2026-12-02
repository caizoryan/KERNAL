// The Radial Menu's measures, from v1's core/radial-gesture.js: the disc, its dead zone, and where a wedge is centred. Pure.

export const DEAD_ZONE = 28; // inside this radius nothing is picked: pressing there goes back a Ring
export const RING_RADIUS = 110; // the disc's outer edge

// Where wedge `index` of `count` is centred, `radius` from the menu's centre: wedge 0 at the top, clockwise.
export function wedgeCentre(index, count, radius) {
	const angle = (2 * Math.PI * index) / count;
	return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}
