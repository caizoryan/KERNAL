// Preview and commit field edits from a Frame Handle, the Inspector, or keyboard Nudge.
import { blockedHandleInputs, handleOperations, routeHandleEdits } from "../engine/handles.js";
import { clock } from "./clock.js";

export function handleEdit(store, evaluation, name) {
	let origin;
	let previewed = false;
	return (fields, { commit = false, cancel = false } = {}) => {
		if (cancel || !store.canEdit()) {
			if (previewed) store.preview(null);
			origin = undefined;
			previewed = false;
			return;
		}
		const document = store.base();
		const current = { evaluation: evaluation(), document };
		if (!document) return;
		origin ??= current;
		// Preview keeps the starting lens inputs. Commit uses current graph routing and stored
		// data so a concurrent rewire or edit to another part of a field stays intact.
		const from = commit ? current : origin;
		const routed = routeHandleEdits(from.evaluation, document, fields, { playing: clock.playing() });
		const ops = handleOperations(document, routed, (node) => current.evaluation?.results[node]?.component?.schema);
		if (commit) {
			origin = undefined;
			if (ops.length) store.transact(name, ops);
			else if (previewed) store.preview(null);
			previewed = false;
		} else {
			store.preview(ops.length ? ops : null);
			previewed = true;
		}
	};
}

export const blockedInputs = (store, evaluation, id) => blockedHandleInputs(evaluation(), store.document(), id, { playing: clock.playing() });
