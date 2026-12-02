// A Log position names a prefix of the Log, but a merge from an offline peer can insert earlier
// entries and shift what that prefix holds. A history action carries the heads the viewer saw
// (`expectedHeads`) and is refused when the position no longer names that state.

export class StaleHistoryPosition extends Error {
	constructor() {
		super("history changed since you looked at this Log position: refresh and try again");
		this.status = 409;
	}
}

// Throws RangeError for a malformed list; undefined means the caller did not say (no check).
export function validExpectedHeads(heads) {
	if (heads === undefined) return undefined;
	if (!Array.isArray(heads) || !heads.length || !heads.every((head) => typeof head === "string" && /^[0-9a-f]{64}$/.test(head))) {
		throw new RangeError("invalid expectedHeads");
	}
	return heads;
}

export function sameHeads(left, right) {
	if (left.length !== right.length) return false;
	const set = new Set(left);
	return set.size === right.length && right.every((head) => set.has(head));
}

export function assertHeadsAt(storage, position, expectedHeads) {
	if (validExpectedHeads(expectedHeads) === undefined) return;
	if (!sameHeads(storage.headsAtPosition(position), expectedHeads)) throw new StaleHistoryPosition();
}
