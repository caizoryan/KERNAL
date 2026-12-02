// The Outline's tree items: pure, so it is tested without the DOM. Used by app/outline.js.
import { containerIndex } from "../engine/index.js";

export const GROUPS = ["none", "container", "component"];
export const SORTS = ["document", "name", "component"];

// The tree's items. Group "container" nests a Container's members under it, "component" files nodes under their component
// (folders have a `group:` value), "none" lists them flat. Sort orders nodes by Document order, id, or component.
export function outlineItems(document, components, { group = "container", sort = "document" } = {}) {
	const nodes = document.nodes ?? {};
	const index = containerIndex(document, components);
	const order = { document: () => 0, name: (a, b) => a.localeCompare(b), component: (a, b) => nodes[a].component.localeCompare(nodes[b].component) || a.localeCompare(b) }[sort];
	const sorted = (ids) => (sort === "document" ? ids : [...ids].sort(order));
	const label = (id) => `${id}  ${nodes[id].component.split("/").pop()}`;
	const ids = Object.keys(nodes);
	if (group === "component") {
		return [...new Set(sorted(ids).map((id) => nodes[id].component))].sort().map((component) => ({ value: `group:${component}`, label: component, children: sorted(ids.filter((id) => nodes[id].component === component)).map((id) => ({ value: id, label: label(id) })) }));
	}
	if (group === "none") return sorted(ids).map((id) => ({ value: id, label: label(id) }));
	const item = (id) => {
		const members = sorted(index.membersOf(id));
		return { value: id, label: label(id), ...(members.length && { children: members.map(item) }) };
	};
	return sorted(ids.filter((id) => index.containerOf(id) === null)).map(item);
}
