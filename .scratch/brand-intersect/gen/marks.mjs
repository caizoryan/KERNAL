import { C, body, head, person, house, wings, heart, door, roof, vee, circle, poly, rect, arch, wedge } from "./geo.mjs";
import { publish } from "./publish.mjs";

const T = 800;
const grid = (i, cols = 4) => [(i % cols) * 1100, Math.floor(i / cols) * 1600];
const M = [];

// 1. Third person, forest ground
M.push({ id: "m-third-dark", w: T, h: T, bg: C.dk, items: [
	{ s: "a", d: person(350, 325), fill: C.md },
	{ s: "b", d: person(450, 325), fill: C.lt },
	{ o: ["a", "b"], fill: C.cream },
] });
// 2. Family of three, each half an arm apart; pairs and the triple each take their own tone
M.push({ id: "m-family", w: T, h: T, bg: C.paper, items: [
	{ s: "a", d: person(300, 325), fill: C.lt },
	{ s: "b", d: person(400, 325), fill: C.md },
	{ s: "c", d: person(500, 325), fill: C.gr },
	{ o: ["a", "b", "c"], fill: C.ol, id: "pairs" },
	{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
	{ o: ["ab", "c"], fill: C.dk, id: "triple" },
] });
// 3. Nesting dolls: each person fits exactly inside the last one's body
M.push({ id: "m-nest", w: T, h: T, bg: C.paper, items: [
	{ s: "a", d: person(400, 300, 2), fill: C.dk },
	{ s: "b", d: person(400, 525, 1), fill: C.md },
	{ s: "c", d: person(400, 637.5, 0.5), fill: C.cream },
] });
// 4. House and heart sharing a roof line: the overlap is the roof
M.push({ id: "m-house-heart", w: T, h: T, bg: C.paper, items: [
	{ s: "h", d: house(300, 250), fill: C.dk },
	{ s: "t", d: heart(400, 250), fill: C.md },
	{ o: ["h", "t"], fill: C.cream },
] });
// 5. Person and house, house slid half an arm right
M.push({ id: "m-step-in", w: T, h: T, bg: C.lt, items: [
	{ s: "p", d: person(350, 325), fill: C.dk },
	{ s: "h", d: house(450, 325), fill: C.cream },
	{ o: ["p", "h"], fill: C.gr },
] });
// 6. Pattern: a lattice of people, every neighbour half an arm over, overlaps lit
{
	const items = [], ids = [];
	let n = 0;
	for (let row = 0; row < 3; row++)
		for (let col = -1; col < 6; col++) {
			const cx = col * 150 + (row % 2) * 75, by = 150 + row * 300;
			const id = `p${n++}`;
			ids.push(id);
			items.push({ s: id, d: person(cx, by, 0.5 * 1.5), fill: (col + row) % 2 ? C.md : C.gr });
		}
	items.push({ o: ids, fill: C.dk });
	M.push({ id: "m-lattice", w: T, h: T, bg: C.paper, items });
}
// 7. Door swings (quarter circles) overlapping: "we have a door"
M.push({ id: "m-swing", w: T, h: T, bg: C.paper, items: [
	{ s: "a", d: wedge(250, 550, 350, 0, 90), fill: C.gr },
	{ s: "b", d: wedge(550, 550, 350, 270, 360), fill: C.lt },
	{ o: ["a", "b"], fill: C.dk },
] });
// 8. Arches overlapping (after the alt reference): three door arches stepping right
M.push({ id: "m-arches", w: T, h: T, bg: C.paper, items: [
	{ s: "a", d: arch(150, 200, 300, 450), fill: C.md },
	{ s: "b", d: arch(275, 125, 300, 450), fill: C.lt },
	{ s: "c", d: arch(350, 275, 300, 450), fill: C.gr },
	{ o: ["a", "b", "c"], fill: C.dk, id: "pairs" },
	{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
	{ o: ["ab", "c"], fill: C.cream, id: "tri" },
] });
// 9. Two people touching, the house between them, a heart hung from their armpits
M.push({ id: "m-embrace", w: T, h: T, bg: C.cream, items: [
	{ s: "a", d: person(200, 325), fill: C.dk },
	{ s: "b", d: person(600, 325), fill: C.dk },
	{ s: "h", d: house(400, 325), fill: C.paper },
	{ s: "t", d: heart(400, 400), fill: C.md },
	{ o: ["a", "t"], fill: C.gr, id: "oa" },
	{ o: ["b", "t"], fill: C.gr, id: "ob" },
	{ o: ["h", "t"], fill: C.lt, id: "oh" },
] });
// 10. Doorway: two people overlapping by 100 leave a door-wide house between their torsos
M.push({ id: "m-doorway", w: T, h: T, bg: C.paper, items: [
	{ s: "a", d: person(250, 325), fill: C.dk },
	{ s: "b", d: person(550, 325), fill: C.gr },
	{ o: ["a", "b"], fill: C.cream },
	{ s: "door", d: poly([[350, 400], [400, 362.5], [450, 400], [450, 625], [350, 625]]), fill: C.lt },
] });
// 11. Heads as a Venn: three heads, one shared bar
M.push({ id: "m-heads", w: T, h: T, bg: C.dk, items: [
	{ s: "a", d: circle(300, 325, 125), fill: C.gr },
	{ s: "b", d: circle(500, 325, 125), fill: C.md },
	{ s: "c", d: circle(400, 225, 125), fill: C.lt },
	{ o: ["a", "b", "c"], fill: C.ol, id: "pairs" },
	{ o: ["a", "b"], fill: C.dk, id: "ab", draw: false },
	{ o: ["ab", "c"], fill: C.cream, id: "tri" },
	{ s: "bar", d: poly([[100, 450], [700, 450], [550, 562.5], [550, 800], [250, 800], [250, 562.5]]), fill: C.cream },
] });
// 12. Door swings as heads: two quarter-circle heads overlap into a doorway over one bar
M.push({ id: "m-swing-pair", w: T, h: T, bg: C.dk, items: [
	{ s: "a", d: wedge(250, 400, 300, 0, 90), fill: C.md },
	{ s: "b", d: wedge(550, 400, 300, 270, 360), fill: C.lt },
	{ o: ["a", "b"], fill: C.cream },
	{ s: "bar", d: poly([[100, 400], [700, 400], [600, 475], [600, 700], [200, 700], [200, 475]]), fill: C.gr },
] });
M.forEach((d, i) => (d.at = grid(i)));
const r = await publish("wg-intersect-marks", M);
console.log(r.content[0].text.slice(0, 100));
