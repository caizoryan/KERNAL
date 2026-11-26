// Runs (styled slices of a text, see GLOSSARY.md and ADR 0031) kept in step with a node's plain
// `text`. DOM-free, shared by the browser (the Inspector's edit gesture) and Node (agent tools).
//
//   normalizeRuns(runs)             → runs with empty ones dropped and equal-styled neighbours joined
//   applyTextEdit(runs, newText)    → runs for newText: only the changed range is replaced
//   reconcileTextFields(data, fields, { refuse }) → fields with `text` and `runs` agreeing
//   reconcileOperations(document, components, operations) → operations, text and runs agreeing
//   slicesOverriding(runs, name, value) → how many runs give `name` a value other than `value`
//   STYLE_FIELDS                    → the node fields a run may override
import { runsError } from "./field-kinds.js";

export const STYLE_FIELDS = ["fontSize", "leading", "fontFamily", "fill", "weight", "fontStyle"];

export const runsText = (runs) => runs.map((run) => run.text).join("");

const styleOf = ({ text, ...style }) => Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined));
const sameStyle = (a, b) => {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

export function normalizeRuns(runs) {
	const out = [];
	for (const run of runs ?? []) {
		if (!run.text) continue;
		const style = styleOf(run);
		const last = out[out.length - 1];
		if (last && sameStyle(styleOf(last), style)) last.text += run.text;
		else out.push({ ...style, text: run.text });
	}
	return out;
}

// The text changed from the runs' own to `newText`: a common prefix and suffix are kept, the
// middle replaced. Inserted text takes the style of the character before it (the first run's
// at offset 0). Runs that are empty give back [].
export function applyTextEdit(runs, newText) {
	if (!runs?.length) return [];
	const old = runsText(runs);
	newText = String(newText);
	// Each old character's style, so unchanged characters keep theirs wherever they end up.
	const styles = runs.flatMap((run) => Array.from({ length: run.text.length }, () => styleOf(run)));
	// A common start is kept as it is; the rest is diffed character by character, so two edits in
	// one write (a word inserted mid-text and a full stop at the end) each keep the styles around
	// them. A very long rest falls back to keeping the common end too and replacing the middle whole.
	let prefix = 0;
	const most = Math.min(old.length, newText.length);
	while (prefix < most && old[prefix] === newText[prefix]) prefix++;
	let suffix = 0;
	if ((old.length - prefix) * (newText.length - prefix) > 4e6) {
		while (suffix < most - prefix && old[old.length - 1 - suffix] === newText[newText.length - 1 - suffix]) suffix++;
	}
	const oldMid = old.slice(prefix, old.length - suffix);
	const newMid = newText.slice(prefix, newText.length - suffix);
	const ops = suffix ? [...oldMid].map(() => "-").concat([...newMid].map(() => "+")) : diffChars(oldMid, newMid);
	const out = [];
	for (let i = 0; i < prefix; i++) out.push({ ...styles[i], text: old[i] });
	// Inserted text takes the style of the character before it; text replacing a deleted stretch
	// takes the style of that stretch's first character, as typing over a selection does.
	let before = prefix > 0 ? styles[prefix - 1] : styles[0] ?? {};
	let replaced = null;
	let o = prefix;
	let n = prefix;
	for (const op of ops) {
		if (op === "=") {
			out.push({ ...(before = styles[o++]), text: newText[n++] });
			replaced = null;
		} else if (op === "-") {
			replaced ??= styles[o];
			o++;
		}
		else out.push({ ...(replaced ?? before), text: newText[n++] });
	}
	for (let i = old.length - suffix; i < old.length; i++) out.push({ ...styles[i], text: old[i] });
	return normalizeRuns(out);
}

// The shortest edit turning `a` into `b`, as "=" (keep), "-" (delete from a) and "+" (insert from b),
// from a longest common subsequence table.
function diffChars(a, b) {
	const rows = a.length + 1;
	const cols = b.length + 1;
	const table = new Uint32Array(rows * cols);
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--)
			table[i * cols + j] = a[i] === b[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
	const ops = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) (ops.push("="), i++, j++);
		else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) (ops.push("-"), i++);
		else (ops.push("+"), j++);
	}
	while (i++ < a.length) ops.push("-");
	while (j++ < b.length) ops.push("+");
	return ops;
}

const validList = (runs) => Array.isArray(runs) && runs.length > 0 && !runsError(runs);

// `fields` (a patch of a node's data) with `text` and `runs` in agreement. Writing runs sets text
// to their concatenation; writing text alone diffs it into the node's existing runs. Both given
// but disagreeing: `refuse` throws, else the runs win.
export function reconcileTextFields(data, fields, { refuse = false } = {}) {
	const hasText = typeof fields?.text === "string";
	if ("runs" in (fields ?? {})) {
		if (!validList(fields.runs)) return fields;
		const runs = normalizeRuns(fields.runs);
		const text = runsText(runs);
		if (hasText && fields.text !== text && refuse) throw new Error("text and runs disagree: text must be the concatenation of the runs' text (or set only one of them)");
		return { ...fields, runs, text };
	}
	if (hasText && validList(data?.runs)) return { ...fields, runs: applyTextEdit(data.runs, fields.text) };
	return fields;
}

// How many of `runs` give the node field `name` a value other than `value`.
export const slicesOverriding = (runs, name, value) =>
	validList(runs) ? runs.filter((run) => run[name] !== undefined && run[name] !== value).length : 0;

// `operations` with every node's text and runs in agreement (the agent's transaction). Throws when
// one call sets both and they disagree. A write of only `text` or only `runs` to one field of an existing
// node gets an operation for the other after it; whole nodes and whole data objects are fixed in place.
export function reconcileOperations(document, components, operations) {
	if (!Array.isArray(operations)) return operations;
	const list = Array.isArray(components) ? components : Object.values(components ?? {});
	const hasBoth = (id) => {
		const schema = list.find((component) => component.id === document?.nodes?.[id]?.component)?.schema;
		return !!schema?.text && schema?.runs?.kind === "runs";
	};
	const fieldWrites = new Map(); // node id -> { text, runs } last values written as single fields
	for (const op of operations) {
		const { path, value } = op ?? {};
		if ((op?.type === "set" || op?.type === "insert") && Array.isArray(path) && path.length === 4 && path[0] === "nodes" && path[2] === "data" && (path[3] === "text" || path[3] === "runs"))
			fieldWrites.set(path[1], { ...fieldWrites.get(path[1]), [path[3]]: value });
	}
	const out = [];
	for (const op of operations) {
		out.push(op);
		if (op?.type !== "set" && op?.type !== "insert") continue;
		const { path, value } = op;
		if (!Array.isArray(path) || path[0] !== "nodes") continue;
		const last = out.length - 1;
		if (path.length === 1 && value && typeof value === "object")
			out[last] = { ...op, value: Object.fromEntries(Object.entries(value).map(([id, node]) => [id, node?.data ? { ...node, data: reconcileTextFields({}, node.data, { refuse: true }) } : node])) };
		else if (path.length === 2 && value?.data) out[last] = { ...op, value: { ...value, data: reconcileTextFields({}, value.data, { refuse: true }) } };
		else if (path.length === 3 && path[2] === "data" && value && typeof value === "object") out[last] = { ...op, value: reconcileTextFields({}, value, { refuse: true }) };
		else if (path.length === 4 && path[2] === "data" && (path[3] === "text" || path[3] === "runs") && hasBoth(path[1])) {
			const id = path[1];
			const writes = fieldWrites.get(id);
			const data = document.nodes[id].data ?? {};
			if ("text" in writes && "runs" in writes) {
				// Both set singly: they must agree (checked on the last operation of the pair).
				if (validList(writes.runs) && writes.text !== runsText(writes.runs)) throw new Error("text and runs disagree: text must be the concatenation of the runs' text (or set only one of them)");
				continue;
			}
			const patch = reconcileTextFields(data, { [path[3]]: value });
			const other = path[3] === "text" ? "runs" : "text";
			if (!(other in patch)) continue;
			const type = other in data ? "set" : "insert";
			if (other === "runs") out[last] = op;
			out.push({ type, path: ["nodes", id, "data", other], value: patch[other] });
		}
	}
	return out;
}
