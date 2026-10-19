import { evaluate } from "../core/evaluate.js";

// Converts one old-app document (nodes and edges as arrays, `data` plus `_data`, evaluated values
// written into node data) into a Document. Pure; used once by migration/migrate.js.

// Old components whose inputs were "ANY" or "COLLECTS": evaluation merged every delivered key
// into their node data, so only the keys their controls set are node data. Everything else is
// a leftover evaluated value (including stale keys from half-typed names, like "s", "st").
const AUTHORED_ONLY = {
	"create-variable": ["name"],
	"apply-function": ["name"],
	NamedObject: ["key"],
	ObjectGet: ["key"],
	ValueObjectGet: ["key"],
	ObjectMerge: [],
	LOG: [],
	return: [],
	null: [],
	floor: [],
	add: [],
	ObjectCollect: [],
};

// Typed slots that only ever held evaluated values: collect slots (refilled on every evaluation)
// and the value a variable reader received.
const EVALUATED = {
	canvas: ["draw"],
	pdfCanvas: ["draw"],
	canvasCollector: ["draw"],
	physariumCanvas: ["draw"],
	booklet: ["draw"],
	mul: ["value"],
	sub: ["value"],
	"fold-typer": ["letter"],
	"read-variable": ["value"],
};

// The old add and mul sum and multiply named values; they stay as keyed-add and keyed-mul.
const RENAMED = { add: "keyed-add", mul: "keyed-mul" };

// Old canvases that become Frames, with the renderer closest to how each drew.
const FRAMES = { canvas: "canvas", pdfCanvas: "svg", canvasCollector: "canvas" };

export function migrate(old, { components } = {}) {
	const nodes = {};
	for (const node of old.nodes) {
		const frame = node.type in FRAMES;
		nodes[node.id] = {
			component: frame ? "frame" : (RENAMED[node.type] ?? node.type),
			x: node.x,
			y: node.y,
			width: node.width,
			height: node.height,
			data: frame ? frameData(node) : nodeData(node),
		};
	}
	const edges = {};
	for (const edge of old.edges) edges[edge.id] = { from: { node: edge.fromNode }, to: { node: edge.toNode } };
	const functions = {};
	for (const node of old.nodes) if (node.type === "create-function") functions[node.data?.name ?? ""] = subgraph(node.id, old);
	const document = { nodes, edges, variables: {}, functions };
	if (components) restoreCallDefaults(old, document, components);
	return document;
}

// The old app compiled a function, at runtime only, from every node downstream of its
// create-function node, in edge order, returning what its first return node received. Kept as
// that subgraph, stopping at return nodes.
function subgraph(entry, old) {
	const types = Object.fromEntries(old.nodes.map((node) => [node.id, node.type]));
	const nodes = [];
	let returned = null;
	const visit = (id) => {
		for (const edge of old.edges) {
			if (edge.fromNode !== id || edge.toNode === entry || nodes.includes(edge.toNode)) continue;
			nodes.push(edge.toNode);
			if (types[edge.toNode] === "return") returned ??= edge.toNode;
			else visit(edge.toNode);
		}
	};
	visit(entry);
	return { entry, nodes, return: returned };
}

// The old canvases drew a width × height page turned landscape (612 × 792 by default), so the
// page the user saw, and printed, was `height` points wide. A canvasCollector keeps the index
// of the spread it showed.
function frameData(node) {
	const { width = 612, height = 792, index } = nodeData(node);
	const data = { width: height || 792, height: width || 612, renderer: FRAMES[node.type] };
	if (index !== undefined) data.index = index;
	return data;
}

// `_data` (the old second slot) merges in, winning over a stale copy in `data`.
function nodeData({ type, data, _data }) {
	const merged = { ...data, ..._data };
	const keep = AUTHORED_ONLY[type];
	const drop = EVALUATED[type] ?? [];
	return Object.fromEntries(Object.entries(merged).filter(([key]) => (keep ? keep.includes(key) : !drop.includes(key))));
}

// The old app stored both edge-fed arguments and unwired defaults on a call. Once the
// component ports are available, retain only arguments not currently supplied by an edge.
// This is a migration step, never a runtime dependency on the old format.
function restoreCallDefaults(old, document, components) {
	const results = evaluate(document, components);
	for (const node of old.nodes) {
		if (node.type !== "apply-function") continue;
		const fed = new Set();
		const definition = document.functions[node.data?.name];
		const accepted = new Set(["name"]);
		for (const edge of Object.values(document.edges)) {
			if (edge.from.node !== definition?.entry) continue;
			const target = document.nodes[edge.to.node];
			const inputs = components[target.component]?.inputs;
			if (inputs && typeof inputs === "object") for (const key of Object.keys(inputs)) accepted.add(key);
			if (target.component === "ObjectGet") accepted.add(target.data.key);
		}
		for (const edge of Object.values(document.edges)) {
			if (edge.to.node !== node.id) continue;
			for (const key of Object.keys(results[edge.from.node]?.outputs ?? {})) fed.add(key);
		}
		for (const [key, value] of Object.entries({ ...node.data, ...node._data })) {
			if (accepted.has(key) && !fed.has(key)) document.nodes[node.id].data[key] = value;
		}
	}
}
