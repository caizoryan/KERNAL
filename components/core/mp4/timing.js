// Where recorded frames sit in the video (DOM-free, so it is tested in Node). Without a wired `time`
// frames follow each other 1/fps apart. With one, each frame was recorded at a time: it sits at that
// time (the earliest at 0) and lasts until the next, the last lasting one frame at fps.

// Where a frame recorded at `time` goes among `times`, kept in ascending order: its index, and
// whether a frame at that very time is already there (the new one replaces it).
export function placeFrame(times, time) {
	let index = times.findIndex((at) => at >= time);
	if (index === -1) index = times.length;
	return { index, replace: times[index] === time };
}

// Each frame's timestamp and duration in microseconds. `times` is each frame's recorded time, or
// null for frames recorded without one.
export function frameTiming(times, fps) {
	const length = 1e6 / fps;
	if (!times.length || !times.every(Number.isFinite)) {
		return times.map((_, i) => ({ timestamp: Math.round(i * length), duration: Math.round(length) }));
	}
	const start = times[0];
	return times.map((time, i) => {
		const next = times[i + 1];
		const timestamp = Math.round((time - start) * 1e6);
		return { timestamp, duration: next === undefined ? Math.round(length) : Math.round((next - start) * 1e6) - timestamp };
	});
}

// How long the video runs, in seconds.
export function videoLength(times, fps) {
	const timing = frameTiming(times, fps);
	const last = timing.at(-1);
	return last ? (last.timestamp + last.duration) / 1e6 : 0;
}
