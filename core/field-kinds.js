// Validation of schema field values by kind, for the kinds whose shape is more than a number or a
// string. Today that is "runs" (text.js): a list of styled slices of a text, each
// { text, weight?, fontStyle?, fill?, fontFamily?, fontSize?, leading? } holding only what differs
// from the node. DOM-free; shared by the agent tools (which reject a bad value before it is
// written) and the text component (which draws a malformed list as plain text).

const RUN_KEYS = {
	text: (value) => typeof value === "string",
	weight: (value) => Number.isFinite(value) && value >= 100 && value <= 900,
	fontStyle: (value) => value === "normal" || value === "italic",
	fill: (value) => typeof value === "string",
	fontFamily: (value) => typeof value === "string",
	fontSize: (value) => Number.isFinite(value) && value >= 0,
	leading: (value) => Number.isFinite(value) && value >= 0,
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

// null when `value` suits `field` (a component schema entry), else a sentence. Kinds without a rule here accept anything.
export function fieldError(field, value) {
	if (field?.kind === "runs") return runsError(value);
	return null;
}

// The first problem in `operations` writing a field of a validated kind, or null. A write is a set or
// insert at nodes (an object of nodes), nodes/<id>, nodes/<id>/data or nodes/<id>/data/<field>.
// `document` says which component an existing node is; `components` is the list (or id-keyed map)
// of components with their schemas.
export function operationsError(document, components, operations) {
	const list = Array.isArray(components) ? components : Object.values(components ?? {});
	const schemaOf = (id) => list.find((component) => component.id === id)?.schema ?? {};
	const componentOf = new Map(); // node id -> component, for nodes inserted by these operations too
	const check = (component, data) => {
		for (const [name, value] of Object.entries(data ?? {})) {
			const error = fieldError(schemaOf(component)[name], value);
			if (error) return `${name}: ${error}`;
		}
		return null;
	};
	for (const operation of operations ?? []) {
		if (operation?.type !== "set" && operation?.type !== "insert") continue;
		const { path, value } = operation;
		if (!Array.isArray(path) || path[0] !== "nodes") continue;
		const component = (id) => componentOf.get(id) ?? document?.nodes?.[id]?.component;
		let error = null;
		if (path.length === 1) {
			for (const [id, node] of Object.entries(value ?? {})) {
				componentOf.set(id, node?.component);
				error ??= check(node?.component, node?.data);
			}
		} else if (path.length === 2) {
			componentOf.set(path[1], value?.component);
			error = check(value?.component, value?.data);
		} else if (path[2] === "data" && path.length === 3) error = check(component(path[1]), value);
		else if (path[2] === "data" && path.length === 4) error = check(component(path[1]), { [path[3]]: value });
		if (error) return error;
	}
	return null;
}
