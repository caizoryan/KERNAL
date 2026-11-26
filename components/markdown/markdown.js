// A markdown text block: rendered on the Board, edited in place. Offers its raw text.

import { loadDisplay } from "../../core/display.js";
export const id = "markdown";
export const icon = "./markdown.svg";
export const display = await loadDisplay(() => import("./markdown-display.js"), "MarkdownDisplay");

export const schema = { text: { kind: "string", default: "" } };
export const inputs = {};
export const outputs = { text: { kind: "string" } };
export const transform = (_inputs, data) => ({
	text: data.text ?? "",
	handle: {
		editOutput: (output, value) => output === "text" && typeof value === "string" ? { input: "text", value } : null,
	},
});
