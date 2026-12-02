// Expressions (ADR 0029): the text after `=` in an input's Inspector row, stored as an edge
// `from: { expression }`. DOM-free and pure. Our own tokenizer and parser, never JavaScript's eval,
// so an Expression reaches nothing but its References.
//
//   expression := sum
//   sum        := product (("+" | "-") product)*
//   product    := unary (("*" | "/" | "%") unary)*
//   unary      := ("-" | "+") unary | power
//   power      := primary ("^" unary)?             (right-associative; -2^2 is -4)
//   primary    := number | "text" | #colour | @reference | pi | name "(" arguments ")" | "(" expression ")"
//
// A Reference is `@node.output` or, for a node's field (a Field Reference), `#node.field`. A name is letters, digits, `_` and `-` (node ids look
// like `circle-1a2b3c4d`), an output letters, digits and `_`; anything else is quoted: `@"my node".x`.

import { hslToRgb, parseColour, toHex } from "./colour.js";

export class ExpressionError extends Error {
	constructor(message, at, reason = "syntax") {
		super(message);
		this.at = at;
		this.reason = reason;
	}
}

// An edge's source is an Expression when it carries `expression` text.
export const isExpressionSource = (from) => from?.expression !== undefined;

const NAME = /[A-Za-z0-9_-]/;
const OUTPUT = /[A-Za-z0-9_]/;
const WORD = /[A-Za-z_]/;

// The tokens of `text`, each { type, start, end, ... }: number (value), string (value), colour
// (value), ref (ref), word (name), op (value). Throws an ExpressionError at the first character it
// can't read.
export function tokenize(text) {
	const tokens = [];
	let i = 0;
	const quoted = () => {
		let value = "";
		const start = i++;
		while (i < text.length && text[i] !== '"') {
			if (text[i] === "\\" && i + 1 < text.length) i++;
			value += text[i++];
		}
		if (text[i] !== '"') throw new ExpressionError("unclosed quote", start);
		i++;
		return value;
	};
	const run = (pattern) => {
		const start = i;
		while (i < text.length && pattern.test(text[i])) i++;
		return text.slice(start, i);
	};
	// `#name.field` is a Field Reference; `#` without a dot after its name is a colour.
	const fieldReference = () => {
		const start = i++;
		const name = text[i] === '"' ? quoted() : run(NAME);
		if (name === "" || text[i] !== ".") return (i = start), false;
		i++;
		const field = text[i] === '"' ? quoted() : run(OUTPUT);
		if (field === "") throw new ExpressionError(`a field after #${name}.`, start);
		tokens.push({ type: "ref", ref: { node: name, field }, start, end: i });
		return true;
	};
	while (i < text.length) {
		const c = text[i];
		const start = i;
		if (/\s/.test(c)) i++;
		else if (/[0-9.]/.test(c)) {
			const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(i));
			if (!match) throw new ExpressionError(`unexpected "${c}"`, i);
			i += match[0].length;
			tokens.push({ type: "number", value: Number(match[0]), start, end: i });
		} else if (c === '"') tokens.push({ type: "string", value: quoted(), start, end: i });
		else if (c === "#" && fieldReference()) continue;
		else if (c === "#") {
			i++;
			const digits = run(/[0-9a-fA-F]/);
			if (![3, 4, 6, 8].includes(digits.length)) throw new ExpressionError("a colour is #rgb, #rgba, #rrggbb or #rrggbbaa", start);
			tokens.push({ type: "colour", value: `#${digits.toLowerCase()}`, start, end: i });
		} else if (c === "@") {
			i++;
			const name = text[i] === '"' ? quoted() : run(NAME);
			if (name === "") throw new ExpressionError("a name after @", start);
			if (text[i] !== ".") throw new ExpressionError(`an output after @${name} (@${name}.output)`, start);
			i++;
			const output = text[i] === '"' ? quoted() : run(OUTPUT);
			if (output === "") throw new ExpressionError(`an output after @${name}.`, start);
			tokens.push({ type: "ref", ref: { node: name, output }, start, end: i });
		} else if (WORD.test(c)) tokens.push({ type: "word", name: run(/[A-Za-z0-9_]/), start, end: i });
		else if ("+-*/%^(),".includes(c)) tokens.push({ type: "op", value: c, start, end: ++i });
		else throw new ExpressionError(`unexpected "${c}"`, i);
	}
	return tokens;
}

// The functions an Expression may call, each with how many arguments it takes ([least, most]).
const FUNCTIONS = {
	min: [1, Infinity],
	max: [1, Infinity],
	abs: [1, 1],
	round: [1, 1],
	floor: [1, 1],
	ceil: [1, 1],
	sqrt: [1, 1],
	sin: [1, 1],
	cos: [1, 1],
	rgb: [3, 4],
	hsl: [3, 4],
	mix: [3, 3],
	alpha: [2, 2],
};
const CONSTANTS = { pi: Math.PI };

// The syntax tree of `text`, or an ExpressionError at the first thing that doesn't fit. Nodes are
// { type: "number" | "string" | "colour", value }, { type: "ref", ref }, { type: "constant", name },
// { type: "call", name, args }, { type: "unary", op, arg } and { type: "binary", op, left, right }.
export function parseExpression(text) {
	const tokens = tokenize(text);
	let at = 0;
	const peek = () => tokens[at];
	const where = () => peek()?.start ?? text.length;
	const isOp = (...values) => peek()?.type === "op" && values.includes(peek().value);
	const expect = (value) => {
		if (!isOp(value)) throw new ExpressionError(peek() ? `expected "${value}"` : `expected "${value}" at the end`, where());
		at++;
	};
	const sum = () => {
		let left = product();
		while (isOp("+", "-")) left = { type: "binary", op: tokens[at++].value, left, right: product() };
		return left;
	};
	const product = () => {
		let left = unary();
		while (isOp("*", "/", "%")) left = { type: "binary", op: tokens[at++].value, left, right: unary() };
		return left;
	};
	const unary = () => (isOp("-", "+") ? { type: "unary", op: tokens[at++].value, arg: unary() } : power());
	const power = () => {
		const base = primary();
		if (!isOp("^")) return base;
		at++;
		return { type: "binary", op: "^", left: base, right: unary() };
	};
	const primary = () => {
		const token = peek();
		if (!token) throw new ExpressionError(tokens.length ? "unfinished expression" : "an empty expression", text.length);
		at++;
		if (token.type === "number" || token.type === "string" || token.type === "colour") return { type: token.type, value: token.value };
		if (token.type === "ref") return { type: "ref", ref: token.ref };
		if (token.type === "word") {
			if (isOp("(")) {
				const arity = FUNCTIONS[token.name];
				if (!arity) throw new ExpressionError(`no function "${token.name}"`, token.start);
				at++;
				const args = [];
				if (!isOp(")")) {
					args.push(sum());
					while (isOp(",")) at++, args.push(sum());
				}
				expect(")");
				if (args.length < arity[0] || args.length > arity[1]) {
					const wanted = arity[0] === arity[1] ? arity[0] : arity[1] === Infinity ? `at least ${arity[0]}` : `${arity[0]} or ${arity[1]}`;
					throw new ExpressionError(`${token.name} takes ${wanted} argument${wanted === 1 ? "" : "s"}`, token.start);
				}
				return { type: "call", name: token.name, args };
			}
			if (token.name in CONSTANTS) return { type: "constant", name: token.name };
			throw new ExpressionError(FUNCTIONS[token.name] ? `${token.name} needs "("` : `unknown name "${token.name}" (a Reference starts with @)`, token.start);
		}
		if (token.value === "(") {
			const inner = sum();
			expect(")");
			return inner;
		}
		throw new ExpressionError(`unexpected "${token.value}"`, token.start);
	};
	const tree = sum();
	if (peek()) throw new ExpressionError(`unexpected "${text.slice(peek().start, peek().end)}"`, peek().start);
	return tree;
}

// `text` parsed, remembered: { tree } or { error }. Evaluation asks for the same few texts often.
const parsed = new Map();
export function parseCached(text) {
	let found = parsed.get(text);
	if (!found) {
		try {
			found = { tree: parseExpression(text) };
		} catch (error) {
			if (!(error instanceof ExpressionError)) throw error;
			found = { error };
		}
		if (parsed.size > 1000) parsed.clear();
		parsed.set(text, found);
	}
	return found;
}

// The error that stops `text` parsing, or null when it parses.
export const expressionError = (text) => (typeof text === "string" ? parseCached(text).error ?? null : new ExpressionError("an expression is text", 0));

// The References in `text`, in the order they appear, each { node, output } or { node, field }
// (repeats kept). Text that doesn't tokenize has none.
export function expressionReferences(text) {
	try {
		return tokenize(String(text)).filter((token) => token.type === "ref").map((token) => token.ref);
	} catch {
		return [];
	}
}

const quote = (name) => JSON.stringify(name);

// A Reference as Expression text: `@name.output` or `#name.field`, quoting what isn't plain.
export function formatReference(ref) {
	const name = (value, pattern) => ([...value].every((c) => pattern.test(c)) && value !== "" ? value : quote(value));
	return ref.field !== undefined ? `#${name(ref.node, NAME)}.${name(ref.field, OUTPUT)}` : `@${name(ref.node, NAME)}.${name(ref.output, OUTPUT)}`;
}

// `text` with each Reference `change(ref)` returns a new one for rewritten, the rest of the text as
// it was. `change` returns the Reference unchanged (or nothing) to leave it. Text that doesn't
// tokenize is returned as it is.
export function rewriteReferences(text, change) {
	let tokens;
	try {
		tokens = tokenize(text);
	} catch {
		return text;
	}
	let out = "";
	let from = 0;
	for (const token of tokens) {
		if (token.type !== "ref") continue;
		const next = change(token.ref);
		if (!next || sameReference(next, token.ref)) continue;
		out += text.slice(from, token.start) + formatReference(next);
		from = token.end;
	}
	return out + text.slice(from);
}

export const sameReference = (a, b) => a.node === b.node && a.output === b.output && a.field === b.field;

// `text` with every Reference to node `from` pointing at `to` instead.
export const renameInExpression = (text, from, to) => rewriteReferences(text, (ref) => (ref.node === from ? { ...ref, node: to } : ref));

const kindError = (message) => new ExpressionError(message, undefined, "kind");
const isNumber = (value) => typeof value === "number";
const numbers = (name, args) => {
	for (const arg of args) if (!isNumber(arg)) throw kindError(`${name} takes numbers`);
	return args;
};
const colourOf = (name, value) => {
	const parsed = parseColour(value);
	if (!parsed) throw kindError(`${name} takes colours as #hex, rgb() or hsl()`);
	return parsed;
};
// A number joined to text, as people write it: no trailing zeros, no exponent for ordinary sizes.
const asText = (value) => (isNumber(value) ? String(Number(value.toFixed(10))) : value);

const CALLS = {
	min: (args) => Math.min(...numbers("min", args)),
	max: (args) => Math.max(...numbers("max", args)),
	abs: (args) => Math.abs(...numbers("abs", args)),
	round: (args) => Math.round(...numbers("round", args)),
	floor: (args) => Math.floor(...numbers("floor", args)),
	ceil: (args) => Math.ceil(...numbers("ceil", args)),
	sqrt: (args) => Math.sqrt(...numbers("sqrt", args)),
	sin: (args) => Math.sin(...numbers("sin", args)),
	cos: (args) => Math.cos(...numbers("cos", args)),
	// rgb(0–255, 0–255, 0–255, alpha 0–1) and hsl(0–360, 0–100, 0–100, alpha 0–1), as hex.
	rgb: (args) => {
		const [r, g, b, a = 1] = numbers("rgb", args);
		return toHex({ r, g, b, a });
	},
	hsl: (args) => {
		const [h, s, l, a = 1] = numbers("hsl", args);
		return toHex({ ...hslToRgb({ h: ((h % 360) + 360) % 360, s: clamp(s, 0, 100), l: clamp(l, 0, 100) }), a });
	},
	// mix(a, b, t): t = 0 is a, 1 is b, every channel (alpha too) in between.
	mix: ([a, b, t]) => {
		const [from, to] = [colourOf("mix", a), colourOf("mix", b)];
		if (!isNumber(t)) throw kindError("mix takes an amount as its third argument");
		const at = (key) => from[key] + (to[key] - from[key]) * t;
		return toHex({ r: at("r"), g: at("g"), b: at("b"), a: at("a") });
	},
	alpha: ([colour, a]) => {
		if (!isNumber(a)) throw kindError("alpha takes an amount as its second argument");
		return toHex({ ...colourOf("alpha", colour), a });
	},
};
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// The value of a parsed Expression. `lookup(ref)` gives a Reference's value; while any Reference has
// none (undefined), neither has the Expression. Throws an ExpressionError with reason `kind` when
// an operator or function is given values it can't take.
export function evaluateExpression(tree, lookup) {
	const missing = Symbol("no value");
	const value = (node) => {
		switch (node.type) {
			case "number":
			case "string":
			case "colour":
				return node.value;
			case "constant":
				return CONSTANTS[node.name];
			case "ref": {
				const found = lookup(node.ref);
				if (found === undefined) throw missing;
				return found;
			}
			case "unary": {
				const arg = value(node.arg);
				if (!isNumber(arg)) throw kindError(`${node.op} takes a number`);
				return node.op === "-" ? -arg : arg;
			}
			case "call":
				return CALLS[node.name](node.args.map(value));
			case "binary": {
				const [left, right] = [value(node.left), value(node.right)];
				if (node.op === "+" && (typeof left === "string" || typeof right === "string")) {
					if (![left, right].every((side) => typeof side === "string" || isNumber(side))) throw kindError("+ joins text and numbers only");
					return asText(left) + asText(right);
				}
				if (!isNumber(left) || !isNumber(right)) throw kindError(`${node.op} takes numbers`);
				switch (node.op) {
					case "+": return left + right;
					case "-": return left - right;
					case "*": return left * right;
					case "/": return left / right;
					case "%": return left % right;
					case "^": return left ** right;
				}
			}
		}
		throw new ExpressionError(`unknown expression part "${node.type}"`);
	};
	try {
		return value(tree);
	} catch (error) {
		if (error === missing) return undefined;
		throw error;
	}
}

// Whether the Expression is a bare Reference (`@node.output` / `#node.field`): such a value passes
// straight through, of any kind (marks, lists...), with no arithmetic.
export const isBareReference = (tree) => tree?.type === "ref";

// Whether a value can fill an input of `kind`, as { value } (converted: a number into a string input
// becomes text) or { reason }: `kind` for the wrong kind, `value` for a number that isn't finite.
// An input declaring no kind takes anything. With `bare` (a bare Reference), kinds other than number,
// string and colour take the value as it is; arithmetic results take only number, string and colour.
export function fitExpressionValue(value, kind, bare = false) {
	if (kind === undefined) return { value };
	if (kind === "number") return isNumber(value) ? (Number.isFinite(value) ? { value } : { reason: "value" }) : { reason: "kind" };
	if (kind === "string") {
		if (typeof value === "string") return { value };
		return isNumber(value) ? (Number.isFinite(value) ? { value: asText(value) } : { reason: "value" }) : { reason: "kind" };
	}
	if (kind === "colour") return typeof value === "string" && (parseColour(value) || /^[a-z]+$/i.test(value.trim())) ? { value } : { reason: "kind" };
	return bare ? { value } : { reason: "kind" };
}

// The kinds arithmetic can fill.
export const EXPRESSION_KINDS = ["number", "string", "colour"];
