// Documents are immutable values (ADR 0013). Tests pass frozen ones in, so any in-place
// mutation of a Document throws instead of passing quietly.
export function deepFreeze(value) {
	if (value && typeof value === "object" && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const inner of Object.values(value)) deepFreeze(inner);
	}
	return value;
}
