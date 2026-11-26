import { loadDisplay } from "../../core/display.js";
import { valueHandle } from "../../core/handle-edits.js";
import { AFTER, tracksFrom, valueAt, wrapTime } from "./curve.js";
import { addKey, changeKey } from "./tracks.js";

// Tracks of keyframes, read at the Clock's time: each track is an output named after it.
// An optional `time` input replaces the Clock's time (a slowed, offset or looped time from other
// nodes). It has no schema field, so unwired it stays undefined and never overrides the Clock.
// A `tracks` input replaces the node's own tracks, so another node can make the keys: a list of
// `{ name, keys }` or an object of keys by track name. While it is wired the timeline only shows them.

export const id = "keyframes";
export const icon = "./keyframes.svg";

export const display = await loadDisplay(() => import("./keyframes-display.js"), "KeyframesDisplay");

export const time = true;

export const schema = {
	// Seconds the timeline shows; what `after` folds time back into.
	duration: { kind: "number", default: 4, min: 0.01 },
	// What happens once time passes `duration`: the last value stays, or time starts again.
	after: { kind: "choice", options: AFTER, default: "hold" },
	// [{ name, keys: [{ t, value, ease }] }], edited by the Display.
	tracks: { kind: "keyframes", default: [] },
};

export const inputs = { time: { kind: "number" }, tracks: { kind: "keyframes" } };

export const outputs = {};

export const transform = (inputs, data, context) => {
	const now = Number.isFinite(inputs.time) ? inputs.time : (context.time ?? 0);
	const out = {};
	const tracks = tracksFrom(inputs.tracks);
	const ports = new Map();
	for (const [index, track] of tracks.entries()) {
		if (typeof track.name !== "string" || track.name === "" || track.name === "__proto__") continue;
		const value = valueAt(track.keys, now, data);
		if (value === undefined) continue;
		out[track.name] = value;
		ports.set(track.name, index);
	}
	out[valueHandle] = context.wired?.includes("tracks") ? null : trackHandle(tracks, ports, now, data);
	return out;
};

function trackHandle(tracks, ports, now, data) {
	const at = Math.max(0, Math.min(data.duration > 0 ? data.duration : 1, wrapTime(now, data)));
	const merge = (base, edits) => {
		const byTrack = new Map(edits);
		return base.map((track, index) => {
			if (!byTrack.has(index)) return track;
			const keys = track.keys ?? [];
			const value = byTrack.get(index);
			const existing = keys.findLastIndex((key) => key?.t === at && Number.isFinite(key.value));
			const start = existing < 0 ? addKey(keys, at, data) : { keys, index: existing };
			return { ...track, keys: changeKey(start.keys, start.index, { value }).keys };
		});
	};
	return {
		timed: true,
		editOutput(port, value, stored = data) {
			if (!ports.has(port) || !Number.isFinite(value) || !Number.isFinite(at)) return null;
			const part = ports.get(port);
			const base = stored === data ? tracks : tracksFrom(stored.tracks);
			if (base[part]?.name !== port) return null;
			const skip = valueAt(base[part].keys, now, data) === value;
			return { input: "tracks", part, base, value, merge, skip };
		},
	};
}
