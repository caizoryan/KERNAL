export const id = "floor";
export const schema = {};
export const inputs = "ANY";
export const outputs = {};
export const transform = (p) =>
	Object.fromEntries(
		Object.entries(p)
			.filter(([, v]) => v && typeof v === "number")
			.map(([k, v]) => [k, Math.floor(v)])
	);
