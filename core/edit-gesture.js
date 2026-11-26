// One edit gesture for node data: from its first live value to its committed Transaction.
//
// A gesture's live edits show on top of the Document, so whether a field is already stored
// (`set`) or not (`insert`) is decided once, from the Document as it was when the gesture began,
// and kept to its final edit. Live values call `preview(operations)`; the final value calls
// `transact(name, operations)` once. A gesture that ends having changed nothing calls
// `preview(null)` and commits nothing. The state is forgotten when the gesture ends.
//
// DOM-free: `document` is a function returning the current Document; `preview` and `transact`
// are the channel's.
//
//   editGesture({ document, preview, transact }) → {
//     node(id)       → (fields, live, extra = [], name?) one node (a Control, Display or Handle)
//     node(id).field → (field, value, live)              one field of that node
//     node(id).cancel → ()                               end the gesture, commit nothing
//     nodes(name?)   → (fieldsByNode, live)               a group move or nudge
//     row(field)     → (nodes, value, live)               an Inspector row: one value on several nodes
//   }
//
// Each call to node, nodes or row starts its own gesture memory; keep the function it returns for
// the whole drag.
import { reconcileTextFields } from "./runs.js";

export function editGesture({ document, preview, transact, route = (fields) => fields }) {
	// One gesture's memory: the Document at its first call and the set-or-insert choices.
	const memory = () => {
		let base = null;
		let types = {};
		let routeState = new Map();
		return {
			operations(fieldsByNode) {
				base ??= document();
				return Object.entries(route(fieldsByNode, base, routeState))
					.filter(([node]) => base.nodes[node])
					.flatMap(([node, fields]) =>
						Object.entries(reconcileTextFields(base.nodes[node].data, fields)).map(([field, value]) => {
							types[`${node}\n${field}`] ??= field in (base.nodes[node].data ?? {}) ? "set" : "insert";
							return { type: types[`${node}\n${field}`], path: ["nodes", node, "data", field], value };
						}),
					);
			},
			forget() {
				base = null;
				types = {};
				routeState = new Map();
			},
		};
	};

	// Live: preview. Final: forget, then commit (or clear the preview when there is nothing).
	const run = (state, operations, live, name) => {
		if (live) return preview(operations);
		state.forget();
		if (operations.length) transact(name, operations);
		else preview(null);
	};

	const node = (id) => {
		const state = memory();
		const edit = (fields, live, extra = [], name = `set ${Object.keys(fields).join(" and ")}`) =>
			run(state, [...state.operations({ [id]: fields }), ...extra], live, name);
		edit.field = (field, value, live) => edit({ [field]: value }, live, [], `set ${field}`);
		// Ends the gesture with nothing committed, its preview cleared (an Escape mid-edit).
		edit.cancel = () => {
			state.forget();
			preview(null);
		};
		return edit;
	};

	const nodes = (name) => {
		const state = memory();
		return (fieldsByNode, live) => {
			const ids = Object.keys(fieldsByNode);
			run(state, state.operations(fieldsByNode), live, name ?? (ids.length === 1 ? `move ${ids[0]}` : `move ${ids.length} nodes`));
		};
	};

	const row = (field) => {
		const state = memory();
		return (ids, value, live) => run(state, state.operations(Object.fromEntries(ids.map((id) => [id, { [field]: value }]))), live, `set ${field}`);
	};

	return { node, nodes, row };
}
