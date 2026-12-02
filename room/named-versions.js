import { assertHeadsAt } from "./history-precondition.js";
const PREFIX = "namedVersions:";

// Independent root keys let distinct names merge, even when neither copy had any names before diverging.
export const isNamedVersionKey = (key) => key.startsWith(PREFIX);

export function namedVersions(document, storage) {
	const versions = [];
	for (const [key, heads] of Object.entries(document)) {
		if (!isNamedVersionKey(key)) continue;
		const position = storage.positionOfHeads(heads);
		if (position !== null) versions.push({ name: key.slice(PREFIX.length), position });
	}
	return versions.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

export function namedVersionTransaction(document, storage, { name, position, expectedHeads, remove }, author) {
	const key = PREFIX + name;
	if (remove) {
		if (!Object.hasOwn(document, key)) throw new NamedVersionError("no such Named version", 404);
		return { name: `remove Named version ${name}`, author, operations: [{ type: "remove", path: [key] }] };
	}
	if (Object.hasOwn(document, key)) throw new NamedVersionError("that Named version already exists", 409);
	// No position names the live tip.
	const at = position ?? storage.historyTimeline().length;
	assertHeadsAt(storage, at, expectedHeads);
	const heads = storage.headsAtPosition(at);
	return { name: `name version ${name}`, author, operations: [{ type: "insert", path: [key], value: heads }] };
}

export class NamedVersionError extends Error {
	constructor(message, status) {
		super(message);
		this.status = status;
	}
}
