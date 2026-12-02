// An in-memory stand-in for an R2 bucket (get, head, put with onlyIf, list), counting puts.

const bytesOf = (value) => (typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value));

export function memoryBucket() {
	const held = new Map(); // key -> { bytes, etag }
	let version = 0;
	return {
		puts: 0,
		async get(key) {
			if (!held.has(key)) return null;
			const { bytes, etag } = held.get(key);
			return { etag, text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => bytes.slice().buffer };
		},
		async head(key) {
			return held.has(key) ? { etag: held.get(key).etag } : null;
		},
		async put(key, value, { onlyIf } = {}) {
			const current = held.get(key);
			if (onlyIf?.etagMatches && current?.etag !== onlyIf.etagMatches) return null;
			if (onlyIf?.etagDoesNotMatch === "*" && current) return null;
			this.puts++;
			held.set(key, { bytes: bytesOf(value), etag: String(++version) });
			return {};
		},
		async list({ prefix }) {
			return { objects: [...held.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
		},
	};
}
