// The Clock (ADR 0005): the app's one requestAnimationFrame loop and the time in seconds that Evaluation hands to
// nodes declaring `time`. Nothing else may start a loop. It runs only while playing, so an idle Document does no
// per-frame work; the same time always yields the same marks.

import { createSignal } from "solid-js";

export function createClock({ frame = requestAnimationFrame } = {}) {
	const [time, setTime] = createSignal(0);
	const [playing, setPlaying] = createSignal(false);
	let previous = null; // the timestamp of the last played frame

	function tick(timestamp) {
		if (!playing()) return;
		if (previous !== null) setTime(time() + (timestamp - previous) / 1000);
		previous = timestamp;
		frame(tick);
	}

	return {
		time,
		playing,
		play() {
			if (playing()) return;
			previous = null;
			setPlaying(true);
			frame(tick);
		},
		pause: () => setPlaying(false),
		seek: (seconds) => setTime(Math.max(0, seconds)),
	};
}

export const clock = createClock();
