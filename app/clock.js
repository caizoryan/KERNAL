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
// - step is "seconds" (time runs as it is) or "frames" (time is whole frames of `fps` a second:
//   playing advances exactly one frame each 1/fps of real time, never more, so no frame is skipped
//   when drawing is slow, and seek snaps to a frame). Time is still in seconds: 0, 1/fps, 2/fps...
//
// A frame is requested only while playing or while work is waiting, so an idle Document
// (nothing changed, clock paused) does no per-frame work.

import { createSignal } from "solid-js";
import { STEPS, advance, snap } from "../core/clock-step.js";

export { STEPS };

function createClock() {
	const [time, setTime] = createSignal(0);
	const [step, setStepSignal] = createSignal("seconds");
	const [fps, setFpsSignal] = createSignal(24);
	let owed = 0; // real seconds played since the last whole frame, in "frames"
	const [playing, setPlaying] = createSignal(false);
	const once = new Set();
	const perFrame = new Set();
	let requested = false;
	let previous = null; // the timestamp of the last played frame
	let sought = false;

	function wake() {
		if (!requested) (requested = true), requestAnimationFrame(frame);
	}

	// Plays `seconds` of real time, by the step in use.
	function play(seconds) {
		const next = advance({ time: time(), owed }, seconds, step(), fps());
		owed = next.owed;
		setTime(next.time);
	}

	function frame(timestamp) {
		requested = false;
		if (playing()) {
			if (previous !== null) play((timestamp - previous) / 1000);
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
		step,
		fps,
		// Switching to "frames" holds time on the frame it is in.
		setStep(next) {
			if (!STEPS.includes(next) || next === step()) return;
			setStepSignal(next);
			owed = 0;
			if (next === "frames") this.seek(time());
		},
		setFps(next) {
			if (!(next >= 1)) return;
			setFpsSignal(Math.round(next));
			owed = 0;
			if (step() === "frames") this.seek(time());
		},
		play() {
			if (playing()) return;
			previous = null;
			owed = 0;
			setPlaying(true);
			wake();
		},
		pause() {
			setPlaying(false);
		},
		seek(seconds) {
			setTime(step() === "frames" ? snap(seconds, fps()) : Math.max(0, seconds));
			previous = null;
			owed = 0;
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
