// The accordion's maths, pure: how a sheet `length` long is cut into panels `panelWidth` wide
// (the last one takes what is left), how those panels zigzag in space for a `fold` from 0 (flat)
// to 1 (as closed as it goes), and how marks are laid out on them.
//
// Space: x runs along the sheet, y up its height, z is the zigzag's depth. Folded, each panel
// leans by its own half angle a = f · 90°, alternately away from and back towards the viewer, and
// the whole thing is centred on the origin. Its f comes from `fold` through `panelFolds`: with no
// `stagger` and linear easing every panel takes CLOSED · `fold`, so the sheet spans
// length · cos(CLOSED · fold · 90°).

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

// How far a panel folds at `fold` 1: just short of shut, so the panels never lie in one plane,
// where their faces would fight and flicker.
export const CLOSED = 0.99;

// Easing curves from 0..1 onto 0..1, none overshooting, so no panel ever leans past closed.
export const easings = {
	linear: (t) => t,
	"ease-in": (t) => t * t * t,
	"ease-out": (t) => 1 - (1 - t) ** 3,
	"ease-in-out": (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
	sine: (t) => (1 - Math.cos(t * Math.PI)) / 2,
};

// How far each of `count` panels is folded (0 flat, CLOSED shut) for one `fold` from 0 to 1. With
// `stagger` 0 they all fold alike, by `fold` eased. Above it, the fold travels from the last panel to the first:
// panel i (at t = i / (count - 1) along the sheet) folds while `fold` runs through its own window,
// starting at (1 - t) · stagger and lasting 1 - stagger, eased by `easing`. So at stagger 0.5 and
// fold 0.5 the first panel is still flat, the middle one half folded and the last closed; at
// fold 0 every panel is flat and at 1 every one is CLOSED, whatever the stagger. Near stagger 1
// the windows shrink almost to nothing and the panels snap shut one by one.
export function panelFolds(count, { fold, stagger = 0, easing = "linear" }) {
	const f = clamp01(fold);
	// A window never quite closes, so the last panel is still flat at fold 0 and the first closed at 1.
	const s = Math.min(clamp01(stagger), 0.999);
	const ease = easings[easing] ?? easings.linear;
	const window = 1 - s;
	return Array.from({ length: count }, (_, i) => {
		const t = count > 1 ? i / (count - 1) : 1;
		const begin = (1 - t) * s;
		return CLOSED * clamp01(ease(clamp01((f - begin) / window)));
	});
}

// Each panel as { index, start, width, fold, from, to } where start is its offset along the flat
// sheet, fold its own fold (from panelFolds) and from/to its two fold edges in space ({ x, z };
// both run the full height).
export function foldPanels({ length, panelWidth, fold, stagger, easing }) {
	const widths = panelWidths(length, panelWidth);
	const folds = panelFolds(widths.length, { fold, stagger, easing });
	let x = 0;
	let z = 0;
	let start = 0;
	const panels = widths.map((width, index) => {
		const a = (folds[index] * Math.PI) / 2;
		const from = { x, z };
		x += width * Math.cos(a);
		z += (index % 2 === 0 ? 1 : -1) * width * Math.sin(a);
		const panel = { index, start, width, fold: folds[index], from, to: { x, z } };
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

// How far the folded sheet reaches along x, every panel folded alike (no stagger).
export const span = (length, fold) => Math.max(0, length) * Math.cos((CLOSED * clamp01(fold) * Math.PI) / 2);

// The fold that makes the sheet reach `reach` along x: the inverse of `span`.
export function foldForSpan(length, reach) {
	if (!(length > 0)) return 0;
	return Math.min(1, (Math.acos(Math.min(1, Math.max(0, reach / length))) * 2) / Math.PI / CLOSED);
}

// How far the folded sheet reaches along x, each panel folded by its own amount: the sum of
// width · cos(f · 90°). With no stagger and linear easing, this is `span`.
export function reach(p) {
	const widths = panelWidths(p.length, p.panelWidth);
	const folds = panelFolds(widths.length, p);
	return widths.reduce((sum, width, i) => sum + width * Math.cos((folds[i] * Math.PI) / 2), 0);
}

// The fold that makes the sheet reach `target` along x: the inverse of `reach`, found by halving,
// as the reach only shrinks as the fold grows.
export function foldForReach(p, target) {
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		if (reach({ ...p, fold: mid }) > target) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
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
