// How the Clock's time moves (DOM-free, so it is tested apart from the animation loop). In "seconds"
// time runs as it is. In "frames" it is whole frames of `fps` a second, still counted in seconds:
// 0, 1/fps, 2/fps...

export const STEPS = ["seconds", "frames"];

// `seconds` held on the nearest frame at `fps`, never below 0.
export const snap = (seconds, fps) => Math.max(0, Math.round(seconds * fps)) / fps;

// Plays `elapsed` real seconds from `state` ({ time, owed }). In "seconds" all of it is added. In
// "frames" time moves one frame once a frame's worth has been owed, and never more than one, so no
// frame is skipped when drawing is slow; what is left over stays owed, up to one more frame, so a
// long stall is not caught up in a burst.
export function advance({ time, owed }, elapsed, step, fps) {
	if (step !== "frames") return { time: time + elapsed, owed: 0 };
	const length = 1 / fps;
	const total = owed + elapsed;
	if (total < length) return { time, owed: total };
	return { time: snap(time + length, fps), owed: Math.min(total - length, length) };
}
