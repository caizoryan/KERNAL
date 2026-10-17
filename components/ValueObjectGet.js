export const id = "ValueObjectGet";
export const schema = { key: { kind: "string", default: "" } };
export const inputs = "ANY";
export const outputs = { value: { kind: "any" } };
export const transform = (p, data) => (typeof data.key === "string" && typeof p.value === "object" ? { value: p.value[data.key] } : {});
