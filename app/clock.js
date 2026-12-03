// The Clock (ADR 0005): the app's one requestAnimationFrame loop and the time in seconds that Evaluation hands to
// nodes declaring `time`. Nothing else may start a loop. It runs only while playing, so an idle Document does no
// per-frame work; the same time always yields the same marks.

import { createSignal } from "solid-js";

export function createClock({ frame = requestAnimationFrame } = {}) {
	const [time, setTime] = createSignal(0);
	const [playing, setPlaying] = createSignal(false);
	let generation = 0;
	let previous = null; // the timestamp of the last played frame

	function tick(timestamp, active) {
		if (!playing() || active !== generation) return;
		if (previous !== null) setTime(time() + (timestamp - previous) / 1000);
		previous = timestamp;
		frame((timestamp) => tick(timestamp, active));
	}

	return {
		time,
		playing,
		play() {
			if (playing()) return;
			previous = null;
			const active = ++generation;
			setPlaying(true);
			frame((timestamp) => tick(timestamp, active));
		},
		pause: () => setPlaying(false),
		step(seconds = 1 / 60) {
			setPlaying(false);
			setTime((value) => Math.max(0, value + seconds));
		},
		seek: (seconds) => Number.isFinite(seconds) && setTime(Math.max(0, seconds)),
	};
}

export const clock = createClock();
