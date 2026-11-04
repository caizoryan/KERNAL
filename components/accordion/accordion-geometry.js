// The accordion's maths, pure: how a sheet `length` long is cut into panels `panelWidth` wide
// (the last one takes what is left), how those panels zigzag in space for a `fold` from 0 (flat)
// to 1 (closed), and how marks are laid out on them.
//
// Space: x runs along the sheet, y up its height, z is the zigzag's depth. Folded, each panel
// leans by the half angle a = fold · 90°, alternately away from and back towards the viewer, so
// the sheet spans length · cos(a) and the whole thing is centred on the origin.

// The panels' widths along the sheet, in points. A remainder thinner than a hundredth of a point
// is dropped so float error never makes a sliver.
export function panelWidths(length, panelWidth) {
	const L = Math.max(0, length);
	const w = Math.max(1, panelWidth);
	const widths = [];
	for (let at = 0; L - at > 0.01; at += w) widths.push(Math.min(w, L - at));
	return widths;
}

const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

// Each panel as { index, start, width, from, to } where start is its offset along the flat
// sheet and from/to are its two fold edges in space ({ x, z }; both run the full height).
export function foldPanels({ length, panelWidth, fold }) {
	const widths = panelWidths(length, panelWidth);
	const a = (clamp01(fold) * Math.PI) / 2;
	const cos = Math.cos(a);
	const sin = Math.sin(a);
	let x = 0;
	let z = 0;
	let start = 0;
	const panels = widths.map((width, index) => {
		const from = { x, z };
		x += width * cos;
		z += (index % 2 === 0 ? 1 : -1) * width * sin;
		const panel = { index, start, width, from, to: { x, z } };
		start += width;
		return panel;
	});
	// Centre: the span along x, and the depth between the zigzag's nearest and farthest edges.
	const zs = panels.flatMap((p) => [p.from.z, p.to.z]);
	const cx = x / 2;
	const cz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
	for (const p of panels) {
		p.from = { x: p.from.x - cx, z: p.from.z - cz };
		p.to = { x: p.to.x - cx, z: p.to.z - cz };
	}
	return panels;
}

// How far the folded sheet reaches along x.
export const span = (length, fold) => Math.max(0, length) * Math.cos((clamp01(fold) * Math.PI) / 2);

// The fold that makes the sheet reach `reach` along x: the inverse of `span`.
export function foldForSpan(length, reach) {
	if (!(length > 0)) return 0;
	return (Math.acos(Math.min(1, Math.max(0, reach / length))) * 2) / Math.PI;
}

// The marks laid out on the flat sheet, length × height points. "panels" gives each panel one
// set (set i on panel i, at the panel's own origin, clipped to it); "sheet" lays every mark across
// the whole sheet as it comes. The sets repeat: panel i gets set i modulo how many there are, so a
// single set goes on every panel and several alternate.
export function layoutSheet(sets, { length, panelWidth, height, layout }) {
	if (layout === "sheet") return sets.flat(Infinity);
	const widths = panelWidths(length, panelWidth);
	let start = 0;
	const placed = [];
	widths.forEach((width, i) => {
		const marks = sets.length ? sets[i % sets.length] : [];
		if (marks.length)
			placed.push({
				type: "group",
				x: start,
				y: 0,
				clip: [{ type: "rect", x: 0, y: 0, width, height }],
				marks,
			});
		start += width;
	});
	return placed;
}
