// Ordered and noise thresholds shared by the dithering effects.

export const PATTERNS = ["bayer2", "bayer4", "bayer8", "noise"];

// The pattern's threshold in GLSL, shared with the duotone dither: `threshold(cell)` is in (0, 1),
// chosen by the `uPattern` and `uSeed` uniforms it declares.
export const thresholdGlsl = `uniform float uPattern;
uniform float uSeed;

// An ordered-dither threshold in (0, 1) for a cell: the Bayer matrix of 2^order, built by
// interleaving the bits of the cell's x and y from the top down.
float bayer(vec2 cell, float order) {
	vec2 q = floor(mod(cell, exp2(order)));
	float v = 0.0;
	for (int i = 0; i < 3; i++) {
		float k = order - 1.0 - float(i);
		if (k < 0.0) break;
		vec2 b = mod(floor(q / exp2(k)), 2.0);
		v = v * 4.0 + 2.0 * b.x + 3.0 * b.y - 4.0 * b.x * b.y;
	}
	return (v + 0.5) / exp2(2.0 * order);
}

float noise(vec2 cell) {
	vec3 p = fract(vec3(cell.xyx + uSeed * 17.0) * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

float threshold(vec2 cell) {
	if (uPattern < 0.5) return bayer(cell, 1.0);
	if (uPattern < 1.5) return bayer(cell, 2.0);
	if (uPattern < 2.5) return bayer(cell, 3.0);
	return noise(cell);
}
`;

export const patternIndex = (pattern) => Math.max(0, PATTERNS.indexOf(pattern));

