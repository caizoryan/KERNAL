// Operations: the primitive changes to a Document (set, insert, remove at a path). DOM-free.
//
// One applier contract serves two targets:
//   applyOperation(root, op, { mutable: false })  immutable: `root` is never changed; only the containers on
//       the op's path are copied (once per call, tracked by `fresh`); everything else is shared.
//   applyOperation(draft, op, { mutable: true })  mutable: `draft` (e.g. an Automerge change() proxy) is changed in
//       place with ordinary property writes / splice. Nothing is copied; inverse values are plain snapshots.
// Both return the op's inverse. Operation shapes: { type: "set"|"insert"|"remove", path: [...], value? }.

const isObject = (value) => value !== null && typeof value === "object";
const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

export function applyTransaction(document, transaction) {
	return applyOperations(document, transaction.operations).document;
}

// Applies operations in order, all-or-nothing when immutable. Immutable by default (returns a new root); with `{ mutable: true }`
// mutates `root` and returns it. Either way returns { document, inverse }, `inverse` already in
// reverse order so applying it to the result gives back the original.
export function applyOperations(root, operations, { mutable = false } = {}) {
	const fresh = new WeakSet();
	const target = mutable ? root : copy(root, fresh);
	const inverse = operations.map((operation) => applyOperation(target, operation, { mutable, fresh })).reverse();
	return { document: target, inverse };
}

function copy(container, fresh) {
	const clone = Array.isArray(container) ? container.slice() : { ...container };
	fresh.add(clone);
	return clone;
}

// Internal: applies one operation to `root` (which, when immutable, must already be a copy owned by this call) and returns its inverse operation.
function applyOperation(root, { type, path, value }, { mutable = false, fresh = new WeakSet() } = {}) {
	if (!Array.isArray(path) || path.length === 0) throw new Error(`${type}: path must be a non-empty array`);
	const parent = walk(root, path.slice(0, -1), mutable, fresh);
	const key = path.at(-1);
	const snapshot = mutable ? plain : (v) => v; // immutable inverses may reference the original (never mutated)
	const store = (v) => (mutable ? plain(v) : structuredClone(v));

	if (type === "set") {
		if (!(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
		const old = snapshot(parent[key]);
		parent[key] = store(value);
		return { type: "set", path, value: old };
	}
	if (type === "insert") {
		if (Array.isArray(parent)) {
			if (!Number.isInteger(key) || key < 0 || key > parent.length) throw new Error(`insert: bad index ${path.join("/")}`);
			parent.splice(key, 0, store(value));
		} else if (key in parent) throw new Error(`insert: ${path.join("/")} already exists`);
		else parent[key] = store(value);
		return { type: "remove", path };
	}
	if (type === "remove") {
		if (!(key in parent)) throw new Error(`nothing at ${path.join("/")}`);
		const old = snapshot(parent[key]);
		if (Array.isArray(parent)) parent.splice(key, 1);
		else delete parent[key];
		return { type: "insert", path, value: old };
	}
	throw new Error(`unknown operation "${type}"`);
}

function walk(root, path, mutable, fresh) {
	let at = root;
	for (const key of path) {
		if (!isObject(at) || !(key in at)) throw new Error(`nothing at ${path.join("/")}`);
		let child = at[key];
		if (!mutable && isObject(child) && !fresh.has(child)) at[key] = child = copy(child, fresh);
		at = child;
	}
	if (!isObject(at)) throw new Error(`${path.join("/")} is not a container`);
	return at;
}

export const set = (path, value) => ({ type: "set", path, value });
export const insert = (path, value) => ({ type: "insert", path, value });
export const remove = (path) => ({ type: "remove", path });
