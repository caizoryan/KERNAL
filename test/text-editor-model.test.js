import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { schema, runsToDoc, docToRuns, posToOffset, offsetToPos } from "../app/text-editor/model.js";
import { EditorState, TextSelection } from "../vendor/prosemirror/prosemirror-state.js";
import { toggleMark } from "../vendor/prosemirror/prosemirror-commands.js";
import { history, undo, redo } from "../vendor/prosemirror/prosemirror-history.js";
import { keymap } from "../vendor/prosemirror/prosemirror-keymap.js";
import { Node } from "../vendor/prosemirror/prosemirror-model.js";

const plain = (doc) => doc.textBetween(0, doc.content.size, "\n");
const roundTrip = (runs) => assert.deepEqual(docToRuns(runsToDoc(runs)), runs);

test("a string becomes unstyled paragraphs split on newlines", () => {
	const doc = runsToDoc("one\n\nthree");
	assert.equal(doc.childCount, 3);
	assert.equal(doc.child(1).content.size, 0);
	assert.deepEqual(docToRuns(doc), [{ text: "one\n\nthree" }]);
});

test("empty text is one empty paragraph and no runs", () => {
	for (const input of ["", [], [{ text: "" }]]) {
		const doc = runsToDoc(input);
		assert.equal(doc.childCount, 1);
		assert.deepEqual(docToRuns(doc), []);
	}
});

test("styled runs round-trip", () => {
	roundTrip([{ text: "a", weight: 700 }, { text: "b" }, { text: "c", fill: "#f00", fontStyle: "italic", fontSize: 12, leading: 14, fontFamily: "Times" }]);
});

test("newlines, empty paragraphs and runs spanning a newline round-trip", () => {
	roundTrip([{ text: "a\nb", weight: 700 }, { text: " tail" }]);
	roundTrip([{ text: "a\n\n\nb", fill: "red" }]);
	roundTrip([{ text: "\nstart" }]);
	roundTrip([{ text: "end\n", weight: 300 }]);
	roundTrip([{ text: "\n" }]);
});

test("a newline takes the style of the text before it", () => {
	assert.deepEqual(docToRuns(runsToDoc([{ text: "a", weight: 700 }, { text: "\nb" }])), [{ text: "a\n", weight: 700 }, { text: "b" }]);
});

test("normalisation merges identical neighbours and drops empty runs", () => {
	assert.deepEqual(docToRuns(runsToDoc([{ text: "a", weight: 700 }, { text: "" }, { text: "b", weight: 700 }])), [{ text: "ab", weight: 700 }]);
});

test("posToOffset and offsetToPos are inverse for every offset", () => {
	for (const text of ["", "abc", "ab\ncd", "\n", "a\n\nb\n", "\n\nx"]) {
		const doc = runsToDoc(text);
		for (let offset = 0; offset <= text.length; offset++) {
			const pos = offsetToPos(doc, offset);
			assert.equal(posToOffset(doc, pos), offset, `${JSON.stringify(text)} @${offset}`);
			assert.ok(doc.resolve(pos).parent.type.name === "paragraph");
		}
	}
});

test("offsets are clamped and between-paragraph positions map to the next paragraph", () => {
	const doc = runsToDoc("ab\ncd");
	assert.equal(offsetToPos(doc, 99), doc.content.size - 1);
	assert.equal(posToOffset(doc, 4), 3);
	assert.equal(posToOffset(doc, doc.content.size), 5);
});

test("ProseMirror transactions work on the vendored copies", () => {
	let state = EditorState.create({ doc: runsToDoc([{ text: "hello", weight: 400 }]), plugins: [history(), keymap({})] });
	assert.ok(state.doc instanceof Node);
	state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
	toggleMark(schema.marks.fontStyle, { value: "italic" })(state, (tr) => (state = state.apply(tr)));
	assert.deepEqual(docToRuns(state.doc), [{ text: "hel", weight: 400, fontStyle: "italic" }, { text: "lo", weight: 400 }]);
	// a second weight mark replaces the first (same type excludes)
	state = state.apply(state.tr.addMark(1, 3, schema.marks.weight.create({ value: 700 })));
	assert.equal(docToRuns(state.doc)[0].text, "he");
	assert.equal(docToRuns(state.doc)[0].weight, 700);
	state = state.apply(state.tr.insertText("X", 6));
	assert.equal(plain(state.doc), "helloX");
	undo(state, (tr) => (state = state.apply(tr)));
	assert.equal(plain(state.doc), "hello");
	redo(state, (tr) => (state = state.apply(tr)));
	assert.equal(plain(state.doc), "helloX");
});

test("nothing under app/renderers imports ProseMirror", () => {
	const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
	for (const file of walk(new URL("../app/renderers", import.meta.url).pathname)) {
		const text = readFileSync(file, "utf8");
		assert.doesNotMatch(text, /prosemirror|text-editor/i, file);
	}
});
