// Map: the `value`, taken as a point in the range `fromMin`–`fromMax`, moved to the same point in
// the range `toMin`–`toMax`, as `value`. A value outside the first range lands outside the second,
// unless `clamp` is "yes". Either range may run backwards (min above max), which flips the mapping.
// An empty first range (fromMin equal to fromMax) errors the node rather than passing NaN on.

export const id = "map";
export const icon = "./icons/map.svg";

export const schema = {
	value: { kind: "number", default: 0 },
	fromMin: { kind: "number", default: 0 },
	fromMax: { kind: "number", default: 1 },
	toMin: { kind: "number", default: 0 },
	toMax: { kind: "number", default: 100 },
	clamp: { kind: "choice", options: ["no", "yes"], default: "no" },
};
export const inputs = {
	value: { kind: "number" },
	fromMin: { kind: "number" },
	fromMax: { kind: "number" },
	toMin: { kind: "number" },
	toMax: { kind: "number" },
};
export const outputs = { value: { kind: "number" } };

export const transform = ({ value, fromMin, fromMax, toMin, toMax }, data) => {
	if (fromMin === fromMax) throw new Error("the range mapped from is empty");
	let t = (value - fromMin) / (fromMax - fromMin);
	if (data.clamp === "yes") t = Math.min(Math.max(t, 0), 1);
	const output = toMin + t * (toMax - toMin);
	return {
		value: output,
		handle: {
			editOutput(port, target) {
				if (port !== "value" || !Number.isFinite(target) || toMin === toMax) return null;
				if (target === output) return { input: "value", value };
				let fraction = (target - toMin) / (toMax - toMin);
				if (data.clamp === "yes") fraction = Math.min(Math.max(fraction, 0), 1);
				const next = fromMin + fraction * (fromMax - fromMin);
				return Number.isFinite(next) ? { input: "value", value: next } : null;
			},
		},
	};
};
