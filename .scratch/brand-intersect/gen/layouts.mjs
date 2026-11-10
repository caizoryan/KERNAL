import { C, G, logo, poly, rect } from "./geo.mjs";
import { publish } from "./publish.mjs";

const W = 736, H = 922, m = 44;
const grid = (i, cols = 5) => [(i % cols) * 1050, Math.floor(i / cols) * 1700];
const COPY = "You have a need\nWe have a door";
const L = [];
const copy = (x, y, fill, size = 52, extra = {}) => ({ text: COPY, x, y, width: 640, height: size * 2.6, fontSize: size, leading: size * 1.08, fill, ...extra });
// Small lockup: mark + two lines, like the existing sign-off
const lockup = (x, y, fill, markW = 120) => [
	{ s: "logo", d: logo(x, y, markW), fill },
	{ text: COPY, x: x + markW + 16, y: y + markW * 0.27, width: 420, height: markW * 0.6, fontSize: markW * 0.2, leading: markW * 0.225, fill, id: "lock" },
];
const center = (k, cxUnits = 400) => W / 2 - cxUnits * k;

// 1. Third person, forest, cropped by the bottom edge
{
	const k = 1.55, g = G(k, center(k), H + 30 - 625 * k);
	L.push({ id: "l-third", w: W, h: H, bg: C.dk, items: [
		{ s: "a", d: g.person(350, 325), fill: C.md },
		{ s: "b", d: g.person(450, 325), fill: C.lt },
		{ o: ["a", "b"], fill: C.cream },
		copy(m, m, C.cream, 56),
	] });
}
// 2. Nesting, the big bar runs edge to edge
{
	const k = W / 800, g = G(k, 0, 250);
	L.push({ id: "l-nest", w: W, h: H, bg: C.paper, items: [
		{ s: "a", d: g.person(400, 300, 2), fill: C.dk },
		{ s: "b", d: g.person(400, 525, 1), fill: C.md },
		{ s: "c", d: g.person(400, 637.5, 0.5), fill: C.cream },
		copy(m, m, C.dk, 48),
	] });
}
// 3. Family band: three overlapping, heads near the top, bodies through the bottom
{
	const k = 2.3, g = G(k, center(k), 270 - 175 * k);
	L.push({ id: "l-family", w: W, h: H, bg: C.cream, items: [
		{ s: "a", d: g.person(300, 325), fill: C.lt },
		{ s: "b", d: g.person(400, 325), fill: C.md },
		{ s: "c", d: g.person(500, 325), fill: C.gr },
		{ o: ["a", "b", "c"], fill: C.dk, id: "pairs" },
		{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
		{ o: ["ab", "c"], fill: C.cream, id: "tri" },
		copy(m, m, C.dk, 52),
	] });
}
// 4. Doorway: the door between them is lit, copy sits above
{
	const k = 1.5, g = G(k, center(k), H - 625 * k);
	L.push({ id: "l-doorway", w: W, h: H, bg: C.paper, items: [
		{ s: "a", d: g.person(250, 325), fill: C.dk },
		{ s: "b", d: g.person(550, 325), fill: C.gr },
		{ o: ["a", "b"], fill: C.lt },
		{ s: "door", d: g.poly([[350, 400], [400, 362.5], [450, 400], [450, 625], [350, 625]]), fill: C.lt },
		copy(m, m, C.dk, 56),
	] });
}
// 5. Lattice field with a cream panel holding the lockup
{
	const items = [], ids = [];
	let n = 0;
	const s = 0.6;
	for (let row = 0; row < 4; row++)
		for (let col = -1; col < 8; col++) {
			const cx = col * 120 + (row % 2) * 60 + 40, by = 70 + row * 180;
			const id = `p${n++}`;
			ids.push(id);
			items.push({ s: id, d: G(1).person(cx, by, s), fill: (col + row) % 2 ? C.md : C.gr });
		}
	items.unshift({ s: "ground", d: rect(0, 0, W, H), fill: C.lt, draw: true });
	items.push({ o: ids, fill: C.dk });
	items.push({ s: "panel", d: rect(0, 690, W, H - 690), fill: C.cream });
	items.push(...lockup(m, 760, C.dk, 150));
	L.push({ id: "l-lattice", w: W, h: H, bg: C.paper, items });
}
// 6. Household: three heads share one cream body, and the body holds the copy
{
	const k = 1.1, g = G(k, center(k), 40);
	L.push({ id: "l-heads", w: W, h: H, bg: C.dk, items: [
		{ s: "a", d: g.circle(300, 325, 125), fill: C.gr },
		{ s: "b", d: g.circle(500, 325, 125), fill: C.md },
		{ s: "c", d: g.circle(400, 225, 125), fill: C.lt },
		{ o: ["a", "b", "c"], fill: C.ol, id: "pairs" },
		{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
		{ o: ["ab", "c"], fill: C.cream, id: "tri" },
		{ s: "bar", d: g.poly([[0, 450], [800, 450], [600, 600], [600, 900], [200, 900], [200, 600]]), fill: C.cream },
		copy(W / 2, 40 + 640 * k, C.dk, 40, { width: 400, align: "center" }),
	] });
}
// 7. Arches on lime
{
	const k = 1.2, g = G(k, center(k), 922 - 725 * 1.2 + 20);
	L.push({ id: "l-arches", w: W, h: H, bg: C.lt, items: [
		{ s: "a", d: g.arch(150, 200, 300, 450), fill: C.md },
		{ s: "b", d: g.arch(275, 125, 300, 450), fill: C.paper },
		{ s: "c", d: g.arch(350, 275, 300, 450), fill: C.gr },
		{ o: ["a", "b", "c"], fill: C.dk, id: "pairs" },
		{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
		{ o: ["ab", "c"], fill: C.cream, id: "tri" },
		copy(m, m, C.dk, 52),
	] });
}
// 8. Embrace: the house between them, a heart under their arms
{
	const k = 0.92, g = G(k, 0, 190);
	L.push({ id: "l-embrace", w: W, h: H, bg: C.cream, items: [
		{ s: "a", d: g.person(200, 325), fill: C.dk },
		{ s: "b", d: g.person(600, 325), fill: C.dk },
		{ s: "h", d: g.house(400, 325), fill: C.gr },
		{ s: "t", d: g.heart(400, 400), fill: C.cream },
		{ o: ["a", "t"], fill: C.md, id: "oa" },
		{ o: ["b", "t"], fill: C.md, id: "ob" },
		{ o: ["h", "t"], fill: C.lt, id: "oh" },
		copy(m, 800, C.dk, 46),
	] });
}
// 9. Sign-off: the cleaned lockup alone
L.push({ id: "l-signoff", w: W, h: H, bg: C.gr, items: [...lockup(110, 400, C.cream, 190)] });
// 10. Swing pair: the door swings become a sprout over a shared body
{
	const k = 1.2, g = G(k, center(k), H - 700 * k);
	L.push({ id: "l-sprout", w: W, h: H, bg: C.dk, items: [
		{ s: "a", d: g.wedge(250, 400, 300, 0, 90), fill: C.md },
		{ s: "b", d: g.wedge(550, 400, 300, 270, 360), fill: C.lt },
		{ o: ["a", "b"], fill: C.cream },
		{ s: "bar", d: g.poly([[100, 400], [700, 400], [600, 475], [600, 700], [200, 700], [200, 475]]), fill: C.gr },
		copy(m, m, C.cream, 52),
	] });
}

L.forEach((d, i) => (d.at = grid(i)));
const r = await publish("wg-intersect-layouts", L);
console.log(r.content[0].text.slice(0, 80));
