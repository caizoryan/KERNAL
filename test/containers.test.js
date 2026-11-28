import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTransaction } from "./support/frozen-operations.js";
import { containerIndex, dropInputOf, isStub } from "../core/containers.js";
import { groupSelection, addToContainer, removeFromContainer, moveNodes, removeNodes, removeSelection, renameNode, copyNodes, pasteNodes, duplicateNodes, replaceNodes, mergeNodes } from "../core/edits.js";

const [group, frame, columns, union, kaleidoscope, rect, circle, number] = await Promise.all(
	["group", "frame/frame", "columns", "union", "kaleidoscope", "rect/rect", "circle/circle", "number/number"].map((name) => import(`../components/${name}.js`)),
);
const components = { group, frame, columns, union, kaleidoscope, rect, circle, number };

const node = (component, x, y, extra = {}) => ({ component, x, y, data: {}, ...extra });
const link = (edge) => `${edge.from.node}.${edge.from.output}>${edge.to.node}.${edge.to.input}`;
const counter = () => {
	let n = 0;
	return () => `id${++n}`;
};

// g1 holds g2 holds r; c is a circle loose; n a number.
const sketch = () => ({
	nodes: {
		g1: node("group", 0, 0),
		g2: node("group", 10, 10, { container: "g1" }),
		r: node("rect", 20, 20, { container: "g2" }),
		c: node("circle", 100, 100),
		n: node("number", 200, 200),
	},
	edges: {
		rg: { from: { node: "r", output: "marks" }, to: { node: "g2", input: "marks" }, order: "V" },
		g2g1: { from: { node: "g2", output: "marks" }, to: { node: "g1", input: "marks" }, order: "V" },
	},
	variables: {},
	functions: {},
});

test("dropInputOf reads the component's `container` export", () => {
	assert.equal(dropInputOf(group), "marks");
	for (const c of [group, columns, union, kaleidoscope, frame]) assert.equal(dropInputOf(c), "marks");
	assert.equal(dropInputOf(rect), null);
	assert.equal(dropInputOf(undefined), null);
});

test("the index finds container, members and descendants", () => {
	const index = containerIndex(sketch(), components);
	assert.equal(index.containerOf("r"), "g2");
	assert.equal(index.containerOf("g1"), null);
	assert.deepEqual(index.membersOf("g1"), ["g2"]);
	assert.deepEqual(index.descendantsOf("g1"), ["g2", "r"]);
	assert.deepEqual(index.descendantsOf("r"), []);
	assert.ok(index.isContainer("g1"));
	assert.ok(!index.isContainer("r"));
	assert.ok(!index.isContainer("nope"));
});

test("memberships into a missing node or a non-Container are ignored", () => {
	const document = sketch();
	document.nodes.c.container = "n"; // a number is not a Container
	document.nodes.n.container = "ghost";
	const index = containerIndex(document, components);
	assert.equal(index.containerOf("c"), null);
	assert.equal(index.containerOf("n"), null);
	// without components only existence is checked
	assert.equal(containerIndex(document).containerOf("c"), "n");
});

test("a loop that arrives by merge drops one link deterministically, never throws", () => {
	const document = sketch();
	document.nodes.g1.container = "r"; // r is a rect, so not honoured
	assert.equal(containerIndex(document, components).containerOf("g1"), null);
	document.nodes.g1.container = "g2"; // g1 in g2 in g1
	const index = containerIndex(document, components);
	assert.equal(index.containerOf("g1"), null, "the smallest id on the loop is shown loose");
	assert.equal(index.containerOf("g2"), "g1");
	assert.deepEqual(index.descendantsOf("g1"), ["g2", "r"]);
	document.nodes.g1.container = "g1";
	assert.equal(containerIndex(document, components).containerOf("g1"), null);
});

test("an edge from a member into its Container's drop input is a Stub", () => {
	const document = sketch();
	assert.ok(isStub(document, components, document.edges.rg));
	assert.ok(isStub(document, components, document.edges.g2g1));
	assert.ok(!isStub(document, components, { from: { node: "r", output: "marks" }, to: { node: "g1", input: "marks" } }), "r is not a member of g1");
	assert.ok(!isStub(document, components, { from: { node: "r", output: "marks" }, to: { node: "g2", input: "x" } }), "not the drop input");
	assert.ok(!isStub(document, components, { from: { node: "c", output: "marks" }, to: { node: "g2", input: "marks" } }), "c is no member");
});

test("addToContainer sets membership and wires marks last in edge order", () => {
	const document = sketch();
	const transaction = addToContainer(document, components, ["c"], "g2", { newId: counter() });
	const after = applyTransaction(document, transaction);
	assert.equal(after.nodes.c.container, "g2");
	assert.equal(link(after.edges.id1), "c.marks>g2.marks");
	assert.ok(after.edges.id1.order > document.edges.rg.order, "goes after the existing edge into marks");
	// default ids are deterministic
	const plain = applyTransaction(document, addToContainer(document, components, ["c"], "g2"));
	assert.ok(plain.edges["c-in-g2"]);
	// adding again changes nothing but is allowed
	assert.deepEqual(addToContainer(after, components, ["c"], "g2").operations, []);
});

test("addToContainer makes a node with no compatible output a member only", () => {
	const document = sketch();
	const after = applyTransaction(document, addToContainer(document, components, ["n"], "g1"));
	assert.equal(after.nodes.n.container, "g1");
	assert.deepEqual(Object.keys(after.edges), Object.keys(document.edges));
});

test("moving between Containers removes the old Stub, keeps other edges", () => {
	const document = sketch();
	document.edges.rx = { from: { node: "r", output: "marks" }, to: { node: "g1", input: "x" } };
	const after = applyTransaction(document, addToContainer(document, components, ["r"], "g1", { newId: counter() }));
	assert.equal(after.nodes.r.container, "g1");
	assert.equal(after.edges.rg, undefined, "old Stub gone");
	assert.ok(after.edges.rx, "other edge stays");
	assert.equal(link(after.edges.id1), "r.marks>g1.marks");
});

test("addToContainer refuses loops and non-Containers", () => {
	const document = sketch();
	assert.throws(() => addToContainer(document, components, ["g1"], "g1"), /loop/);
	assert.throws(() => addToContainer(document, components, ["g1"], "g2"), /loop/);
	assert.throws(() => addToContainer(document, components, ["g1"], "r"), /not a Container/);
	assert.throws(() => addToContainer(document, components, ["ghost"], "g1"), /no node/);
	const two = { ...sketch(), nodes: { ...sketch().nodes, h: node("group", 0, 0) } };
	assert.throws(() => addToContainer(two, components, ["g1", "h"], "h"), /loop/);
});

test("removeFromContainer drops membership and the Stub, keeps other edges, empties ties", () => {
	const document = sketch();
	document.edges.rx = { from: { node: "r", output: "marks" }, to: { node: "g1", input: "marks" }, ties: ["t"] };
	document.edges.rg.ties = ["t2"];
	document.ties = { t: { x: 0, y: 0 }, t2: { x: 1, y: 1 } };
	const after = applyTransaction(document, removeFromContainer(document, components, ["r", "c"]));
	assert.equal(after.nodes.r.container, undefined);
	assert.equal(after.edges.rg, undefined);
	assert.ok(after.edges.rx, "a wire to a Container that isn't its own stays");
	assert.deepEqual(Object.keys(after.ties), ["t"], "the Stub's emptied tie goes");
});

test("moving a Container carries its descendants once each", () => {
	const document = sketch();
	for (const options of [{ components }, {}]) {
		const after = applyTransaction(document, moveNodes(document, ["g1", "g2"], 5, 7, options));
		assert.deepEqual([after.nodes.g1.x, after.nodes.g1.y], [5, 7]);
		assert.deepEqual([after.nodes.g2.x, after.nodes.g2.y], [15, 17]);
		assert.deepEqual([after.nodes.r.x, after.nodes.r.y], [25, 27]);
		assert.deepEqual([after.nodes.c.x, after.nodes.c.y], [100, 100]);
	}
	const alone = applyTransaction(document, moveNodes(document, ["r"], 1, 1));
	assert.equal(alone.nodes.g2.x, 10);
});

test("deleting a Container frees its members", () => {
	const document = sketch();
	for (const transaction of [removeNodes(document, ["g2"]), removeSelection(document, { nodes: ["g2"] })]) {
		const after = applyTransaction(document, transaction);
		assert.equal(after.nodes.g2, undefined);
		assert.equal(after.nodes.r.container, undefined);
		assert.equal(after.nodes.r.x, 20);
	}
	const both = applyTransaction(document, removeNodes(document, ["g1", "g2"]));
	assert.equal(both.nodes.r.container, undefined);
});

test("renaming a Container rewrites its members", () => {
	const document = sketch();
	const after = applyTransaction(document, renameNode(document, "g1", "box"));
	assert.equal(after.nodes.g2.container, "box");
	assert.equal(after.nodes.r.container, "g2");
});

test("paste and duplicate keep membership only when the Container is copied too", () => {
	const document = sketch();
	const clipboard = copyNodes(document, ["g2", "r"]);
	assert.equal(clipboard.nodes.g2.container, undefined, "g1 is not copied");
	const pasted = pasteNodes(document, clipboard, { dx: 5, dy: 5, newId: counter() });
	const after = applyTransaction(document, pasted.transaction);
	const [g, r] = pasted.ids;
	assert.equal(after.nodes[g].container, undefined);
	assert.equal(after.nodes[r].container, g);

	const loose = applyTransaction(document, pasteNodes(document, copyNodes(document, ["r"]), { dx: 0, dy: 0, newId: counter() }).transaction);
	assert.equal(loose.nodes.id1.container, undefined);

	const copied = duplicateNodes(document, ["g1", "g2"], { dx: 1, dy: 1, newId: counter() });
	const dup = applyTransaction(document, copied.transaction);
	assert.equal(dup.nodes[copied.ids[1]].container, copied.ids[0]);
	assert.equal(dup.nodes.g2.container, "g1", "the original stays");
	const single = duplicateNodes(document, ["g2"], { dx: 1, dy: 1, newId: counter() });
	assert.equal(applyTransaction(document, single.transaction).nodes[single.ids[0]].container, undefined);
});

test("replacing and merging carry membership", () => {
	const document = sketch();
	const replacedMember = replaceNodes(document, components, ["r"], { component: "circle", newId: counter() });
	assert.equal(applyTransaction(document, replacedMember.transaction).nodes[replacedMember.ids[0]].container, "g2");
	const replacedBox = replaceNodes(document, components, ["g2"], { component: "union", newId: counter() });
	const after = applyTransaction(document, replacedBox.transaction);
	const [id] = replacedBox.ids;
	assert.equal(after.nodes.r.container, id);
	assert.equal(after.nodes[id].container, "g1");

	const two = { ...sketch(), nodes: { ...sketch().nodes, g3: node("group", 0, 0) } };
	const merged = applyTransaction(two, mergeNodes(two, components, ["g2", "g3"]));
	assert.equal(merged.nodes.g2, undefined);
	assert.equal(merged.nodes.r.container, "g3");
});

// a and b (rects) stack in frame f (b on top) and also feed frame h; only a feeds frame k; n is a number.
const framed = () => ({
	nodes: { a: node("rect", 0, 0), b: node("rect", 0, 100), n: node("number", 0, 200), f: node("frame", 500, 0), h: node("frame", 500, 400), k: node("frame", 500, 800) },
	edges: {
		af: { from: { node: "a", output: "marks" }, to: { node: "f", input: "marks" }, order: "a" },
		bf: { from: { node: "b", output: "marks" }, to: { node: "f", input: "marks" }, order: "b" },
		ah: { from: { node: "a", output: "marks" }, to: { node: "h", input: "marks" }, order: "a" },
		bh: { from: { node: "b", output: "marks" }, to: { node: "h", input: "marks" }, order: "b" },
		ak: { from: { node: "a", output: "marks" }, to: { node: "k", input: "marks" }, order: "a" },
	},
	variables: {},
	functions: {},
});

test("grouping replaces the shared Frame edges with one from the group and takes the nodes in, in stack order", () => {
	const doc = framed();
	const after = applyTransaction(doc, groupSelection(doc, components, ["b", "a", "n"], { id: "G", x: 300, y: 0, component: "group" }));
	const index = containerIndex(after, components);
	assert.deepEqual(["a", "b", "n"].map(index.containerOf), ["G", "G", "G"]);
	const links = Object.values(after.edges).map(link).sort();
	assert.deepEqual(links, ["G.marks>f.marks", "G.marks>h.marks", "a.marks>G.marks", "a.marks>k.marks", "b.marks>G.marks"], "f and h are shared; k (only a) keeps its edge");
	const into = (target) => Object.values(after.edges).filter((e) => e.to.node === target).sort((x, y) => (x.order < y.order ? -1 : 1)).map((e) => e.from.node);
	assert.deepEqual(into("G"), ["a", "b"], "a stacked under b in f, so it goes in first");
	assert.equal(Object.values(after.edges).find((e) => link(e) === "G.marks>f.marks").order, "a", "the group takes the first member's place in the stack");
});

test("grouping nodes that share a Container puts the group in it; no shared Frame, no Frame edges", () => {
	const doc = sketch();
	doc.nodes.s = node("rect", 30, 30, { container: "g2" });
	doc.edges.sg = { from: { node: "s", output: "marks" }, to: { node: "g2", input: "marks" }, order: "W" };
	const after = applyTransaction(doc, groupSelection(doc, components, ["r", "s"], { id: "G", x: 0, y: 0, component: "group" }));
	const index = containerIndex(after, components);
	assert.equal(index.containerOf("G"), "g2");
	assert.deepEqual(index.membersOf("G").sort(), ["r", "s"]);
	assert.deepEqual(Object.values(after.edges).map(link).sort(), ["G.marks>g2.marks", "g2.marks>g1.marks", "r.marks>G.marks", "s.marks>G.marks"], "the old Stubs into g2 are replaced by the group's");
});
