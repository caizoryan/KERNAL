// Styled Runs and reconciliation for the text component.

const RUN_KEYS = {
	text: (value) => typeof value === "string",
	weight: (value) => Number.isFinite(value) && value >= 100 && value <= 900,
	fontStyle: (value) => value === "normal" || value === "italic",
	fill: (value) => typeof value === "string",
	fontFamily: (value) => typeof value === "string",
	fontSize: (value) => Number.isFinite(value) && value >= 0,
	leading: (value) => Number.isFinite(value) && value >= 0,
	letterSpacing: (value) => Number.isFinite(value),
};

// null when `runs` is a valid list, else a sentence saying what is wrong.
export function runsError(runs) {
	if (!Array.isArray(runs)) return "runs must be a list";
	for (const [i, run] of runs.entries()) {
		if (run === null || typeof run !== "object" || Array.isArray(run)) return `runs[${i}] must be an object`;
		if (typeof run.text !== "string") return `runs[${i}].text must be a string`;
		for (const [key, value] of Object.entries(run)) {
			if (!(key in RUN_KEYS)) return `runs[${i}] has "${key}"; allowed: ${Object.keys(RUN_KEYS).join(", ")}`;
			if (value !== undefined && !RUN_KEYS[key](value)) return `runs[${i}].${key} is invalid`;
		}
	}
	return null;
}

export const STYLE_FIELDS = ["fontSize", "leading", "letterSpacing", "fontFamily", "fill", "weight", "fontStyle"];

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
	const ops = (old.length - prefix) * (newText.length - prefix) > 4e6 ? Array(oldMid.length).fill("-").concat(Array(newMid.length).fill("+")) : diffChars(oldMid, newMid);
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

