// Rules for the stored Radial menu arrangement (see .scratch/radial-menu/spec.md). Pure: no Worker or browser imports.
//
// A stored record is { arrangement, updated }: `arrangement` null means "reset to the default", kept as a record
// (with its own time) rather than a missing row so a reset can beat an older edit when a Local server syncs.

export const MAX_BYTES = 64 * 1024;
const MAX_DEPTH = 6; // nested Rings below the first
const MAX_NODES = 500; // Rings and wedges in all
const MAX_TEXT = 100;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// { ok: true, arrangement } (a cleaned copy: only label, icon, wedges) or { ok: false, message }.
export function validateArrangement(value) {
	if (!isObject(value) || !Array.isArray(value.wedges)) return { ok: false, message: "an arrangement is an object with a wedges array" };
	if (JSON.stringify(value).length > MAX_BYTES) return { ok: false, message: "the arrangement is too large" };
	let nodes = 0;
	const text = (field, what) => (typeof field === "string" && field.length > 0 && field.length <= MAX_TEXT ? null : `${what} must be a string of 1 to ${MAX_TEXT} characters`);
	const ring = (source, depth, root) => {
		if (depth > MAX_DEPTH) return { message: "Rings are nested too deep" };
		if (!isObject(source) || !Array.isArray(source.wedges)) return { message: "a Ring is an object with a wedges array" };
		const label = source.label ?? (root ? "Radial menu" : undefined);
		const problem = text(label, "a Ring's label") ?? (source.icon === undefined ? null : text(source.icon, "a Ring's icon"));
		if (problem) return { message: problem };
		const wedges = [];
		for (const wedge of source.wedges) {
			if (++nodes > MAX_NODES) return { message: "the arrangement has too many wedges" };
			if (typeof wedge === "string") {
				const bad = text(wedge, "a Command id");
				if (bad) return { message: bad };
				wedges.push(wedge);
			} else if (isObject(wedge) && "wedges" in wedge) {
				const nested = ring(wedge, depth + 1, false);
				if (nested.message) return nested;
				wedges.push(nested.ring);
			} else if (isObject(wedge) && (wedge.special === "selection" || wedge.special === "more")) wedges.push({ special: wedge.special });
			else return { message: "a wedge is a Command id, a Ring, or { special: \"selection\" } or { special: \"more\" }" };
		}
		return { ring: { label, ...(source.icon !== undefined && { icon: source.icon }), wedges } };
	};
	const checked = ring(value, 0, true);
	return checked.message ? { ok: false, message: checked.message } : { ok: true, arrangement: checked.ring };
}

// What to do when this Local server's record and the cloud's differ: "pull" (the cloud's is newer: replace the local
// one), "push" (the local one is newer: send it to the cloud), or null. `updated` is an ISO time or null (never
// written, the oldest); both sides stamp with the same format, so it compares as text. A tie changes nothing.
export function reconcile(local, cloud) {
	const here = local?.updated ?? "";
	const there = cloud?.updated ?? "";
	if (there > here) return "pull";
	if (here > there) return "push";
	return null;
}
