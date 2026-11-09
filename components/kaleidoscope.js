// A kaleidoscope: the marks it receives, repeated `count` times in a ring about the point
// (centreX, centreY), like paper dolls cut from a folded circle. Each copy is turned a further
// 360 / `count` degrees, starting `angle` degrees round from straight up. The marks' own point
// (anchorX, anchorY) is the one that faces the centre, `radius` points out from it, so the marks
// stand on the ring, pointing away: for a wg-person, the feet (its `torsoCentre`, `height`) keep
// the people standing on a globe with their heads out.
//
// `mirror` "alternate" flips every other copy left to right about its anchor, as a kaleidoscope's
// mirrors do, so neighbours face each other; "none" keeps every copy the same way round.
// It only lays out: each copy is a group mark around the same marks, which keep their own
// coordinates and colours. To alternate colours, ring each colour on its own and turn one by
// `angle`.

export const id = "kaleidoscope";
export const icon = "./icons/kaleidoscope.svg";

export const schema = {
	count: { kind: "number", default: 8, min: 1, step: 1 },
	radius: { kind: "number", default: 80, min: 0 },
	angle: { kind: "number", default: 0 },
	mirror: { kind: "choice", options: ["none", "alternate"], default: "none" },
	centreX: { kind: "number", default: 300, group: "transform" },
	centreY: { kind: "number", default: 300, group: "transform" },
	anchorX: { kind: "number", default: 0, group: "transform" },
	anchorY: { kind: "number", default: 0, group: "transform" },
};

export const inputs = {
	marks: { kind: "marks", collect: true },
	count: { kind: "number" },
	radius: { kind: "number" },
	angle: { kind: "number" },
	centreX: { kind: "number" },
	centreY: { kind: "number" },
	anchorX: { kind: "number" },
	anchorY: { kind: "number" },
};

export const outputs = {
	marks: { kind: "marks" },
};

export const transform = (inputs, data) => {
	const marks = inputs.marks.flat(Infinity);
	const count = Math.max(1, Math.floor(inputs.count ?? 1));
	const { radius = 0, angle = 0, centreX = 0, centreY = 0, anchorX = 0, anchorY = 0 } = inputs;
	return {
		marks: Array.from({ length: count }, (_, i) => {
			const rotation = angle + (i * 360) / count;
			const radians = (rotation * Math.PI) / 180;
			// The anchor lands `radius` from the centre, out along the copy's own "up".
			const at = { x: centreX + Math.sin(radians) * radius, y: centreY - Math.cos(radians) * radius };
			const flipped = data.mirror === "alternate" && i % 2 === 1;
			return { type: "group", x: at.x - anchorX, y: at.y - anchorY, rotation, scale: 1, scaleX: flipped ? -1 : 1, originX: anchorX, originY: anchorY, marks };
		}),
	};
};
