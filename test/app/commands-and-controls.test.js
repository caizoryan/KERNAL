import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOperations } from "../../engine/index.js";
import { deepFreeze } from "../support/freeze.js";
import { commandList, radialMenu, commandFor, rankCommands } from "../../app/commands.js";
import { controlFor, inputSource, dataOperations, expressionTransaction, splitColour, joinColour } from "../../app/inspector/controls.js";
import { referenceItems } from "../../app/inspector/references.js";

test("the Radial Menu comes from the Command list: a Ring of groups, each opening a Ring of its radial Commands", () => {
	const menu = radialMenu([{ id: "a", label: "A", group: "G", radial: true }, { id: "x", label: "X", group: "G" }, { id: "b", label: "B", group: "H", radial: true }, { id: "c", label: "C", group: "G", radial: true }]);
	assert.deepEqual(menu.wedges.map((w) => [w.label, w.wedges.map((c) => c.id)]), [["G", ["a", "c"]], ["H", ["b"]]]);
	const many = radialMenu(Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, label: "C", group: "G", radial: true })));
	assert.equal(many.wedges[0].wedges.length, 8); // a Ring holds 8 at most
	assert.ok(radialMenu(commandList({ "core/rect": {} })).wedges.some((w) => w.label === "Add"));
});

test("wedges sit clockwise from the top, evenly round the ring", async () => {
	const { wedgeCentre } = await import("../../app/radial-geometry.js");
	const at = wedgeCentre(1, 4, 100);
	assert.deepEqual([Math.round(at.x) + 0, Math.round(at.y) + 0], [100, 0]);
	assert.deepEqual(Object.values(wedgeCentre(0, 8, 69)).map((n) => Math.round(n) + 0), [0, -69]);
});

test("the command bar lists an Add command per component; shortcuts match modifiers exactly", () => {
	const commands = commandList({ "core/rect": {}, "core/frame": {} });
	assert.deepEqual(commands.filter((c) => c.group === "Add").map((c) => c.label), ["Add frame", "Add rect"]);
	const press = (key, extra = {}) => commandFor(commands, { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...extra })?.id;
	assert.equal(press("z", { metaKey: true }), "undo");
	assert.equal(press("z"), undefined);
	assert.equal(press("G", { ctrlKey: true, shiftKey: true }), "pull-out");
	assert.equal(press("g", { ctrlKey: true }), "group");
	assert.equal(press("Z", { metaKey: true, shiftKey: true }), "redo");
	assert.equal(press("Delete"), "delete");
	assert.equal(press("w"), "wires");
});

test("a schema field gets its Control from its kind and bounds", () => {
	assert.equal(controlFor({ kind: "number" }), "number");
	assert.equal(controlFor({ kind: "number", min: 0, max: 1 }), "slider");
	assert.equal(controlFor({ kind: "number", min: 0 }), "number");
	assert.equal(controlFor({ kind: "colour" }), "colour");
	assert.equal(controlFor({ kind: "string" }), "text");
	assert.equal(controlFor({ kind: "string", options: ["a", "b"] }), "select");
	assert.equal(controlFor({ kind: "boolean" }), "switch");
	assert.equal(controlFor({ kind: "marks" }), "wire");
});

const doc = deepFreeze({
	nodes: { n: { component: "core/number", x: 0, y: 0, data: { value: 3 } }, r: { component: "core/rect", x: 0, y: 0, data: { width: 10 } } },
	edges: { e1: { from: { expression: "@n.value *" }, to: { node: "r", input: "width" }, order: "V" }, e2: { from: { node: "n", output: "value" }, to: { node: "r", input: "x" }, order: "V" } },
});

test("an input is data, a Wire, or an Expression whose syntax error or broken reason is carried", () => {
	assert.deepEqual(inputSource(doc, "r", "height"), { mode: "data" });
	assert.equal(inputSource(doc, "r", "x").mode, "wire");
	assert.match(inputSource(doc, "r", "width").error, /./); // the dangling * does not parse
	const fine = deepFreeze({ ...doc, edges: { e1: { from: { expression: "@n.value + 1" }, to: { node: "r", input: "width" } } } });
	assert.equal(inputSource(fine, "r", "width", [{ edge: "e1", reason: "missing", message: "no node" }]).error, "no node");
	assert.equal(inputSource(fine, "r", "width").error, null);
});

test("field edits: data sets or inserts; an Expression replaces the input's edges; empty text returns it to data", () => {
	assert.deepEqual(dataOperations(doc, "r", "width", 20), [{ type: "set", path: ["nodes", "r", "data", "width"], value: 20 }]);
	assert.deepEqual(dataOperations(doc, "r", "height", 20), [{ type: "insert", path: ["nodes", "r", "data", "height"], value: 20 }]);
	const made = applyOperations(doc, expressionTransaction(doc, "r", "height", "=@n.value * 2", () => "edge-new").operations).document;
	assert.deepEqual(made.edges["edge-new"].from, { expression: "@n.value * 2" });
	const cleared = applyOperations(doc, expressionTransaction(doc, "r", "width", "  ").operations).document;
	assert.deepEqual(Object.keys(cleared.edges), ["e2"]);
});

test("@ lists node outputs and # lists node fields, never the node being edited", () => {
	const components = { "core/number": { schema: { value: { kind: "number" } }, outputs: { value: { kind: "number" } } }, "core/rect": { schema: { x: {}, width: {} }, outputs: { marks: {} } } };
	assert.deepEqual(referenceItems(doc, components, "@", "r").map((i) => i.value), ["n.value"]);
	assert.deepEqual(referenceItems(doc, components, "@").map((i) => i.value), ["n.value", "r.marks"]);
	assert.deepEqual(referenceItems(doc, components, "#", "n").map((i) => i.value), ["r.x", "r.width"]);
	assert.equal(referenceItems({ nodes: { "my node": { component: "core/number" } } }, components, "@")[0].label, '"my node".value'); // quoted as an Expression needs
});

test("a colour splits into hex and opacity for the Inspector and joins back", () => {
	assert.deepEqual(splitColour("#d46883"), { hex: "D46883", alpha: 100 });
	assert.deepEqual(splitColour("#d4688380"), { hex: "D46883", alpha: 50 });
	assert.deepEqual(splitColour("tomato"), { hex: "tomato", alpha: 100 });
	assert.equal(joinColour("D46883", 100), "#d46883");
	assert.equal(joinColour("#D46883", 50), "#d4688380");
	assert.equal(joinColour("nope", 50), "nope");
});

test("the Outline nests members under their Container, or files nodes by component, sorted as asked", async () => {
	const { outlineItems } = await import("../../app/outline-items.js");
	const d = { nodes: { b: { component: "core/rect" }, a: { component: "core/frame" }, m: { component: "core/rect", container: "a" } } };
	const components = { "core/frame": { container: "marks" }, "core/rect": {} };
	const shape = (items) => items.map((i) => [i.value, ...(i.children ? [shape(i.children)] : [])]);
	assert.deepEqual(shape(outlineItems(d, components)), [["b"], ["a", [["m"]]]]);
	assert.deepEqual(shape(outlineItems(d, components, { sort: "name" })), [["a", [["m"]]], ["b"]]);
	assert.deepEqual(shape(outlineItems(d, components, { group: "component" })), [["group:core/frame", [["a"]]], ["group:core/rect", [["b"], ["m"]]]]);
	assert.deepEqual(shape(outlineItems(d, components, { group: "none", sort: "component" })), [["a"], ["b"], ["m"]]);
});

test("the command bar ranks Adds above actions, an exact component name first, and reads 'add' as asking for Adds", () => {
	const commands = commandList({ "core/rect": {}, "core/frame": {}, "core/group": {}, "core/keyframes": {} });
	const labels = (query) => rankCommands(commands, query).map((c) => c.label);
	assert.deepEqual(labels("rect"), ["Add rect"]);
	assert.deepEqual(labels("fr").slice(0, 4), ["Add frame", "Add keyframes", "Frames only", "Bare Frames"]);
	assert.deepEqual(labels("add group"), ["Add group"]);
	assert.deepEqual(labels("undo"), ["Undo"]);
	assert.equal(rankCommands(commands, "").at(0).kind, "Add");
});
