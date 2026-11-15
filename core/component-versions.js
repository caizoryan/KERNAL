// The Document's `components` section (ADR 0018, 0019): `{ "owner/name": versionId }`, the Component
// version of each component the Document uses. A node's `component` is an `owner/name`. Changing the
// section is an ordinary Transaction, so it undoes and merges like any other edit. DOM-free.
//
// Documents on the Node server still use bare names (no owner) and have no section; nothing here
// touches them.

const SECTION = "components";

export const isOwned = (component) => typeof component === "string" && component.includes("/");

// The name without its owner: "core/frame" -> "frame". A bare name is its own.
export const componentName = (component) => component.slice(component.lastIndexOf("/") + 1);

// Looks a component up by name for code that needs one particular Core component (the Frame):
// "core/<name>" when components carry owners, the bare name on the Node server.
export const findComponent = (components, name) => components[`core/${name}`] ?? components[name];

// True when `component` is the Core component `name`, however the Document names it.
export const isCore = (component, name) => component === name || component === `core/${name}`;

// The Operations that make `document` hold `version` of `component`: creates the section in a
// Document made before it existed, inserts a component not yet held, and sets (swaps or updates)
// one that is. Nothing when it already holds that version.
export function holdComponent(document, component, version) {
	const held = document[SECTION];
	if (held === undefined) return [{ type: "insert", path: [SECTION], value: { [component]: version } }];
	if (!(component in held)) return [{ type: "insert", path: [SECTION, component], value: version }];
	return held[component] === version ? [] : [{ type: "set", path: [SECTION, component], value: version }];
}

// `transaction` plus what it takes for `document` to hold every owned component its nodes come to
// use: each one not yet held is held at `latest[component]`. A component with no latest version is
// not held (it will show as missing, like any unknown component).
export function withHeldComponents(document, transaction, latest) {
	const used = new Set();
	for (const { type, path, value } of transaction.operations) {
		if (path[0] !== "nodes") continue;
		if (type === "insert" && path.length === 2 && isOwned(value?.component)) used.add(value.component);
		else if (type === "set" && path.length === 3 && path[2] === "component" && isOwned(value)) used.add(value);
	}
	const operations = [];
	let section = document;
	for (const component of used) {
		if (section[SECTION]?.[component] !== undefined || latest?.[component] === undefined) continue;
		operations.push(...holdComponent(section, component, latest[component]));
		section = { [SECTION]: { ...section[SECTION], [component]: latest[component] } };
	}
	return operations.length ? { ...transaction, operations: [...transaction.operations, ...operations] } : transaction;
}
