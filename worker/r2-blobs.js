// The blob store the version store sits on (library/memory-blobs.js), over an R2 bucket. Under
// `wrangler dev` the binding is a local simulation kept with the rest of the persisted state.

export function createR2Blobs(bucket) {
	return {
		async get(key) {
			const object = await bucket.get(key);
			return object === null ? null : object.text();
		},
		async put(key, text) {
			await bucket.put(key, text);
		},
	};
}
