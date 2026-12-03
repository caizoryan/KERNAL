// Core typewriter renders typography or supplies text to the graph.
// Types a string out: `text` is the first `progress` (0–1) of `text`, character by character, so
// animating `progress` from 0 to 1 types it in (and back to 0 deletes it). Spaces and newlines are
// characters too, so they take their turn. `cursor` (say "|" or "_") is put after what is typed
// while typing (not before the first character or after the last); empty, there is none. `count`
// is how many characters are typed. Wire `text` into a text node's `text`.
//
// `typed` is the same count with how far the next character is through its turn as a fraction
// (3.4: three typed, the fourth 40% along), so something downstream can bring a character in
// gradually (path-text's `typed` and `fade`). `appear` says when a character joins `text`: "typed"
// once its turn is over (as `count` counts), "typing" as soon as its turn starts, so it is there
// to fade in while it is being typed.
//
// `irregularity` (0–1) types it like a person: at 0 every character takes the same share of
// `progress`; above it each takes a share drawn at random (from 0.1 to 1.9 times as long at 1), and
// a word waits a beat before it starts, as if the typist were finding the next keys. Still all typed
// at 1 and none at 0, so only the rhythm between changes. `seed` picks another rhythm.

export const icon = "./typewriter.svg";

export const schema = {
	text: { kind: "string", default: "Happy holidays", multiline: true },
	progress: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	cursor: { kind: "string", default: "" },
	irregularity: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	seed: { kind: "number", default: 1, step: 1 },
	appear: { kind: "choice", options: ["typed", "typing"], default: "typed" },
};

export const inputs = {
	text: { kind: "string" },
	progress: { kind: "number" },
	cursor: { kind: "string" },
	irregularity: { kind: "number" },
	seed: { kind: "number" },
};

export const outputs = {
	text: { kind: "string" },
	count: { kind: "number" },
	typed: { kind: "number" },
};

function draw(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const characters = [...String(p.text ?? "")]; // by code point, so an emoji is typed whole
	const progress = Math.min(1, Math.max(0, Number(p.progress) || 0));
	const ends = finishes(characters, Math.min(1, Math.max(0, Number(p.irregularity) || 0)), Number(p.seed) || 0);
	let count = 0;
	while (count < characters.length && progress >= ends[count] - 1e-9) count++;
	// How far the next character is through its turn, which runs from the previous one's end to its own.
	const start = count > 0 ? ends[count - 1] : 0;
	const fraction = count < characters.length ? Math.min(1, Math.max(0, (progress - start) / ((ends[count] - start) || 1))) : 0;
	const typed = count + fraction;
	const shown = p.appear === "typing" && fraction > 0 ? count + 1 : count;
	const typing = shown > 0 && shown < characters.length;
	return { text: characters.slice(0, shown).join("") + (typing && p.cursor ? p.cursor : ""), count, typed };
}

// The `progress` at which each character has been typed, rising to 1 at the last.
function finishes(characters, irregularity, seed) {
	const weights = characters.map((character, i) => {
		const jitter = 1 + irregularity * 0.9 * (2 * random(seed, i) - 1);
		// A word's first letter waits: the pause before reaching for it.
		const startsWord = i > 0 && /\s/.test(characters[i - 1]) && !/\s/.test(character);
		return jitter + (startsWord ? irregularity * (1 + 2 * random(seed + 7919, i)) : 0);
	});
	const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
	let sum = 0;
	return weights.map((weight) => (sum += weight) / total);
}

// A repeatable number in [0, 1) for character `i` of rhythm `seed`.
function random(seed, i) {
	let h = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
	h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const transform = (inputs, data, context) => draw({ ...data, ...inputs }, data, context);
