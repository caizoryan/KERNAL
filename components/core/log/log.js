// Shows whatever is wired into it on its node, as text: numbers to two decimal places, strings as
// they are, everything else as indented JSON. Each wire into `value` is one entry, in edge order.
// It passes its first value on, so it can sit in the middle of a connection.

import { format } from "./format.js";
export { format };
export const icon = "./log.svg";

export const schema = {};
export const inputs = { value: { kind: "any", collect: true } };
export const outputs = { value: { kind: "any" } };
export const transform = (inputs) => ({ value: inputs.value?.[0] });

export const displayHeight = 88;
export function display(base) {
	const preview = document.createElement("pre");
	preview.style.cssText = "margin:0;padding:8px;overflow:auto;max-height:100%;font:inherit;white-space:pre-wrap";
	base.track(() => { preview.textContent = (base.inputs().value ?? []).map(format).join("\n"); });
	return preview;
}
