// What the Inspector shows for one input of a node: which Control its schema field gets, where its value comes from
// (data, a Wire or an Expression) and the Transactions that change it. Pure; used by app/inspector.js.

import { replaceInputEdges, insert, set, isExpressionSource, expressionError } from "../../engine/index.js";

// The Control for a schema field `spec` ({ kind, min, max, options, multiline... }): "slider" (a number with both bounds),
// "number", "select" (it lists `options`), "switch", "colour", "text", or "wire" for kinds typed by hand makes no sense for
// (marks, lists...), which take only a Wire or an Expression.
export function controlFor(spec = {}) {
	if (Array.isArray(spec.options)) return "select";
	switch (spec.kind) {
		case "number":
			return Number.isFinite(spec.min) && Number.isFinite(spec.max) ? "slider" : "number";
		case "names":
			return "names";
		case "string":
			return "text";
		case "colour":
			return "colour";
		case "boolean":
			return "switch";
		case "array":
		case "object":
			return "json";
		default:
			return "wire";
	}
}

// Where `input`'s value of node `id` comes from: { mode: "data" } | { mode: "wire", edges } | { mode: "expression", edge, text,
// error } — the Expression's own syntax error, else the engine's reason it is broken (`broken` from the node's evaluation result).
export function inputSource(document, id, input, broken = []) {
	const edges = Object.entries(document.edges ?? {}).filter(([, edge]) => edge.to.node === id && edge.to.input === input);
	const expression = edges.find(([, edge]) => isExpressionSource(edge.from));
	if (expression) {
		const text = expression[1].from.expression;
		const reason = broken.find((entry) => entry.edge === expression[0]);
		return { mode: "expression", edge: expression[0], text, error: expressionError(text)?.message ?? reason?.message ?? null };
	}
	return edges.length ? { mode: "wire", edges: edges.map(([edgeId, edge]) => ({ id: edgeId, from: edge.from })) } : { mode: "data" };
}

// Sets one field of a node's data (inserting it if the node never held it).
export const dataOperations = (document, id, field, value) => [(Object.hasOwn(document.nodes[id].data ?? {}, field) ? set : insert)(["nodes", id, "data", field], value)];

// Makes `text` the Expression of an input (its edges replaced), or an empty text takes it back to data: a Transaction.
export const expressionTransaction = (document, id, input, text, alloc) => {
	const trimmed = text.trim().replace(/^=\s*/, "");
	return replaceInputEdges(document, { node: id, input }, trimmed === "" ? null : { expression: trimmed }, alloc ? { id: alloc("edge-") } : {});
};

// A colour value as the Inspector's hex and opacity fields show it: { hex: "D46883" (no #, as v1), alpha: 0-100 }. Anything that
// is not a hex colour (a name, rgb()) shows as its text with full opacity.
export function splitColour(value) {
	const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value ?? "");
	if (!match) return { hex: value ?? "", alpha: 100 };
	return { hex: match[1].toUpperCase(), alpha: match[2] ? Math.round((parseInt(match[2], 16) / 255) * 100) : 100 };
}

// The inverse: a hex (six digits, with or without #) and an opacity back to a colour string; opaque stays #rrggbb.
export function joinColour(hex, alpha) {
	const plain = hex.replace(/^#/, "");
	if (!/^[0-9a-f]{6}$/i.test(plain)) return hex;
	const base = `#${plain.toLowerCase()}`;
	return alpha >= 100 ? base : base + Math.round((Math.max(0, alpha) / 100) * 255).toString(16).padStart(2, "0");
}

// The glyph shown inside a number field in place of its name: X, Y, W, H for the Transform fields, else none.
export const GLYPHS = { x: "X", y: "Y", width: "W", height: "H" };
