// The Clock (ADR 0005): the app's one requestAnimationFrame loop, and the current time in
// seconds that Evaluation hands to nodes declaring `time`. Nothing else may start a loop.
//
// - play / pause advance time in real time; seek jumps to an exact time (scrubbing, and later
//   MP4 export stepping through video frames). The same time always yields the same marks.
// - next(fn) runs fn once on the coming frame; asking again before then still runs it once.
//   Frames redraw this way, so many changes in one frame cost one drawing.
// - each(fn) hands the clock per-frame work (live drawing, simulation steps): fn(time) runs on
//   every frame while playing and once after a seek. It returns a function that removes it.
//   Per-frame work draws or steps; it never computes values for the graph.
//
// A frame is requested only while playing or while work is waiting, so an idle Document
// (nothing changed, clock paused) does no per-frame work.

import { createSignal } from "solid-js";

function createClock() {
	const [time, setTime] = createSignal(0);
	const [playing, setPlaying] = createSignal(false);
	const once = new Set();
	const perFrame = new Set();
	let requested = false;
	let previous = null; // the timestamp of the last played frame
	let sought = false;

	function wake() {
		if (!requested) (requested = true), requestAnimationFrame(frame);
	}

	function frame(timestamp) {
		requested = false;
		if (playing()) {
			if (previous !== null) setTime(time() + (timestamp - previous) / 1000);
			previous = timestamp;
		}
		if (playing() || sought) for (const fn of perFrame) fn(time());
		sought = false;
		const due = [...once];
		once.clear();
		for (const fn of due) fn();
		if (playing()) wake();
	}

	return {
		time,
		playing,
		play() {
			if (playing()) return;
			previous = null;
			setPlaying(true);
			wake();
		},
		pause() {
			setPlaying(false);
		},
		seek(seconds) {
			setTime(Math.max(0, seconds));
			previous = null;
			sought = true;
			wake();
		},
		next(fn) {
			once.add(fn);
			wake();
		},
		each(fn) {
			perFrame.add(fn);
			return () => perFrame.delete(fn);
		},
	};
}

export const clock = createClock();
