// The edits the keyframes Display makes to a node's `tracks`, as pure functions (DOM-free, tested).
// Each returns new tracks, never changing the ones it is given. Edges leaving the node are
// `[id, edge]` pairs; moving them goes in the same transaction as the tracks, so a rename keeps
// its wires and undo puts both back.

import { valueAt, sortedKeys } from "./keyframes.js";

const replaceAt = (list, index, item) => list.map((old, i) => (i === index ? item : old));

// Keys in time order for storing. The sort is stable, so keys at one time keep their order and
// `valueAt` reads the later one.
export const arranged = (keys) => keys.map((key, index) => ({ key, index })).sort((a, b) => a.key.t - b.key.t || a.index - b.index).map(({ key }) => key);

// A key on a track at `t`, valued at what the track outputs there (so the output does not jump),
// easing like the key before it. A track with no keys gets `value` (0 unless told).
// Returns { keys, index } where index is the new key's place in the stored order.
export function addKey(keys, t, { duration, after, value = 0 } = {}) {
	const before = sortedKeys(keys).filter((key) => key.t <= t).at(-1);
	const key = { t, value: valueAt(keys, t, { duration, after }) ?? value, ease: before?.ease ?? "linear" };
	const stored = arranged([...keys.filter((old) => old.t !== t), key]);
	return { keys: stored, index: stored.indexOf(key) };
}

// The key at `index` changed by `change` ({ t, value, ease }), put back in time order.
export function changeKey(keys, index, change) {
	const key = { ...keys[index], ...change };
	const stored = arranged(replaceAt(keys, index, key));
	return { keys: stored, index: stored.indexOf(key) };
}

export const removeKey = (keys, index) => keys.filter((_, i) => i !== index);

// A name no track has yet: `track`, then `track 2`, `track 3`...
export function uniqueName(tracks, base = "track") {
	const taken = new Set(tracks.map((track) => track.name));
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

// A track added at the end, starting with one key at `t`.
export function addTrack(tracks, t, { name } = {}) {
	return [...tracks, { name: name ?? uniqueName(tracks), keys: [{ t, value: 0, ease: "linear" }] }];
}

const leaving = (edges, name) => edges.filter(([, edge]) => edge.from.output === name);
const stillNamed = (tracks, index, name) => tracks.some((track, i) => i !== index && track.name === name);

// Track `index` called `name`. Returns { tracks, operations } where the operations move the edges
// leaving its old output to the new one; or null when the name is empty or another track has it
// (two tracks cannot share an output). Edges stay put while another track still has the old name.
export function renameTrack(tracks, index, name, edges = []) {
	const old = tracks[index].name;
	if (name === "" || name === old || stillNamed(tracks, -1, name)) return null;
	const moved = stillNamed(tracks, index, old) ? [] : leaving(edges, old);
	return {
		tracks: replaceAt(tracks, index, { ...tracks[index], name }),
		operations: moved.map(([id]) => ({ type: "set", path: ["edges", id, "from", "output"], value: name })),
	};
}

// Track `index` taken away, with the edges leaving its output (unless another track has the name).
export function removeTrack(tracks, index, edges = []) {
	const name = tracks[index].name;
	const gone = stillNamed(tracks, index, name) ? [] : leaving(edges, name);
	return {
		tracks: tracks.filter((_, i) => i !== index),
		operations: gone.map(([id]) => ({ type: "remove", path: ["edges", id] })),
	};
}
