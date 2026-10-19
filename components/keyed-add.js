// The old app's add, kept for the migrated reference documents: every key delivered is summed on its
// own and comes out under that key. New graphs use `add`.
export const id = "keyed-add";
export const schema = {};
export const inputs = "COLLECTS";
export const outputs = {};

export const transform = (inputs) =>
	Object.fromEntries(
		Object.entries(inputs)
			.filter(([, value]) => Array.isArray(value))
			.map(([key, value]) => [key, value.reduce((sum, item) => sum + item, 0)])
	);
