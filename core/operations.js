// Operations: the primitive changes to a Document (set, insert, remove at a path).
// Shared by the server (authoritative) and the browser (optimistic). DOM-free.

export function applyTransaction(document, transaction) {
	const next = structuredClone(document);
	for (const operation of transaction.operations) applyOperation(next, operation);
	return next;
}

function applyOperation(document, { type, path, value }) {
	if (!Array.isArray(path) || path.length === 0) throw new Error(`${type}: path must be a non-empty array`);
	const parent = walk(document, path.slice(0, -1));
	const key = path.at(-1);

	if (type === "set") {
		mustExist(parent, key, path);
		parent[key] = value;
	} else if (type === "insert") {
		if (Array.isArray(parent)) parent.splice(key, 0, value);
		else if (key in parent) throw new Error(`insert: ${path.join("/")} already exists`);
		else parent[key] = value;
	} else if (type === "remove") {
		mustExist(parent, key, path);
		if (Array.isArray(parent)) parent.splice(key, 1);
		else delete parent[key];
	} else {
		throw new Error(`unknown operation "${type}"`);
	}
}

function mustExist(parent, key, path) {
	if (!(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
}

function walk(document, path) {
	let at = document;
	for (const key of path) {
		if (at === null || typeof at !== "object" || !(key in at)) throw new Error(`nothing at ${path.join("/")}`);
		at = at[key];
	}
	if (at === null || typeof at !== "object") throw new Error(`${path.join("/")} is not a container`);
	return at;
}
