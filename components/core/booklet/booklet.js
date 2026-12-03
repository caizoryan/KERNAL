// Booklet retains the unfinished legacy component's input interface.
import { inputsOf } from "@lp/sdk/schema.js";
export const icon = "./booklet.svg";
export const schema = { sheets: { kind: "array", default: [] }, index: { kind: "number", default: 0 } };
export const inputs = inputsOf(schema);
export const outputs = {};
export const transform = () => ({});
