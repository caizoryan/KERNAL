import { C, body, head, person, house, wings, heart, door, roof, vee, circle, poly, rect } from "./geo.mjs";
import { publish } from "./publish.mjs";

const T = 800; // tile size
const grid = (i, cols = 5, x0 = 3600, y0 = 0) => [x0 + (i % cols) * 1100, y0 + Math.floor(i / cols) * 1500];

// --- Row 1: the cleaned primitives -------------------------------------------------------
const sys = [];
// Person
sys.push({ id: "sys-person", w: T, h: T, bg: C.paper, items: [{ s: "p", d: person(400, 325), fill: C.dk }] });
// House inside person: wings + head dark, house pale, door dark
sys.push({
	id: "sys-home", w: T, h: T, bg: C.paper, items: [
		{ s: "w", d: wings(400, 325) + head(400, 325), fill: C.dk },
		{ s: "h", d: house(400, 325), fill: C.pale },
		{ s: "d", d: door(400, 625), fill: C.dk },
	],
});
// Heart
sys.push({ id: "sys-heart", w: T, h: T, bg: C.paper, items: [{ s: "h", d: heart(400, 287.5), fill: C.md }] });
// Logo, cleaned: two people, bars meeting, a door between
sys.push({
	id: "sys-logo", w: T, h: T, bg: C.dk, items: [
		{ s: "p", d: person(200, 325) + person(600, 325) + door(400, 625), fill: C.cream },
	],
});
// Heart between two people (the "W"), cleaned
sys.push({
	id: "sys-w", w: T, h: T, bg: C.paper, items: [
		{ s: "p", d: person(200, 325) + person(600, 325), fill: C.dk },
		{ s: "h1", d: house(200, 325), fill: C.sand },
		{ s: "h2", d: house(600, 325), fill: C.sand },
		{ s: "d", d: door(150, 625), fill: "#6b553d" },
		{ s: "ht", d: heart(500, 325), fill: C.pink },
	],
});

// --- Row 2: the intersection treatment, same shapes ---------------------------------------
// Two hearts overlapping (the double W): the overlap takes its own colour
sys.push({
	id: "sys-w2", w: T, h: T, bg: C.paper, items: [
		{ s: "p", d: person(200, 325) + person(600, 325), fill: C.dk },
		{ s: "h1", d: house(200, 325), fill: C.sand },
		{ s: "h2", d: house(600, 325), fill: C.sand },
		{ s: "a", d: heart(300, 325), fill: C.pink },
		{ s: "b", d: heart(500, 325), fill: C.pink },
		{ o: ["a", "b"], fill: "#c8404a" },
	],
});
// Two people half an arm apart: their overlap is a third, smaller person
sys.push({
	id: "sys-third", w: T, h: T, bg: C.paper, items: [
		{ s: "a", d: person(350, 325), fill: C.gr },
		{ s: "b", d: person(450, 325), fill: C.lt },
		{ o: ["a", "b"], fill: C.dk },
	],
});
// Two people an arm apart: the overlap is the notch, the heart's tip
sys.push({
	id: "sys-touch", w: T, h: T, bg: C.paper, items: [
		{ s: "a", d: person(300, 325), fill: C.dk },
		{ s: "b", d: person(500, 325), fill: C.md },
		{ o: ["a", "b"], fill: C.cream },
		{ s: "d", d: door(400, 625), fill: C.cream },
	],
});
// Person over heart
sys.push({
	id: "sys-holds", w: T, h: T, bg: C.paper, items: [
		{ s: "h", d: heart(400, 400), fill: C.lt },
		{ s: "p", d: person(400, 325), fill: C.dk },
		{ o: ["h", "p"], fill: C.md },
	],
});
// Arrival: a small person and a big one, a house in the gap between them, flush with both
const big = 1.5;
sys.push({
	id: "sys-arrival", w: 1050, h: T, bg: C.paper, items: [
		{ s: "s", d: person(250, 400), fill: C.dk },
		{ s: "b", d: person(700, 250, big), fill: C.dk },
		{ s: "h", d: house(450, 400), fill: C.pale },
		{ s: "d", d: door(450, 700), fill: C.dk },
	],
});

sys.forEach((d, i) => (d.at = grid(i)));
const r = await publish("speech-bubbles", sys);
console.log(r.content[0].text.slice(0, 120));
