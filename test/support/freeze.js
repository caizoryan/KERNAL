// Recursively freezes a value, so any mutation of a Document under test throws (tests run as modules, i.e. strict).
export function deepFreeze(value) {
	if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const child of Object.values(value)) deepFreeze(child);
	}
	return value;
}
