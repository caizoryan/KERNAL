// Containers: nodes whose Board box holds other nodes (ADR 0032, GLOSSARY: Container, Stub). DOM-free.
// Membership is a field on the member, `nodes.<id>.container`; a Container holds no list. Everything
// here is derived from the Document and never throws on a malformed one.

import { componentInput } from "./handles.js";
import { applyOperations, insert, remove } from "./operations.js";
import { orderedEdges, withEdgeOrder } from "./edge-order.js";
import { idAllocator } from "./edits.js";

// The name of the input a component's dropped nodes are wired into, from its
// `export const container = "marks"`; null for a component that is not a Container.
export const dropInputOf = (component) => (typeof component?.container === "string" && component.container ? component.container : null);

// What the Document's memberships mean. Returns { containerOf(id), membersOf(id), descendantsOf(id), isContainer(id) }:
//  - containerOf(id): the id of the Container `id` is a member of, or null.
//  - membersOf(id): the direct members of `id`, in Document node order.
//  - descendantsOf(id): every member of `id`, its members' members and so on, never `id` itself.
//  - isContainer(id): whether the node exists and its component names a drop input.
// A membership is honoured only when its target node exists, is a Container (its component has a
// drop input; with `components` left out that check is skipped and only existence counts), and it
// does not close a loop. Loops can arrive by merging Documents (each side was valid alone). Every
// membership on a loop is honoured except one: the link out of the loop's smallest node id (code-unit
// order), so the result does not depend on where the walk started, and that node is shown loose.
export function containerIndex(document, components) {
	const nodes = document?.nodes ?? {};
	const isContainer = (id) => {
		const node = Object.hasOwn(nodes, id) ? nodes[id] : undefined;
		if (!node) return false;
		return components ? dropInputOf(components[node.component]) !== null : true;
	};
	const parent = new Map();
	for (const [id, node] of Object.entries(nodes)) {
		const target = node?.container;
		if (typeof target === "string" && target !== id && isContainer(target)) parent.set(id, target);
	}
	// Each node has at most one parent, so loops are disjoint: find each and drop its smallest member's link.
	const settled = new Set();
	for (const start of parent.keys()) {
		const walk = [];
		const at = new Map();
		let id = start;
		while (id !== undefined && !settled.has(id) && !at.has(id)) {
			at.set(id, walk.length);
			walk.push(id);
			id = parent.get(id);
		}
		if (id !== undefined && at.has(id)) {
			const loop = walk.slice(at.get(id));
			parent.delete(loop.reduce((least, member) => (member < least ? member : least)));
		}
		for (const member of walk) settled.add(member);
	}
	const members = new Map();
	for (const id of Object.keys(nodes)) {
		const target = parent.get(id);
		if (target !== undefined) members.set(target, [...(members.get(target) ?? []), id]);
	}
	const descendantsOf = (id) => {
		const found = [];
		const queue = [...(members.get(id) ?? [])];
		while (queue.length) {
			const next = queue.shift();
			found.push(next);
			queue.push(...(members.get(next) ?? []));
		}
		return found;
	};
	return { containerOf: (id) => parent.get(id) ?? null, membersOf: (id) => [...(members.get(id) ?? [])], descendantsOf, isContainer };
}

// Whether `edge` is a Stub: it runs from a node into the drop input of the Container that node is a
// member of. Worked out from the Document, never stored. Pass `index` (from containerIndex) to reuse it.
export function isStub(document, components, edge, index = containerIndex(document, components)) {
	const container = index.containerOf(edge?.from?.node);
	if (container === null || edge.to?.node !== container) return false;
	return edge.to.input === dropInputOf(components?.[document.nodes[container]?.component]);
}

// Puts nodes into Container `container` (sets their `container` field), as one transaction. Throws
// when `container` is missing/not a Container, a node is missing, or a membership would close a loop.
export function addToContainer(document, components, ids, container) {
	const index = containerIndex(document, components);
	if (!document.nodes[container]) throw new Error(`no node "${container}"`);
	if (!index.isContainer(container)) throw new Error(`"${container}" is not a Container`);
	const pending = new Map();
	const operations = [];
	for (const id of [...new Set(ids)]) {
		const node = document.nodes[id];
		if (!node) throw new Error(`no node "${id}"`);
		for (let up = container; up !== null && up !== undefined; up = pending.has(up) ? pending.get(up) : index.containerOf(up)) {
			if (up === id) throw new Error(`"${id}" can't go into "${container}": that would make a loop`);
		}
		pending.set(id, container);
		if (node.container !== container) operations.push({ type: node.container === undefined ? "insert" : "set", path: ["nodes", id, "container"], value: container });
	}
	return { name: "add to container", operations };
}

// Takes nodes out of their Containers: removes each `container` field. Non-members are skipped.
export function removeFromContainer(document, ids) {
	const operations = [...new Set(ids)].filter((id) => document.nodes[id]?.container !== undefined).map((id) => ({ type: "remove", path: ["nodes", id, "container"] }));
	return { name: "remove from container", operations };
}

// A node's output that can feed a Container's drop input: the output named like it, else the first output of its kind.
const dropOutputOf = (component, input, kind) => {
	const outputs = component?.outputs ?? {};
	if (kind === undefined) return undefined;
	return Object.hasOwn(outputs, input) && outputs[input]?.kind === kind ? input : Object.keys(outputs).find((name) => outputs[name]?.kind === kind);
};

// What a Board drop does: puts nodes into Container `container` (addToContainer) and wires each one's marks into its
// drop input with a Stub, as one transaction. A node leaving another Container loses that Stub. Nodes with no output of
// the drop input's kind become members without a Wire.
export function dropIntoContainer(document, components, ids, container, { alloc = idAllocator(document.edges) } = {}) {
	const { operations } = addToContainer(document, components, ids, container);
	const index = containerIndex(document, components);
	const input = dropInputOf(components[document.nodes[container].component]);
	const kind = componentInput(components[document.nodes[container].component], input)?.kind;
	const stubsOf = (id, into, to) => Object.entries(document.edges).filter(([, edge]) => edge.from?.node === id && edge.to?.node === into && edge.to.input === to);
	for (const id of new Set(ids)) {
		const before = index.containerOf(id);
		if (before !== null && before !== container) {
			const left = dropInputOf(components[document.nodes[before].component]);
			for (const [edgeId] of stubsOf(id, before, left)) operations.push(remove(["edges", edgeId]));
		}
		const output = dropOutputOf(components[document.nodes[id].component], input, kind);
		if (output !== undefined && stubsOf(id, container, input).length === 0) operations.push(insert(["edges", alloc("edge-")], { from: { node: id, output }, to: { node: container, input } }));
	}
	return { name: "add to container", operations: withEdgeOrder(document, operations) };
}

// What pulling nodes off their Container does: removeFromContainer, and each one's Stub goes with it.
export function pullOutOfContainer(document, components, ids) {
	const { operations } = removeFromContainer(document, ids);
	const index = containerIndex(document, components);
	for (const id of new Set(ids)) {
		const container = index.containerOf(id);
		if (container === null) continue;
		const input = dropInputOf(components[document.nodes[container].component]);
		for (const [edgeId, edge] of Object.entries(document.edges)) if (edge.from?.node === id && edge.to?.node === container && edge.to.input === input) operations.push(remove(["edges", edgeId]));
	}
	return { name: "remove from container", operations };
}

// Groups nodes (⌘G, v1's groupSelection): inserts group node `id` at (x, y) and drops `ids` into it, so their marks are wired
// in with Stubs, in the order they stacked in the Frame. A Frame that every member's marks feed is fed by the group instead:
// their wires into it become one from the group, at the place the first held. Nodes that all sat in one Container take the
// group there with them.
export function groupNodes(document, components, ids, { id, x = 0, y = 0, component = "core/group", alloc = idAllocator(document.edges) }) {
	if (document.nodes[id]) throw new Error(`"${id}" is taken`);
	ids = [...new Set(ids)].filter((node) => document.nodes[node]);
	const index = containerIndex(document, components);
	const parents = new Set(ids.map((node) => index.containerOf(node)));
	const parent = parents.size === 1 ? [...parents][0] : null;
	const marks = orderedEdges(document.edges).filter(([, edge]) => edge.from?.node && edge.to.input === "marks" && document.nodes[edge.to.node]?.component === "core/frame");
	const producers = ids.filter((node) => Object.values(components[document.nodes[node].component]?.outputs ?? {}).some((port) => port?.kind === "marks"));
	const framesOf = (node) => new Set(marks.filter(([, edge]) => edge.from.node === node).map(([, edge]) => edge.to.node));
	const shared = producers.length ? [...framesOf(producers[0])].filter((frame) => producers.every((node) => framesOf(node).has(frame))) : [];
	const stack = shared.length ? marks.filter(([, edge]) => edge.to.node === shared[0] && ids.includes(edge.from.node)).map(([, edge]) => edge.from.node) : [];
	const members = [...new Set([...stack, ...ids])];

	const operations = [insert(["nodes", id], { component, x, y, data: {}, ...(parent !== null && { container: parent }) })];
	for (const frame of shared) {
		const into = marks.filter(([, edge]) => edge.to.node === frame && ids.includes(edge.from.node));
		operations.push(...into.map(([edgeId]) => remove(["edges", edgeId])));
		operations.push(insert(["edges", alloc("edge-")], { from: { node: id, output: "marks" }, to: { node: frame, input: "marks" }, ...(into[0][1].order !== undefined && { order: into[0][1].order }) }));
	}
	const after = applyOperations(document, operations).document;
	return { name: "group", operations: [...operations, ...dropIntoContainer(after, components, members, id, { alloc }).operations] };
}
