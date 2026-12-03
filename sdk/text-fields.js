// Decode an explicitly typed separator or replacement from a one-line text Control.
export const unescapeText = (text) => String(text ?? "").replace(/\\([nt\\])/g, (_, code) => ({ n: "\n", t: "\t", "\\": "\\" })[code]);
