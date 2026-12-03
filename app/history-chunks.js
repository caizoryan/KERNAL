// The History log in chunks of work, and how the History slider moves through it (ported from v1 history-chunks.js).
//
// A chunk is a run of Log entries with no pause of PAUSE or longer between neighbours. Timeline
// entry i is Log position i + 1, so a chunk covers positions `first`..`last`.
//
// Scrubbing: a quick drag jumps between chunk beginnings and ends (the snap points); a slow drag
// moves one Log position per FINE_PX of pointer travel from wherever the thumb is, so single
// entries can be picked even when the track has far more positions than pixels.

export const PAUSE = 10 * 60 * 1000;
export const FINE_PX = 6; // pointer travel per Log position while moving slowly
export const FAST = 0.4; // px per ms: at or above this a drag snaps to chunk boundaries
const SNAP_PX = 8; // a press this close to a snap point lands on it

export function chunksOf(timeline = [], pause = PAUSE) {
	const chunks = [];
	timeline.forEach((entry, i) => {
		const previous = chunks.at(-1);
		const paused = !previous || !Number.isFinite(entry.time) || !Number.isFinite(previous.end) || entry.time - previous.end >= pause;
		if (paused) chunks.push({ first: i + 1, last: i + 1, start: entry.time, end: entry.time, authors: [entry.author], entries: [{ entry, pos: i + 1 }] });
		else {
			previous.last = i + 1;
			previous.end = entry.time;
			if (!previous.authors.includes(entry.author)) previous.authors.push(entry.author);
			previous.entries.push({ entry, pos: i + 1 });
		}
	});
	return chunks;
}

// Position 0 (before the first entry), then each chunk's first and last position, ascending.
export function snapPoints(chunks) {
	return [...new Set([0, ...chunks.flatMap(({ first, last }) => [first, last])])].sort((a, b) => a - b);
}

export function nearest(points, position) {
	let best = points[0] ?? 0;
	for (const point of points) if (Math.abs(point - position) < Math.abs(best - position)) best = point;
	return best;
}

// The snap point after (direction 1) or before (direction -1) `position`, or `position` at the ends.
export function stepSnap(points, position, direction) {
	const next = direction > 0 ? points.find((point) => point > position) : points.findLast((point) => point < position);
	return next ?? position;
}

// `width` is the track's length in px and `live` the last Log position; x is measured from the
// track's start. Returns press/move functions that each give the Log position to show.
export function scrubber({ width, live, points, fine = FINE_PX, fast = FAST }) {
	const perPosition = width / Math.max(1, live);
	const clamp = (n) => Math.min(live, Math.max(0, n));
	const absolute = (x) => clamp((x / Math.max(1, width)) * live);
	let position = 0;
	let lastX = 0;
	let lastT = 0;
	let speed = 0;
	let carry = 0;
	return {
		press(x, t) {
			lastX = x;
			lastT = t;
			speed = 0;
			carry = 0;
			const raw = absolute(x);
			const snap = nearest(points, raw);
			position = Math.abs(snap - raw) * perPosition <= SNAP_PX ? snap : Math.round(raw);
			return position;
		},
		move(x, t) {
			const dx = x - lastX;
			speed = speed / 2 + Math.abs(dx) / Math.max(1, t - lastT) / 2;
			lastX = x;
			lastT = t;
			if (perPosition >= fine) {
				position = Math.round(absolute(x));
			} else if (speed >= fast) {
				carry = 0;
				position = nearest(points, absolute(x));
			} else {
				carry += dx;
				const steps = Math.trunc(carry / fine);
				carry -= steps * fine;
				position = clamp(position + steps);
			}
			return position;
		},
	};
}
