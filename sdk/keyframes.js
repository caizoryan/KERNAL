// The maths of a keyframes track (DOM-free, so the Transform and the Display share it and it is
// tested in Node). A track is a list of keyframes `{ t, value, ease }`; `ease` is how the value
// travels from that key to the next one.

// Each maps progress u (0 → 1) between two keys to how far the value has gone. Besides the first
// five, the standard set (as on easings.net): in, out and inOut of sine, quad, cubic, quart, quint,
// expo, circ, back, elastic and bounce, named like `inExpo`.
const c1 = 1.70158;
const c2 = c1 * 1.525;
const c3 = c1 + 1;
const c4 = (2 * Math.PI) / 3;
const c5 = (2 * Math.PI) / 4.5;
const outBounce = (u) => {
	const [n, d] = [7.5625, 2.75];
	if (u < 1 / d) return n * u * u;
	if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75;
	if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375;
	return n * (u -= 2.625 / d) * u + 0.984375;
};

export const EASINGS = {
	linear: (u) => u,
	// Steps: the value stays until the next key arrives.
	hold: () => 0,
	"ease-in": (u) => u * u * u,
	"ease-out": (u) => 1 - (1 - u) ** 3,
	"ease-in-out": (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),

	inSine: (u) => 1 - Math.cos((u * Math.PI) / 2),
	outSine: (u) => Math.sin((u * Math.PI) / 2),
	inOutSine: (u) => -(Math.cos(Math.PI * u) - 1) / 2,
	inQuad: (u) => u * u,
	outQuad: (u) => 1 - (1 - u) ** 2,
	inOutQuad: (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2),
	inCubic: (u) => u ** 3,
	outCubic: (u) => 1 - (1 - u) ** 3,
	inOutCubic: (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2),
	inQuart: (u) => u ** 4,
	outQuart: (u) => 1 - (1 - u) ** 4,
	inOutQuart: (u) => (u < 0.5 ? 8 * u ** 4 : 1 - (-2 * u + 2) ** 4 / 2),
	inQuint: (u) => u ** 5,
	outQuint: (u) => 1 - (1 - u) ** 5,
	inOutQuint: (u) => (u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2),
	inExpo: (u) => (u === 0 ? 0 : 2 ** (10 * u - 10)),
	outExpo: (u) => (u === 1 ? 1 : 1 - 2 ** (-10 * u)),
	inOutExpo: (u) => (u === 0 ? 0 : u === 1 ? 1 : u < 0.5 ? 2 ** (20 * u - 10) / 2 : (2 - 2 ** (-20 * u + 10)) / 2),
	inCirc: (u) => 1 - Math.sqrt(1 - u * u),
	outCirc: (u) => Math.sqrt(1 - (u - 1) ** 2),
	inOutCirc: (u) => (u < 0.5 ? (1 - Math.sqrt(1 - (2 * u) ** 2)) / 2 : (Math.sqrt(1 - (-2 * u + 2) ** 2) + 1) / 2),
	// Back overshoots: it pulls back below the start (in) or past the end (out) before settling.
	inBack: (u) => c3 * u ** 3 - c1 * u * u,
	outBack: (u) => 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2,
	inOutBack: (u) => (u < 0.5 ? ((2 * u) ** 2 * ((c2 + 1) * 2 * u - c2)) / 2 : ((2 * u - 2) ** 2 * ((c2 + 1) * (u * 2 - 2) + c2) + 2) / 2),
	inElastic: (u) => (u === 0 ? 0 : u === 1 ? 1 : -(2 ** (10 * u - 10)) * Math.sin((u * 10 - 10.75) * c4)),
	outElastic: (u) => (u === 0 ? 0 : u === 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * c4) + 1),
	inOutElastic: (u) =>
		u === 0 ? 0 : u === 1 ? 1 : u < 0.5 ? -(2 ** (20 * u - 10) * Math.sin((20 * u - 11.125) * c5)) / 2 : (2 ** (-20 * u + 10) * Math.sin((20 * u - 11.125) * c5)) / 2 + 1,
	inBounce: (u) => 1 - outBounce(1 - u),
	outBounce,
	inOutBounce: (u) => (u < 0.5 ? (1 - outBounce(1 - 2 * u)) / 2 : (1 + outBounce(2 * u - 1)) / 2),
};

// A CSS `linear(…)` easing pasted as a key's ease, e.g. "linear(0, 0.25 40%, 1)": points joined by
// straight lines. A point's position is its percentage, or else spread evenly between its neighbours'.
// Returns null for anything else.
export function linearEasing(text) {
	const match = typeof text === "string" && text.trim().match(/^linear\((.*)\)$/s);
	if (!match) return null;
	const stops = match[1].split(",").map((part) => {
		const [value, ...at] = part.trim().split(/\s+/);
		return { value: Number(value), at: at.map((p) => (p.endsWith("%") ? Number(p.slice(0, -1)) / 100 : NaN)) };
	});
	if (stops.length < 2 || stops.some(({ value, at }) => !Number.isFinite(value) || at.some((p) => !Number.isFinite(p)))) return null;
	const points = stops.flatMap(({ value, at }) => (at.length ? at.map((x) => ({ x, value })) : [{ x: undefined, value }]));
	points[0].x ??= 0;
	points.at(-1).x ??= 1;
	// A position before an earlier one is held at it, as CSS does.
	let last = points[0].x;
	for (const point of points) if (point.x !== undefined) last = point.x = Math.max(point.x, last);
	for (let i = 1; i < points.length; i++) {
		if (points[i].x !== undefined) continue;
		let j = i;
		while (points[j].x === undefined) j++;
		const [from, to, steps] = [points[i - 1].x, points[j].x, j - i + 1];
		for (let k = i; k < j; k++) points[k].x = from + ((to - from) * (k - i + 1)) / steps;
	}
	return (u) => {
		if (u <= points[0].x) return points[0].value;
		for (let i = 1; i < points.length; i++) {
			const [a, b] = [points[i - 1], points[i]];
			if (u <= b.x) return b.x === a.x ? b.value : a.value + ((b.value - a.value) * (u - a.x)) / (b.x - a.x);
		}
		return points.at(-1).value;
	};
}

// The easing a key's `ease` names: one of EASINGS, a CSS linear(…), else linear.
export const easingOf = (ease) => (Object.hasOwn(EASINGS, ease) ? EASINGS[ease] : null) ?? linearEasing(ease) ?? EASINGS.linear;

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
// the first value; between two keys it eases by the earlier key's `ease` (a name in EASINGS or a
// CSS linear(…); linear when unset or unknown); after the last it follows `after` (see wrapTime).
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
	const ease = easingOf(from.ease);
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
