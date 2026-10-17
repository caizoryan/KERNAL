export const id = "colorSliders";
export const schema = Object.fromEntries(["c", "m", "y", "k"].map((key) => [key, { kind: "number", default: 0, min: 0, max: 100 }]));
export const inputs = Object.fromEntries(["c", "m", "y", "k"].map((key) => [key, { kind: "number" }]));
export const outputs = { fill: { kind: "colour" } };
export const transform = (inputs) => ({ fill: [inputs.c, inputs.m, inputs.y, inputs.k] });
