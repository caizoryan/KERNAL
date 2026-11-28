// Types a string out: `text` is the first `progress` (0–1) of `text`, character by character, so
// animating `progress` from 0 to 1 types it in (and back to 0 deletes it). Spaces and newlines are
// characters too, so they take their turn. `cursor` (say "|" or "_") is put after what is typed
// while typing (not before the first character or after the last); empty, there is none. `count`
// is how many characters are typed. Wire `text` into a text node's `text`.
//
// `irregularity` (0–1) types it like a person: at 0 every character takes the same share of
// `progress`; above it each takes a share drawn at random (from 0.1 to 1.9 times as long at 1), and
// a word waits a beat before it starts, as if the typist were finding the next keys. Still all typed
// at 1 and none at 0, so only the rhythm between changes. `seed` picks another rhythm.

export const id = "typewriter";
export const icon = "./typewriter.svg";

export const schema = {
	text: { kind: "string", default: "Happy holidays", multiline: true },
	progress: { kind: "number", default: 1, min: 0, max: 1, step: 0.01 },
	cursor: { kind: "string", default: "" },
	irregularity: { kind: "number", default: 0, min: 0, max: 1, step: 0.01 },
	seed: { kind: "number", default: 1, step: 1 },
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
};

export function transform(inputs, data = {}) {
	const p = { ...data, ...inputs };
	const characters = [...String(p.text ?? "")]; // by code point, so an emoji is typed whole
	const progress = Math.min(1, Math.max(0, Number(p.progress) || 0));
	const ends = finishes(characters, Math.min(1, Math.max(0, Number(p.irregularity) || 0)), Number(p.seed) || 0);
	let count = 0;
	while (count < characters.length && progress >= ends[count] - 1e-9) count++;
	const typing = count > 0 && count < characters.length;
	return { text: characters.slice(0, count).join("") + (typing && p.cursor ? p.cursor : ""), count };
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
