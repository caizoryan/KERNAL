// Third-person + doorway: the two strongest intersection marks pushed into a family.
import { C, Gx, rect, poly } from "./geo.mjs";
import { publish, IMG, ASPECT } from "./publish.mjs";

const DOC = "wg-third-doorway";
const COPY = "You have a need\nWe have a door";
const FACE = { room: [0.66, 0.34], hugMid: [0.575, 0.35], hugKid: [0.68, 0.32], hugMan: [0.47, 0.38], grassR: [0.66, 0.2], grassL: [0.29, 0.55] };
const place = (name, x, y, width, fx, fy, extra = {}) => ({ img: IMG[name], width, x: x - fx * width, y: y - fy * width * ASPECT[name], ...extra });
const copy = (x, y, fill, size = 52, extra = {}) => ({ text: COPY, x, y, width: 700, height: size * 2.6, fontSize: size, leading: size * 1.08, fill, ...extra });

// Colourways: a, b = the two people; ov = their overlap; door = the gap between.
const CW = {
	forest: { bg: C.dk, a: C.md, b: C.lt, ov: C.cream, door: C.cream, ink: C.cream },
	paper: { bg: C.paper, a: C.dk, b: C.gr, ov: C.cream, door: C.lt, ink: C.dk },
	lime: { bg: C.lt, a: C.dk, b: C.gr, ov: C.cream, door: C.paper, ink: C.dk },
	green: { bg: C.gr, a: C.dk, b: C.md, ov: C.cream, door: C.lt, ink: C.cream },
	cream: { bg: C.cream, a: C.gr, b: C.md, ov: C.dk, door: C.dk, ink: C.dk },
	olive: { bg: C.ol, a: C.cream, b: C.lt, ov: C.dk, door: C.dk, ink: C.cream },
};

// The two marks in mark units (800 wide). Third: people at 350/450. Doorway: 250/550.
const third = (g, c, ids = ["a", "b"], by = 325) => [
	{ s: ids[0], d: g.person(350, by), fill: c.a },
	{ s: ids[1], d: g.person(450, by), fill: c.b },
	{ o: ids, fill: c.ov, id: `${ids[0]}${ids[1]}` },
];
const doorway = (g, c, cx = 400, by = 325, ids = ["a", "b"]) => [
	{ s: ids[0], d: g.person(cx - 150, by), fill: c.a },
	{ s: ids[1], d: g.person(cx + 150, by), fill: c.b },
	{ o: ids, fill: c.ov, id: `${ids[0]}${ids[1]}` },
	{ s: `${ids[0]}door`, d: g.gap(cx, by), fill: c.door },
];

const F = [];
const row = (y, frames, step) => frames.forEach((f, i) => (f.at = [i * step, y]));

// --- Row 1: marks -------------------------------------------------------------------------
const marks = [];
{
	// Family door: a third person on the left, a door on the right
	const g = Gx(1, 0, 0), c = CW.paper;
	marks.push({ id: "td-familydoor", w: 800, h: 800, bg: c.bg, items: [
		{ s: "a", d: g.person(200, 325), fill: c.a },
		{ s: "b", d: g.person(300, 325), fill: C.md },
		{ s: "c", d: g.person(600, 325), fill: c.b },
		{ o: ["a", "b"], fill: c.ov, id: "ab" },
		{ o: ["b", "c"], fill: c.ov, id: "bc" },
		{ s: "door", d: g.gap(450, 325), fill: c.bg },
	] });
}
{
	// Third inside a doorway: the door's two people each have a child-overlap
	const g = Gx(0.8, 80, 60), c = CW.forest;
	marks.push({ id: "td-room-for-two", w: 800, h: 800, bg: c.bg, items: [
		{ s: "a", d: g.person(150, 325), fill: c.a },
		{ s: "b", d: g.person(250, 325), fill: c.b },
		{ s: "c", d: g.person(550, 325), fill: c.a },
		{ s: "d", d: g.person(650, 325), fill: c.b },
		{ o: ["a", "b"], fill: c.ov, id: "ab" },
		{ o: ["c", "d"], fill: c.ov, id: "cd" },
		{ o: ["b", "c"], fill: C.dk, id: "bc" },
		{ s: "door", d: g.gap(400, 325), fill: C.cream },
	] });
}
{
	// Street: a row of people 300 apart, a lit door between every pair (the logo, repeated)
	const g = Gx(0.55, 0, 0), items = [], ids = [];
	for (let r = 0; r < 3; r++)
		for (let i = -1; i < 6; i++) {
			const cx = i * 300 + (r % 2) * 150, by = 290 + r * 470, id = `p${r}${i + 1}`;
			ids.push(id);
			items.push({ s: id, d: g.person(cx, by), fill: (i + r) % 2 ? C.gr : C.dk });
			items.push({ s: `${id}d`, d: g.gap(cx + 150, by), fill: C.lt });
		}
	items.push({ o: ids, fill: C.cream, id: "ov" });
	marks.push({ id: "td-street", w: 800, h: 800, bg: C.paper, items });
}
{
	// Third, stacked: each row overlaps the next by a head, so heads sit in torsos
	const g = Gx(0.55, 0, 0), items = [], ids = [];
	for (let r = 0; r < 4; r++)
		for (let i = -1; i < 9; i++) {
			const cx = i * 200 + (r % 2) * 100, by = 230 + r * 375, id = `p${r}${i + 1}`;
			ids.push(id);
			items.push({ s: id, d: g.person(cx, by), fill: i % 2 ? C.md : C.lt });
		}
	items.push({ o: ids, fill: C.dk, id: "ov" });
	marks.push({ id: "td-crowd", w: 800, h: 800, bg: C.dk, items });
}
{
	// Doorway, door ajar: the gap holds an open door leaf (a parallelogram on the 3:4 grid)
	const g = Gx(1, 0, 0), c = CW.paper;
	marks.push({ id: "td-ajar", w: 800, h: 800, bg: c.bg, items: [
		...doorway(g, { ...c, door: C.cream }),
		{ s: "leaf", d: g.poly([[350, 400], [385, 373.75], [385, 625], [350, 625]]), fill: C.lt },
	] });
}
row(0, marks, 1100);
F.push(...marks);

// --- Row 2: colourways of both marks --------------------------------------------------------
const ways = [];
for (const name of ["forest", "paper", "lime", "green", "cream", "olive"]) {
	const c = CW[name];
	ways.push({ id: `td-cw-third-${name}`, w: 600, h: 600, bg: c.bg, items: third(Gx(0.75, 0, 0 + 30), c) });
	ways.push({ id: `td-cw-door-${name}`, w: 600, h: 600, bg: c.bg, items: doorway(Gx(0.75, 0, 30), c) });
}
ways.forEach((f, i) => (f.at = [(i % 6) * 800, 1700 + Math.floor(i / 6) * 1100]));
F.push(...ways);

// --- Row 3: logo candidates -----------------------------------------------------------------
// Single colour: the overlap is knocked out in the ground colour, the door is the ground.
const lock = [];
const knock = (g, fg, bg, kind) =>
	kind === "door"
		? [{ s: "a", d: g.person(250, 325), fill: fg }, { s: "b", d: g.person(550, 325), fill: fg }, { o: ["a", "b"], fill: bg, id: "ab" }]
		: [{ s: "a", d: g.person(350, 325), fill: fg }, { s: "b", d: g.person(450, 325), fill: fg }, { o: ["a", "b"], fill: bg, id: "ab" }];
for (const [kind, fg, bg] of [["door", C.dk, C.paper], ["door", C.cream, C.gr], ["third", C.dk, C.lt], ["third", C.cream, C.dk]]) {
	const k = 0.42;
	// mark spans units 100..700 (door) / 150..650 (third); place its left edge at 70
	const left = kind === "door" ? 50 : 150, g = Gx(k, 70 - left * k, 250 - 400 * k);
	lock.push({ id: `td-lock-${kind}-${lock.length}`, w: 900, h: 500, bg, items: [
		...knock(g, fg, bg, kind),
		{ text: COPY, x: 70 + (kind === "door" ? 700 : 500) * k + 24, y: 250 - 52, width: 480, height: 140, fontSize: 46, leading: 50, fill: fg, id: "copy" },
	] });
}
// Stacked versions, two colours
lock.push({ id: "td-lock-stack-door", w: 600, h: 700, bg: C.paper, items: [
	...doorway(Gx(0.6, 300 - 400 * 0.6, 60), CW.paper),
	{ text: COPY, x: 300, y: 470, width: 500, height: 140, fontSize: 44, leading: 48, fill: C.dk, align: "center", id: "copy" },
] });
lock.push({ id: "td-lock-stack-third", w: 600, h: 700, bg: C.dk, items: [
	...third(Gx(0.6, 300 - 400 * 0.6, 60), CW.forest),
	{ text: COPY, x: 300, y: 470, width: 500, height: 140, fontSize: 44, leading: 48, fill: C.cream, align: "center", id: "copy" },
] });
lock.forEach((f, i) => (f.at = [i * 1150, 4100]));
F.push(...lock);

// --- Row 4: poster series ---------------------------------------------------------------------
const W = 736, H = 922, m = 44;
const posters = [];
{
	// Door as a portrait window
	const k = 3, g = Gx(k, W / 2 - 400 * k, 300 - 362.5 * k);
	posters.push({ id: "td-p-window", w: W, h: H, bg: C.paper, items: [
		{ s: "a", d: g.person(250, 325), fill: C.dk },
		{ s: "b", d: g.person(550, 325), fill: C.gr },
		{ o: ["a", "b"], fill: C.cream, id: "ab" },
		{ s: "door", d: g.gap(400, 325), draw: false },
		place("room", W / 2, 480, 1150, ...FACE.room, { clip: ["door"] }),
		copy(W / 2, 46, C.dk, 40, { align: "center", width: 420 }),
	] });
}
{
	// The third person as the photo
	const k = 2.6, g = Gx(k, W / 2 - 400 * k, 120 - 175 * k);
	posters.push({ id: "td-p-third", w: W, h: H, bg: C.dk, items: [
		{ s: "a", d: g.person(350, 325), fill: C.md },
		{ s: "b", d: g.person(450, 325), fill: C.lt },
		{ o: ["a", "b"], fill: C.cream, id: "ab" },
		place("room", W / 2, 300, 1450, ...FACE.room, { clip: ["ab"] }),
		{ text: "You have\na need", x: m, y: 760, width: 200, height: 140, fontSize: 40, leading: 43, fill: C.dk },
		{ text: "We have\na door", x: W - m - 170, y: 760, width: 200, height: 140, fontSize: 40, leading: 43, fill: C.dk, id: "t2" },
	] });
}
{
	// Street pattern with one door opened onto a photo
	const g = Gx(0.6, 0, 0), items = [{ s: "ground", d: rect(0, 0, W, H), fill: C.paper }], ids = [];
	for (let r = 0; r < 3; r++)
		for (let i = -1; i < 5; i++) {
			const cx = i * 300 + (r % 2) * 150 + 70, by = 260 + r * 470, id = `p${r}${i + 1}`;
			ids.push(id);
			items.push({ s: id, d: g.person(cx, by), fill: (i + r) % 2 ? C.gr : C.dk });
			items.push({ s: `${id}d`, d: g.gap(cx + 150, by), fill: C.lt, draw: !(r === 1 && i === 1) });
		}
	items.push({ o: ids, fill: C.cream, id: "ov" });
	items.push(place("room", 0.6 * (300 + 150 + 70 + 150), 0.6 * (730 + 120), 420, ...FACE.room, { clip: ["p12d"] }));
	items.push({ s: "panel", d: rect(0, 700, W, H - 700), fill: C.dk });
	items.push(copy(m, 740, C.cream, 52));
	posters.push({ id: "td-p-street", w: W, h: H, bg: C.paper, items });
}
{
	// Family door, lime
	const k = 0.92, g = Gx(k, 0, H - 625 * k);
	posters.push({ id: "td-p-familydoor", w: W, h: H, bg: C.lt, items: [
		{ s: "a", d: g.person(200, 325), fill: C.dk },
		{ s: "b", d: g.person(300, 325), fill: C.gr },
		{ s: "c", d: g.person(600, 325), fill: C.dk },
		{ o: ["a", "b"], fill: C.cream, id: "ab" },
		{ o: ["b", "c"], fill: C.cream, id: "bc" },
		{ s: "door", d: g.gap(450, 325), fill: C.paper },
		copy(m, m, C.dk, 56),
	] });
}
{
	// Two lines, two people: each line of copy sits in its own colour, the overlap holds the door
	const k = 1.9, g = Gx(k, W / 2 - 400 * k, H + 200 - 625 * k);
	posters.push({ id: "td-p-split", w: W, h: H, bg: C.cream, items: [
		...doorway(g, { a: C.dk, b: C.gr, ov: C.lt, door: C.lt }),
		{ text: "You have\na need", x: m, y: m, width: 300, height: 140, fontSize: 56, leading: 60, fill: C.dk },
		{ text: "We have\na door", x: W / 2 + 60, y: m, width: 300, height: 140, fontSize: 56, leading: 60, fill: C.gr, id: "t2" },
	] });
}
posters.forEach((f, i) => (f.at = [i * 1050, 5300]));
F.push(...posters);

// --- Row 5: door-window cards and wide formats ----------------------------------------------
const cards = [];
const CWd = 480, CHd = 640;
[["room", FACE.room, C.dk, C.gr], ["hug", FACE.hugKid, C.gr, C.md], ["grass", FACE.grassR, C.ol, C.lt]].forEach(([img, face, a, b], i) => {
	const k = 2.2, g = Gx(k, CWd / 2 - 400 * k, 150 - 362.5 * k);
	cards.push({ id: `td-card-${img}`, w: CWd, h: CHd, bg: C.paper, items: [
		{ s: "a", d: g.person(250, 325), fill: a },
		{ s: "b", d: g.person(550, 325), fill: b },
		{ o: ["a", "b"], fill: C.cream, id: "ab" },
		{ s: "door", d: g.gap(400, 325), draw: false },
		place(img, CWd / 2, img === "grass" ? 300 : 290, { hug: 900, room: 1000, grass: 1150 }[img], ...face, { clip: ["door"] }),
		{ text: COPY, x: CWd / 2, y: 30, width: 300, height: 70, fontSize: 22, leading: 24, fill: C.dk, align: "center" },
	] });
});
cards.forEach((f, i) => (f.at = [i * 640, 6900]));
F.push(...cards);

{
	// Billboard 1600 × 900: copy left; on the right the doorway, cropped, its door a photo
	const BW = 1600, BH = 900, k = 2.6, c = 1250, g = Gx(k, c - 400 * k, BH - 625 * k);
	F.push({ id: "td-billboard", w: BW, h: BH, bg: C.dk, at: [2000, 6900], items: [
		{ s: "a", d: g.person(250, 325), fill: C.md },
		{ s: "b", d: g.person(550, 325), fill: C.lt },
		{ o: ["a", "b"], fill: C.cream, id: "ab" },
		{ s: "door", d: g.gap(400, 325), draw: false },
		place("hug", c, 420, 1000, ...FACE.hugMid, { clip: ["door"] }),
		{ text: COPY, x: 80, y: 560, width: 520, height: 180, fontSize: 64, leading: 70, fill: C.cream },
	] });
}
{
	// Square social 1080: third person holding the photo
	const S = 1080, k = 2.3, g = Gx(k, S / 2 - 400 * k, 170 - 175 * k);
	F.push({ id: "td-square", w: S, h: S, bg: C.cream, at: [3800, 6900], items: [
		{ s: "a", d: g.person(350, 325), fill: C.gr },
		{ s: "b", d: g.person(450, 325), fill: C.md },
		{ o: ["a", "b"], fill: C.dk, id: "ab" },
		place("hug", S / 2, 330, 1500, ...FACE.hugKid, { clip: ["ab"] }),
		copy(S / 2, 50, C.dk, 44, { align: "center", width: 500 }),
	] });
}

const r = await publish(DOC, F);
console.log(r.content[0].text.slice(0, 60));
export const IDS = F.map((f) => f.id);
console.log(IDS.join(" "));
