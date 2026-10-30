// A rim with stems hanging from it, as one closed outline `d` to wire into a path. The rim runs
// along y = 0 from 0 to `width` and is split into `count` equal slots; each slot hangs one stem.
// From each slot's edge a diagonal falls to its stem's shoulder, the stem drops to `bottom`, and
// between two stems the outline climbs back to a peak `peak` below the rim (0 touches it).
//
// Stems are centred in their slots, `stemWidth` wide. A `seed` with jitter moves each stem's
// centre by up to `xJitter`, its width by up to `widthJitter` and its shoulder by up to
// `shoulderJitter`, so one seed is one variation. Stems are kept inside their slots.

export const id = "stems";
export const icon = "./icons/stems.svg";

export const schema = {
	width: { kind: "number", default: 670, min: 0 },
	count: { kind: "number", default: 2, min: 1, step: 1 },
	stemWidth: { kind: "number", default: 140, min: 0 },
	shoulder: { kind: "number", default: 63 },
	bottom: { kind: "number", default: 194 },
	peak: { kind: "number", default: 0 },
	seed: { kind: "number", default: 0, step: 1, group: "variation" },
	xJitter: { kind: "number", default: 0, min: 0, group: "variation" },
	widthJitter: { kind: "number", default: 0, min: 0, group: "variation" },
	shoulderJitter: { kind: "number", default: 0, min: 0, group: "variation" },
};

export const inputs = Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, { kind: field.kind }]));
export const outputs = { d: { kind: "string" }, stems: { kind: "array" } };

export function transform(props) {
	const stems = layout(props);
	return { d: outline(stems, props), stems };
}

// Each stem's box, from its shoulder down to the bottom.
export function layout({ width, count, stemWidth, shoulder, bottom, seed, xJitter, widthJitter, shoulderJitter }) {
	const n = Math.max(1, Math.round(count));
	const slot = width / n;
	const random = mulberry32(Math.round(seed));
	const jitter = (amount) => (random() * 2 - 1) * amount;
	return Array.from({ length: n }, (_, i) => {
		const w = clamp(stemWidth + jitter(widthJitter), 1, slot);
		const centre = clamp(slot * (i + 0.5) + jitter(xJitter), slot * i + w / 2, slot * (i + 1) - w / 2);
		const top = Math.min(shoulder + jitter(shoulderJitter), bottom);
		return { x: centre - w / 2, y: top, width: w, height: bottom - top };
	});
}

function outline(stems, { width, peak }) {
	const slot = width / stems.length;
	let d = "M0 0";
	stems.forEach((stem, i) => {
		if (i > 0) d += `L${n(slot * i)} ${n(Math.min(peak, stems[i - 1].y, stem.y))}`;
		d += `L${n(stem.x)} ${n(stem.y)}V${n(stem.y + stem.height)}H${n(stem.x + stem.width)}V${n(stem.y)}`;
	});
	return `${d}L${n(width)} 0Z`;
}

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const n = (value) => Math.round(value * 100) / 100;

function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
