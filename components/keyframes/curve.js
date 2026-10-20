// The maths of a keyframes track (DOM-free, so the Transform and the Display share it and it is
// tested in Node). A track is a list of keyframes `{ t, value, ease }`; `ease` is how the value
// travels from that key to the next one.

export const EASINGS = {
	linear: (u) => u,
	// Steps: the value stays until the next key arrives.
	hold: () => 0,
	"ease-in": (u) => u * u * u,
	"ease-out": (u) => 1 - (1 - u) ** 3,
	"ease-in-out": (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
};

export const AFTER = ["hold", "loop", "pingpong"];

// Tracks as another node may send them: a list of `{ name, keys }`, or an object of keys by track
// name (`{ pitch: [{ t, value }], size: [...] }`). Anything else is no tracks.
export function tracksFrom(value) {
	if (Array.isArray(value)) return value.filter((track) => track && typeof track === "object" && !Array.isArray(track));
	if (value && typeof value === "object") return Object.entries(value).map(([name, keys]) => ({ name, keys: Array.isArray(keys) ? keys : [] }));
	return [];
}

const usable = (key) => key && Number.isFinite(key.t) && Number.isFinite(key.value);

// The keys in time order, with the keys that cannot be read left out. Two keys at one time keep
// only the later one in the list as stored, so a key added on top of another replaces it.
export function sortedKeys(keys = []) {
	const ordered = keys
		.map((key, index) => ({ key, index }))
		.filter(({ key }) => usable(key))
		.sort((a, b) => a.key.t - b.key.t || a.index - b.index)
		.map(({ key }) => key);
	return ordered.filter((key, i) => ordered[i + 1]?.t !== key.t);
}

// Where `t` falls on the timeline once `after` has folded the time that runs past `duration`: a
// loop starts again from 0, a pingpong runs back and forth, and a hold leaves time as it is (the
// last key's value stays). Times up to `duration` are never moved, so a key on the end still shows.
export function wrapTime(t, { duration = 1, after = "hold" } = {}) {
	if (!(duration > 0) || !(t > duration)) return t;
	if (after === "loop") return t % duration;
	if (after === "pingpong") {
		const phase = t % (2 * duration);
		return phase <= duration ? phase : 2 * duration - phase;
	}
	return t;
}

// The track's value at time `t`, or undefined when it has no keys. Before the first key it holds
// the first value; between two keys it eases by the earlier key's `ease` (linear when unset or
// unknown); after the last it follows `after` (see wrapTime).
export function valueAt(keys, t, { duration, after } = {}) {
	const sorted = sortedKeys(keys);
	if (sorted.length === 0) return undefined;
	const time = wrapTime(t, { duration, after });
	if (!(time > sorted[0].t)) return sorted[0].value;
	let i = sorted.length - 1;
	while (sorted[i].t > time) i--;
	const from = sorted[i];
	const to = sorted[i + 1];
	if (!to) return from.value;
	const ease = EASINGS[from.ease] ?? EASINGS.linear;
	return from.value + (to.value - from.value) * ease((time - from.t) / (to.t - from.t));
}

// The value range a curve is drawn over: the track's lowest and highest key values with 10%
// padding, and a flat track spans its value ± 1.
export function fitRange(keys = []) {
	const values = keys.filter(usable).map((key) => key.value);
	if (values.length === 0) return { lo: -1, hi: 1 };
	const [low, high] = [Math.min(...values), Math.max(...values)];
	if (low === high) return { lo: low - 1, hi: high + 1 };
	const pad = (high - low) * 0.1;
	return { lo: low - pad, hi: high + pad };
}
