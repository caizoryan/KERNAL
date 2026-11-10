import { C, G, logo, poly, rect } from "./geo.mjs";
import { publish, IMG, ASPECT } from "./publish.mjs";
import { call } from "./lp.mjs";

const W = 736, H = 922, m = 44;
const COPY = "You have a need\nWe have a door";
const copy = (x, y, fill, size = 52, extra = {}) => ({ text: COPY, x, y, width: 640, height: size * 2.6, fontSize: size, leading: size * 1.08, fill, ...extra });
const lockup = (x, y, fill, markW = 120) => [
	{ s: "logo", d: logo(x, y, markW), fill },
	{ text: COPY, x: x + markW + 14, y: y + markW * 0.27, width: 420, height: markW * 0.6, fontSize: markW * 0.2, leading: markW * 0.225, fill, id: "lock" },
];
// An image placed so its point (fx, fy) — fractions of width/height — lands on (x, y).
const place = (name, x, y, width, fx, fy, extra = {}) => ({
	img: IMG[name], width, x: x - fx * width, y: y - fy * width * ASPECT[name], ...extra,
});
const FACE = { room: [0.66, 0.34], hugMan: [0.47, 0.38], hugKid: [0.68, 0.32], hugMid: [0.575, 0.35], grassL: [0.29, 0.55], grassR: [0.66, 0.2] };
const D = [];

// --- Cards (after the "Creative Lives" reference): a photo cut by one shape -------------------
const CW = 480, CH = 640;
{
	// Person: her face in the head
	const k = 0.85, oy = 520 - 625 * k, g = G(k, CW / 2 - 400 * k, oy);
	const hy = oy + 250 * k;
	D.push({ id: "k-card-person", w: CW, h: CH, bg: C.lt, items: [
		{ s: "p", d: g.person(400, 325), draw: false },
		place("room", CW / 2, hy, 980, ...FACE.room, { clip: ["p"] }),
		...lockup(32, 560, C.dk, 110),
	] });
}
{
	// House: the two of them on the grass inside a house
	const k = 1.2, g = G(k, CW / 2 - 400 * k, 40 - 325 * k + 20);
	D.push({ id: "k-card-house", w: CW, h: CH, bg: C.md, items: [
		{ s: "h", d: g.house(400, 325), draw: false },
		place("grass", CW / 2 - 10, 190, 760, ...FACE.grassR, { clip: ["h"] }),
		...lockup(32, 560, C.dk, 110),
	] });
}
{
	// Heart: the hug inside a heart
	const k = 1.1, g = G(k, CW / 2 - 400 * k, 60);
	D.push({ id: "k-card-heart", w: CW, h: CH, bg: C.cream, items: [
		{ s: "t", d: g.heart(400, 0), draw: false },
		place("hug", CW / 2, 60 + 100 * k, 760, ...FACE.hugMid, { clip: ["t"] }),
		...lockup(32, 560, C.dk, 110),
	] });
}
{
	// Third person: the photo only where two people overlap
	const k = 1.0, g = G(k, CW / 2 - 400 * k, -95);
	D.push({ id: "k-card-third", w: CW, h: CH, bg: C.dk, items: [
		{ s: "a", d: g.person(350, 325), fill: C.md },
		{ s: "b", d: g.person(450, 325), fill: C.lt },
		{ o: ["a", "b"], fill: C.cream, id: "ov" },
		place("room", CW / 2, -95 + 250 * k, 1000, ...FACE.room, { clip: ["ov"] }),
		...lockup(32, 560, C.cream, 110),
	] });
}

// --- Posters ---------------------------------------------------------------------------
{
	// Union window: both people hold the photo; their overlap is tinted, outlines drawn on top
	const k = 1.55, g = G(k, W / 2 - 400 * k, H + 30 - 625 * k);
	D.push({ id: "k-outline", w: W, h: H, bg: C.dk, items: [
		{ s: "a", d: g.person(350, 325), draw: false },
		{ s: "b", d: g.person(450, 325), draw: false },
		place("hug", W / 2, 360, 1250, ...FACE.hugMid, { clip: ["a", "b"] }),
		{ o: ["a", "b"], fill: "rgba(93,176,36,0.55)", id: "ov" },
		{ s: "la", d: g.person(350, 325), fill: null, stroke: C.cream, strokeWeight: 6 },
		{ s: "lb", d: g.person(450, 325), fill: null, stroke: C.cream, strokeWeight: 6 },
		copy(m, m, C.cream, 56),
	] });
}
{
	// Person standing in a full-bleed photo; the house in its torso holds the copy
	const k = 1.15, ox = W / 2 - 400 * k, oy = H + 10 - 625 * k, g = G(k, ox, oy);
	D.push({ id: "k-panel", w: W, h: H, bg: C.dk, items: [
		place("grass", W / 2, H / 2, 1400, 0.5, 0.5),
		{ s: "p", d: g.person(400, 325), fill: C.dk },
		{ s: "h", d: g.house(400, 325), fill: C.cream },
		{ text: "You have\na need\nWe have\na door", x: ox + 300 * k + 24, y: oy + 425 * k, width: 200 * k - 40, height: 200, fontSize: 34, leading: 37, fill: C.dk },
	] });
}
{
	// Nest: photo in the big person, the smaller two solid
	const k = W / 800, g = G(k, 0, 200);
	D.push({ id: "k-nest", w: W, h: H, bg: C.paper, items: [
		{ s: "a", d: g.person(400, 300, 2), draw: false },
		place("hug", W / 2, 200 + 150 * k, 1500, ...FACE.hugMid, { clip: ["a"] }),
		{ s: "b", d: g.person(400, 525, 1), fill: C.lt },
		{ s: "c", d: g.person(400, 637.5, 0.5), fill: C.cream },
		...lockup(m, m, C.dk, 120),
	] });
}
{
	// Heads: each head a different photo, overlaps solid
	const k = 1.1, g = G(k, W / 2 - 400 * k, 60);
	D.push({ id: "k-heads", w: W, h: H, bg: C.dk, items: [
		{ s: "a", d: g.circle(300, 325, 125), draw: false },
		{ s: "b", d: g.circle(500, 325, 125), draw: false },
		{ s: "c", d: g.circle(400, 225, 125), draw: false },
		place("room", W / 2 - 100 * k, 60 + 325 * k, 900, ...FACE.room, { clip: ["a"], id: "ia" }),
		place("hug", W / 2 + 100 * k, 60 + 325 * k, 700, ...FACE.hugKid, { clip: ["b"], id: "ib" }),
		place("grass", W / 2, 60 + 225 * k, 900, ...FACE.grassR, { clip: ["c"], id: "ic" }),
		{ o: ["a", "b", "c"], fill: C.md, id: "pairs" },
		{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
		{ o: ["ab", "c"], fill: C.cream, id: "tri" },
		{ s: "bar", d: g.poly([[0, 450], [800, 450], [600, 600], [600, 900], [200, 900], [200, 600]]), fill: C.cream },
		copy(W / 2, 60 + 640 * k, C.dk, 40, { width: 400, align: "center" }),
	] });
}
{
	// Doorway: photo shows through the door-shaped gap and the overlap
	const k = 1.5, g = G(k, W / 2 - 400 * k, H - 625 * k);
	const gap = g.poly([[350, 400], [400, 362.5], [450, 400], [450, 625], [350, 625]]);
	D.push({ id: "k-doorway", w: W, h: H, bg: C.lt, items: [
		{ s: "a", d: g.person(250, 325), fill: C.dk },
		{ s: "b", d: g.person(550, 325), fill: C.gr },
		{ o: ["a", "b"], fill: C.cream, id: "ov" },
		{ s: "gap", d: gap, draw: false },
		place("room", W / 2, H - 330, 900, ...FACE.room, { clip: ["gap"] }),
		copy(m, m, C.dk, 56),
	] });
}
{
	// Lattice window: the photo through a field of people, overlaps solid
	const items = [], ids = [];
	let n = 0;
	for (let row = 0; row < 4; row++)
		for (let col = -1; col < 8; col++) {
			const id = `p${n++}`;
			ids.push(id);
			items.push({ s: id, d: G(1).person(col * 120 + (row % 2) * 60 + 40, 70 + row * 180, 0.6), draw: false });
		}
	items.push(place("grass", W / 2, 360, 1250, 0.5, 0.45, { clip: ids }));
	items.push({ o: ids, fill: C.dk });
	items.push({ s: "panel", d: rect(0, 690, W, H - 690), fill: C.dk });
	items.push(...lockup(m, 760, C.cream, 150));
	D.push({ id: "k-lattice", w: W, h: H, bg: C.md, items });
}
{
	// Arches as frames: one photo per arch, overlaps solid
	const k = 1.2, g = G(k, W / 2 - 400 * k, 922 - 725 * 1.2 + 20);
	D.push({ id: "k-arches", w: W, h: H, bg: C.lt, items: [
		{ s: "a", d: g.arch(150, 200, 300, 450), draw: false },
		{ s: "b", d: g.arch(275, 125, 300, 450), draw: false },
		{ s: "c", d: g.arch(350, 275, 300, 450), draw: false },
		place("hug", W / 2 - 40, 430, 800, ...FACE.hugMid, { clip: ["a", "b", "c"] }),
		{ o: ["a", "b", "c"], fill: "rgba(15,74,49,0.6)", id: "pairs" },
		{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
		{ o: ["ab", "c"], fill: C.cream, id: "tri" },
		copy(m, m, C.dk, 52),
	] });
}

const grid = (i) => (i < 4 ? [i * 760, 0] : [((i - 4) % 4) * 1050, 1400 + Math.floor((i - 4) / 4) * 1700]);
D.forEach((d, i) => (d.at = grid(i)));
// clear the image test
const doc = JSON.parse((await call("get_document", { document: "wg-intersect-masks" })).content[0].text);
const junk = ["imgtest", "img0", "img1", "img2"].filter((k) => doc.nodes[k]);
if (junk.length) {
	const ops = Object.entries(doc.edges).filter(([, e]) => junk.includes(e.from.node) || junk.includes(e.to.node)).map(([k]) => ({ type: "remove", path: ["edges", k] }));
	ops.push(...junk.map((k) => ({ type: "remove", path: ["nodes", k] })));
	await call("apply_transaction", { document: "wg-intersect-masks", name: "remove image test", operations: ops });
}
const r = await publish("wg-intersect-masks", D);
console.log(r.content[0].text.slice(0, 80));
