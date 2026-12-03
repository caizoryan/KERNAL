// Core keyframes evaluates named tracks on the Clock and writes Value Handle edits as keys.

import { AFTER, tracksFrom, valueAt, wrapTime } from "@lp/sdk/keyframes.js";
import { addKey, changeKey } from "@lp/sdk/keyframe-tracks.js";

export const icon = "./keyframes.svg";
export const time = true;
export const width = 340;
export const displayHeight = 210;
export const schema = {
	duration: { kind: "number", default: 4, min: 0.01, input: false },
	after: { kind: "choice", options: AFTER, default: "hold", input: false },
	tracks: { kind: "keyframes", default: [], hidden: true },
};
export const inputs = { time: { kind: "number" }, tracks: { kind: "keyframes" } };
export const outputs = {};
export function outputPorts(data) {
	return Object.fromEntries(tracksFrom(data.tracks).filter(({ name }) => Boolean(name)).map(({ name }) => [name, { kind: "number" }]));
}
export function transform(inputs, data, { time }) {
	const now = inputs.time ?? time;
	return Object.fromEntries(tracksFrom(inputs.tracks ?? data.tracks).flatMap(({ name, keys }) => {
		const value = valueAt(keys, now, data);
		return name && value !== undefined ? [[name, value]] : [];
	}));
}
export function editOutput(port, value, { inputs, data, wired, time, stored }) {
	if (!Number.isFinite(value) || wired.includes("tracks")) return null;
	const base = tracksFrom(stored.tracks ?? data.tracks);
	const part = base.findIndex(({ name }) => name === port);
	if (part < 0) return null;
	const now = inputs.time ?? time;
	const t = wrapTime(now, data);
	const merge = (tracks, edits) => {
		const values = new Map(edits);
		return tracks.map((track, index) => {
			if (!values.has(index)) return track;
			const keys = track.keys ?? [];
			const existing = keys.findLastIndex((key) => key.t === t);
			const start = existing < 0 ? addKey(keys, t, data) : { keys, index: existing };
			return { ...track, keys: changeKey(start.keys, start.index, { value: values.get(index) }).keys };
		});
	};
	return { input: "tracks", part, base, value, merge, skip: valueAt(base[part].keys, now, data) === value };
}
export { keyframeDisplay as display } from "./timeline.js";
