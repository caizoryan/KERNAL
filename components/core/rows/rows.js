// Core rows places collected marks along one axis.

import { stackComponent } from "@lp/sdk/stack-layout.js";

export const icon = "./rows.svg";
export const container = "marks";
export const handles = "level";
export const outputs = { marks: { kind: "marks" } };
export const { schema, inputs, transform, handle } = stackComponent("y", "rowHeight");
