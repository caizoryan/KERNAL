// The bridge between a live text-editing session (app/text-editor/session.js) and the Inspector (ticket 08).
// While a text node is edited, the session publishes { owner, node, selectionStyles, apply }: the styles the
// selection (or caret) has, `{ field: [values] }` with `undefined` where no run sets the field, and
// `apply(field, value, base)` to style the selection. The Inspector then shows those values for that node's
// style fields instead of the node's own. DOM-free; the Inspector wraps it in a signal.
import { STYLE_FIELDS } from "./runs.js";

let current = null;
const listeners = new Set();

export const textEditing = () => current;
export const onTextEditing = (listener) => (listeners.add(listener), () => listeners.delete(listener));
export function setTextEditing(next) {
	current = next;
	for (const listener of [...listeners]) listener(current);
}
// Ends the published state, but only if `owner` still holds it.
export const clearTextEditing = (owner) => current?.owner === owner && setTextEditing(null);

// inspect()'s `entries` for the edited node, its style rows replaced by the selection's values. A value no run sets
// is the node's own (the row's value); equal values share a row, and the node's other rows (in a multi-selection)
// stay. Each new row is { value, nodes: [node], wired: false, selection: true, base } where `base` is the node's own
// value, which `apply` needs. A wired field keeps its row: it has no node value to style over.
export function withSelectionStyles(entries, editing) {
	if (!editing) return entries;
	return entries.map((entry) => {
		if (!STYLE_FIELDS.includes(entry.name)) return entry;
		const own = entry.rows.find((row) => row.nodes.includes(editing.node));
		const values = editing.selectionStyles?.[entry.name];
		if (!own || own.wired || !values?.length) return entry;
		const others = entry.rows
			.map((row) => (row === own ? { ...row, nodes: row.nodes.filter((id) => id !== editing.node) } : row))
			.filter((row) => row.nodes.length);
		const shown = [];
		for (const value of values) {
			const effective = value === undefined ? own.value : value;
			if (!shown.includes(effective)) shown.push(effective);
		}
		return { ...entry, rows: [...shown.map((value) => ({ value, nodes: [editing.node], wired: false, selection: true, base: own.value })), ...others] };
	});
}
