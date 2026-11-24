// Edge order: the order in which the edges into one input deliver their values. A collecting
// input gathers them in this order, and a typed input takes the last.
//
// The order can't come from the order of the Document's `edges` keys: Automerge (ADR 0015) keeps a
// map's keys sorted, so that order is lost on every load and merge. Each edge instead carries a
// fractional index, `order`: a string key, compared only with the keys of the other edges into the
// same input. Moving an edge sets its key to one between its new neighbours' keys, so a move is a
// single `set` that merges like any other. When two copies move the same edge, one move wins; edges
// that end up with the same key are ordered by id.
//
// An edge without a key (made before keys, or inserted by raw Operations) comes before every edge
// that has one, in the order of the Document's keys.

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"; // in code-unit order

// A key strictly between `a` and `b`. Either may be null, meaning no bound on that side. Keys are
// strings of DIGITS that never end in "0", so there is always room for one more between two keys.
export function keyBetween(a = null, b = null) {
	if (a !== null && b !== null && a >= b) throw new Error(`no key between "${a}" and "${b}"`);
	return midpoint(a ?? "", b);
}

function midpoint(a, b) {
	if (b !== null) {
		let n = 0;
		while ((a[n] ?? "0") === b[n]) n++;
		if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
	}
	const low = a ? DIGITS.indexOf(a[0]) : 0;
	const high = b !== null ? DIGITS.indexOf(b[0]) : DIGITS.length;
	if (high - low > 1) return DIGITS[Math.round((low + high) / 2)];
	if (b !== null && b.length > 1) return b[0];
	return DIGITS[low] + midpoint(a.slice(1), null);
}

const compare = ([idA, a], [idB, b]) => {
	const [keyA, keyB] = [a.order, b.order];
	if (keyA === undefined || keyB === undefined) return (keyA === undefined ? 0 : 1) - (keyB === undefined ? 0 : 1);
	if (keyA !== keyB) return keyA < keyB ? -1 : 1;
	return idA < idB ? -1 : idA > idB ? 1 : 0;
};

// The Document's edges as [id, edge] entries in edge order. Only edges into the same input are
// meaningfully ordered against each other, but sorting them all at once orders each input's edges.
export const orderedEdges = (edges = {}) => Object.entries(edges).sort(compare);

const target = (edge) => JSON.stringify([edge.to?.node, edge.to?.input]);

// `operations` with a key on every edge they insert without one: after the last key into its input,
// counting the Document's edges and the ones inserted before it. Edits run their operations through
// this so a new edge goes last on its input.
export function withEdgeOrder(document, operations) {
	const last = new Map();
	const note = (edge) => {
		if (edge?.order === undefined) return;
		const into = target(edge);
		if (!last.has(into) || last.get(into) < edge.order) last.set(into, edge.order);
	};
	for (const edge of Object.values(document.edges)) note(edge);
	return operations.map((operation) => {
		const { type, path, value } = operation;
		if (type !== "insert" || path.length !== 2 || path[0] !== "edges" || !value?.to) return operation;
		if (value.order !== undefined) return note(value), operation;
		const edge = { ...value, order: keyBetween(last.get(target(value)) ?? null, null) };
		note(edge);
		return { ...operation, value: edge };
	});
}

// The operations that put the listed edges in the order given, changing as few keys as it can: the
// longest run of the listed edges whose keys already rise in that order keeps its keys, and each
// other edge gets a key between its new neighbours. Dragging one edge to a new place changes one key.
export function orderEdges(document, ids) {
	ids = ids.filter((id) => document.edges[id]);
	const keys = ids.map((id) => document.edges[id].order);
	const kept = risingRun(keys);
	const operations = [];
	let previous = null;
	for (let i = 0; i < ids.length; i++) {
		if (kept.has(i)) {
			previous = keys[i];
			continue;
		}
		let next = i + 1;
		while (next < ids.length && !kept.has(next)) next++;
		const key = keyBetween(previous, next < ids.length ? keys[next] : null);
		const path = ["edges", ids[i], "order"];
		operations.push(keys[i] === undefined ? { type: "insert", path, value: key } : { type: "set", path, value: key });
		previous = key;
	}
	return operations;
}

// The indices of a longest strictly rising run (not necessarily contiguous) of the defined keys.
function risingRun(keys) {
	const length = keys.map(() => 0);
	const before = keys.map(() => -1);
	let best = -1;
	for (let i = 0; i < keys.length; i++) {
		if (keys[i] === undefined) continue;
		length[i] = 1;
		for (let j = 0; j < i; j++) {
			if (keys[j] !== undefined && keys[j] < keys[i] && length[j] + 1 > length[i]) (length[i] = length[j] + 1), (before[i] = j);
		}
		if (best < 0 || length[i] > length[best]) best = i;
	}
	const run = new Set();
	for (let i = best; i >= 0; i = before[i]) run.add(i);
	return run;
}
