// A small memory of answers that expire: what an isolate remembers for a few seconds so a burst of
// requests asks the database once (a session by its cookie, an API key's Account). Bounded; oldest go first.
// Platform-free.

export function createShortMemory({ ttl, max = 500, now = Date.now }) {
	const held = new Map(); // key → { at, value }
	return {
		get(key) {
			const found = held.get(key);
			if (!found) return undefined;
			if (now() - found.at >= ttl) return void held.delete(key);
			return found.value;
		},
		set(key, value) {
			held.delete(key);
			if (held.size >= max) held.delete(held.keys().next().value);
			held.set(key, { at: now(), value });
		},
		clear: () => held.clear(),
		get size() {
			return held.size;
		},
	};
}
