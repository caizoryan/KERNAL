// Core text draws a wrapping text mark and exposes its bounds in a Frame.

import { boxTransform, inputsOf, typography } from "@lp/sdk/schema.js";
import { textHandle } from "@lp/sdk/text-editor/handle.js";
import { watchFonts } from "@lp/sdk/media.js";
import { font } from "@lp/sdk/text-layout.js";
import { applyTextEdit, normalizeRuns, runsError, runsText } from "@lp/sdk/runs.js";

export const icon = "./text.svg";
export const schema = {
	...boxTransform(),
	text: { kind: "string", default: "text", multiline: true, group: "Typography", reconcile: (text, data) => !runsError(data.runs) && data.runs.length ? { runs: applyTextEdit(data.runs, text) } : {} },
	runs: { kind: "runs", default: [], input: false, hidden: true, reconcile: (value) => {
		if (runsError(value)) throw new Error(runsError(value));
		const runs = normalizeRuns(value);
		return { runs, ...(runs.length && { text: runsText(runs) }) };
	} },
	...typography,
	fill: { kind: "colour", default: "black", group: "Style" },
};
export const inputs = inputsOf(schema);
export const outputs = { marks: { kind: "marks" } };
export function textMark(inputs, data, { wired = [] } = {}) {
	const { weight, runs, ...fields } = { ...data, ...inputs };
	const styled = !wired.includes("text") && Array.isArray(runs) && runs.length > 0 && !runsError(runs);
	return { ...fields, type: "text", fontWeight: weight ?? undefined, ...(styled && { runs, text: runs.map((run) => run.text).join("") }) };
}
export function transform(inputs, data, ctx) {
	const mark = textMark(inputs, data, ctx);
	watchFonts([font(mark), ...(mark.runs ?? []).map((run) => font({ ...mark, ...run, fontWeight: run.weight ?? mark.fontWeight }))], ctx.invalidate);
	return { marks: [mark] };
}
export const handle = (inputs, data) => textHandle({ ...data, ...inputs }, textMark);
