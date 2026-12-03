// Core paragraph lays out text with a sans-serif accent on longer words.

import { boxTransform, inputsOf, typography } from "@lp/sdk/schema.js";

export const icon = "./paragraph.svg";
export const schema = {
	...boxTransform({ x: 0, y: 0, width: 80, height: 300 }),
	...typography,
	fontSize: { ...typography.fontSize, default: 9 },
	fontFamily: { ...typography.fontFamily, default: "Times New Roman" },
	text: { kind: "string", default: "Hello world", multiline: true, group: "Typography" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
export function transform(inputs, data) {
	const { text, weight, ...fields } = { ...data, ...inputs };
	const runs = (String(text).match(/\s+|\S+/g) ?? []).map((text) => ({ text, ...(!/^\s/.test(text) && text.length > 4 && { fontFamily: "sans-serif" }) }));
	return { marks: [{ ...fields, type: "text", fill: "black", text, runs, fontWeight: weight ?? undefined }] };
}
