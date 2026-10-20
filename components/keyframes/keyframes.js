import { loadDisplay } from "../../core/display.js";
import { AFTER, tracksFrom, valueAt } from "./curve.js";

// Tracks of keyframes, read at the Clock's time: each track is an output named after it (the way
// `number` names its output by `key`), so a track called `pitch` wires into swirl's `cameraPitch`.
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
	// Unwired, `tracks` resolves to the node's own.
	for (const track of tracksFrom(inputs.tracks)) {
		if (!track || typeof track.name !== "string" || track.name === "" || track.name === "__proto__") continue;
		const value = valueAt(track.keys, now, data);
		if (value !== undefined) out[track.name] = value;
	}
	return out;
};
