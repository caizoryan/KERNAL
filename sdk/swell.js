// A size that swells and shrinks along a line: the factor at `u` of the way along (0..1) is
// 1 - vary · (1 - bump), where bump is a cosine hump that is 0 at the ends and 1 in the middle. So
// `vary` 0.6 leaves the ends at 0.4 and the middle at 1; a negative `vary` inverts it (the middle
// smallest, the ends 1 - vary). `waves` is how many humps fit along the line and `phase` slides
// them, a fraction of a hump. Never below `floor`, so nothing quite vanishes.
export function swell(u, { vary = 0, waves = 1, phase = 0 } = {}, floor = 0.02) {
	const v = Math.max(-1, Math.min(1, Number(vary) || 0));
	if (!v) return 1;
	const n = Math.max(0, Number(waves ?? 1) || 0);
	const bump = 0.5 - 0.5 * Math.cos(2 * Math.PI * (n * u + (Number(phase) || 0)));
	return Math.max(floor, 1 - v * (1 - bump));
}

// The fields that drive it, for a component's schema.
export const swellSchema = (group) => ({
	vary: { kind: "number", default: 0, min: -1, max: 1, step: 0.05, ...(group && { group }) },
	waves: { kind: "number", default: 1, min: 0, step: 0.5, ...(group && { group }) },
	phase: { kind: "number", default: 0, step: 0.05, ...(group && { group }) },
});
