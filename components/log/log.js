// Shows whatever is wired into it on its node, as text: numbers to two decimal places, strings as
// they are, everything else as indented JSON. Each wire into `value` is one entry, in edge order.
// It passes its first value on, so it can sit in the middle of a connection.

import { loadDisplay } from "../../core/display.js";
export { format } from "./format.js";
export const id = "log";
export const icon = "./log.svg";
export const display = await loadDisplay(() => import("./log-display.js"), "LogDisplay");

export const schema = {};
export const inputs = { value: { kind: "any", collect: true } };
export const outputs = { value: { kind: "any" } };
export const transform = (inputs) => ({ value: inputs.value[0] });
