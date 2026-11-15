// A blob store in memory: for tests, and any host without R2. The seam the version store sits on
// (R2 in the Worker: worker/r2-blobs.js): `get(key)` resolves the text stored, or null; `put(key, text)`.

export function createMemoryBlobs() {
	const blobs = new Map();
	return {
		async get(key) {
			return blobs.get(key) ?? null;
		},
		async put(key, text) {
			blobs.set(key, text);
		},
		keys: () => [...blobs.keys()],
	};
}
