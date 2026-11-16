// The Document's `components` section (ADR 0018, 0019): `{ "owner/name": versionId }`, the Component
// version of each component the Document uses. A node's `component` is an `owner/name`. Changing the
// section is an ordinary Transaction, so it undoes and merges like any other edit. DOM-free.
//
// A Document with no section (one made before components had owners) still uses bare names; nothing here
// touches it.

const SECTION = "components";

export const isOwned = (component) => typeof component === "string" && component.includes("/");

// The name without its owner: "core/frame" -> "frame". A bare name is its own.
export const componentName = (component) => component.slice(component.lastIndexOf("/") + 1);

// Looks a component up by name for code that needs one particular Core component (the Frame):
// "core/<name>" when components carry owners, the bare name for a Document without owners.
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

// A bare name that Core has ("rect") as the Core component it means ("core/rect"); anything else as is.
const ownedCoreName = (component, latest) =>
	typeof component === "string" && !isOwned(component) && latest?.[`core/${component}`] !== undefined ? `core/${component}` : component;

// `transaction` with every node it places or re-points by a bare Core name ("rect") named by its owner
// ("core/rect"). Agents, and older Documents, name components bare; where components are
// versions an unowned name matches nothing and the node shows as an unknown component.
export function withOwnedCoreNames(transaction, latest) {
	let changed = false;
	const operations = transaction.operations.map((operation) => {
		const { type, path, value } = operation;
		if (path?.[0] !== "nodes") return operation;
		if (type === "insert" && path.length === 2 && value && typeof value === "object") {
			const component = ownedCoreName(value.component, latest);
			if (component === value.component) return operation;
			changed = true;
			return { ...operation, value: { ...value, component } };
		}
		if (type === "set" && path.length === 3 && path[2] === "component") {
			const component = ownedCoreName(value, latest);
			if (component === value) return operation;
			changed = true;
			return { ...operation, value: component };
		}
		return operation;
	});
	return changed ? { ...transaction, operations } : transaction;
}

// The Operations that repair a Document whose nodes name Core components bare: each such node named
// by its owner, and the Document made to hold the newest Core version of each. Empty when nothing needs it.
export function repairBareCoreNames(document, latest) {
	const operations = [];
	for (const [id, node] of Object.entries(document?.nodes ?? {})) {
		const component = ownedCoreName(node?.component, latest);
		if (component !== node?.component) operations.push({ type: "set", path: ["nodes", id, "component"], value: component });
	}
	return operations.length ? withHeldComponents(document, { operations }, latest).operations : [];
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
