// A vector clip keeps the marks inside the shapes wired into its mask.
import { markShapes } from "@lp/sdk/mark-rings.js";

export const icon = "./clip.svg";
export const schema = {};
export const inputs = { marks: { kind: "marks", collect: true }, mask: { kind: "marks", collect: true } };
export const outputs = { marks: { kind: "marks" } };

const clipTypes = new Set(["circle", "rect", "polygon", "quad", "path"]);
export function transform(inputs) {
	const clip = (inputs.mask ?? []).flat(Infinity).flatMap((mark) => {
		if (clipTypes.has(mark?.type)) return [mark];
		if (mark?.type !== "group") return [];
		return markShapes([mark]).flatMap(({ rings }) => rings.map((ring) => ({ type: "polygon", points: ring.map(([x, y]) => ({ x, y })) })));
	});
	return { marks: clip.length ? [{ type: "group", clip, marks: (inputs.marks ?? []).flat(Infinity) }] : [] };
}
