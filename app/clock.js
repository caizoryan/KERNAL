// The Clock (ADR 0005): the app's one requestAnimationFrame loop and the time in seconds that Evaluation hands to
// nodes declaring `time`. Supports `seconds` and `frames` stepping (ported from v1 core/clock-step.js).

import { createSignal, untrack } from "solid-js";

export const STEPS = ["seconds", "frames"];

// `seconds` held on the nearest frame at `fps`, never below 0.
export const snap = (seconds, fps) => Math.max(0, Math.round(seconds * fps)) / fps;

// Advances { time, owed } by `elapsed` seconds in `step` mode ("seconds" | "frames").
export function advance({ time, owed }, elapsed, step, fps) {
	if (step !== "frames") return { time: time + elapsed, owed: 0 };
	const length = 1 / fps;
	const total = owed + elapsed;
	if (total < length) return { time, owed: total };
	return { time: snap(time + length, fps), owed: Math.min(total - length, length) };
}

export function createClock({ frame = globalThis.requestAnimationFrame } = {}) {
	const [time, setTime] = createSignal(0);
	const [playing, setPlaying] = createSignal(false);
	const [stepMode, setStepMode] = createSignal("seconds");
	const [fps, setFps] = createSignal(24);
	let generation = 0;
	let previous = null;
	let owed = 0;

	function tick(timestamp, active) {
		if (!playing() || active !== generation) return;
		if (previous !== null) {
			const elapsed = (timestamp - previous) / 1000;
			const next = advance({ time: time(), owed }, elapsed, stepMode(), fps());
			owed = next.owed;
			if (next.time !== time()) setTime(next.time);
		}
		previous = timestamp;
		frame((timestamp) => tick(timestamp, active));
	}

	return {
		time,
		playing,
		stepMode,
		setStepMode(mode) {
			if (!STEPS.includes(mode)) return;
			owed = 0;
			setStepMode(mode);
			if (mode === "frames") setTime((value) => snap(value, fps()));
		},
		fps,
		setFps(value) {
			const n = Math.max(1, Math.min(120, Math.round(Number(value) || 24)));
			setFps(n);
			if (stepMode() === "frames") setTime((current) => snap(current, n));
		},
		play() {
			if (untrack(playing)) return;
			previous = null;
			owed = 0;
			const active = ++generation;
			setPlaying(true);
			frame((timestamp) => tick(timestamp, active));
		},
		pause: () => setPlaying(false),
		step(seconds) {
			setPlaying(false);
			const delta = seconds ?? (stepMode() === "frames" ? 1 / fps() : 1 / 60);
			setTime((value) => Math.max(0, stepMode() === "frames" ? snap(value + delta, fps()) : value + delta));
		},
		seek(seconds) {
			if (!Number.isFinite(seconds)) return;
			const next = Math.max(0, seconds);
			setTime(stepMode() === "frames" ? snap(next, fps()) : next);
		},
	};
}

export const clock = createClock();
