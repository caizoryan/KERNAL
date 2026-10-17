export const id = "add";
export const schema = {};
export const inputs = "COLLECTS";
export const outputs = {};

export const transform = (inputs) =>
	Object.fromEntries(
		Object.entries(inputs)
			.filter(([, value]) => Array.isArray(value))
			.map(([key, value]) => [key, value.reduce((sum, item) => sum + item, 0)])
	);
