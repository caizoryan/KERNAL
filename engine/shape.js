// The shape of a Document's parts, checked on Transactions that come from outside (a browser, an agent)
// before they touch a Document. Pure, DOM-free; used by server/document-engine.js.

const ROOTS = ["nodes", "edges", "components", "namedVersions"];
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isName = (value) => typeof value === "string" && value !== "";
const exactly = (value, keys) => isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => isName(value[key]));

const isSource = (from) => exactly(from, ["node", "output"]) || exactly(from, ["expression"]);
const isTarget = (to) => exactly(to, ["node", "input"]);
// `owner/name`
const isComponentName = (value) => typeof value === "string" && /^[^/\s]+\/[^/\s]+$/.test(value);

const checks = {
	nodes: {
		whole: (node) => isObject(node) && isComponentName(node.component) && isObject(node.data),
		fields: { component: isComponentName, data: isObject },
		what: "a node needs a component named owner/name and a data object",
	},
	edges: {
		whole: (edge) => isObject(edge) && isSource(edge.from) && isTarget(edge.to),
		fields: { from: isSource, to: isTarget },
		what: "an edge needs a from of { node, output } or { expression } and a to of { node, input }",
	},
};

// Throws unless `operations` are well formed: known type, a path into a known part of the Document made of
// names and indexes, and whole nodes and edges (or their component, data, from, to) of the right shape.
export function checkOperations(operations) {
	for (const { type, path, value } of operations) {
		if (!["set", "insert", "remove"].includes(type)) throw new Error(`unknown operation "${type}"`);
		if (Array.isArray(path) && path.length === 1 && path[0] === "namedVersions" && (type === "remove" || isObject(value))) continue;
		if (!Array.isArray(path) || path.length < 2 || !ROOTS.includes(path[0])) throw new Error(`an operation path must go into ${ROOTS.join(", ")}`);
		path.forEach((key, i) => {
			if (!(isName(key) || (i > 1 && Number.isInteger(key) && key >= 0))) throw new Error("a path is made of names and indexes");
		});
		const check = checks[path[0]];
		if (!check || type === "remove") continue;
		if (path.length === 2 && !check.whole(value)) throw new Error(check.what);
		if (path.length === 3 && check.fields[path[2]] && !check.fields[path[2]](value)) throw new Error(check.what);
	}
}

export function checkRename(rename) {
	if (rename !== undefined && !(isObject(rename) && isName(rename.from) && isName(rename.to))) throw new Error("a rename needs from and to node ids");
}
