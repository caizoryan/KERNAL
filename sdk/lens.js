// Static inverse lenses for number-valued component outputs.

export const clamp = (value, a, b) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), value));

export function numberLens(output, value) {
	return output === "value" && Number.isFinite(value) ? { input: "value", value } : null;
}

export function mapRange(value, fromMin, fromMax, toMin, toMax, bounded) {
	if (fromMin === fromMax) throw new Error("the range mapped from is empty");
	const fraction = (value - fromMin) / (fromMax - fromMin);
	return toMin + (bounded ? clamp(fraction, 0, 1) : fraction) * (toMax - toMin);
}

export function inverseMap(output, target, { data, inputs, outputs }) {
	if (output !== "value" || !Number.isFinite(target)) return null;
	const { value, fromMin, fromMax, toMin, toMax, clamp: bounded } = { ...data, ...inputs };
	if (fromMin === fromMax || toMin === toMax) return null;
	if (target === outputs.value) return { input: "value", value };
	return numberLens(output, mapRange(target, toMin, toMax, fromMin, fromMax, bounded === "yes"));
}
