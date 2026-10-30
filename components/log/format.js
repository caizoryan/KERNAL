// How log shows one value: numbers to two decimal places, strings as they are, everything else as
// indented JSON, cut at LIMIT characters.

const LIMIT = 4000;

export function format(value) {
	const text =
		typeof value === "string" ? value
		: typeof value === "number" ? String(Number(value.toFixed(2)))
		: value === undefined ? "undefined"
		: JSON.stringify(value, (_, v) => (typeof v === "number" ? Number(v.toFixed(2)) : v), 2) ?? String(value);
	return text.length > LIMIT ? `${text.slice(0, LIMIT)}\n… ${text.length - LIMIT} more characters` : text;
}
