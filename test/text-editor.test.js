// The text editor's pure logic: keys to commands, state to runs, caret geometry (app/text-editor/editing.js).
import test from "node:test";
import assert from "node:assert/strict";
import { layoutText, offsetAt } from "../app/renderers/text-layout.js";
import { composeOver, commitComposition, replacePrevious, startState, snapshot, sameSnapshot, selectionOffsets, select, insertText, runCommand, commandForKey, caretBox, verticalOffset, lineEdge, textLength, sliceRuns, selectionClip, insertRuns, wordBefore, wordAfter, wordRange, paragraphRange, selectionRects, overflowLines } from "../app/text-editor/editing.js";

const key = (name, extra = {}) => ({ key: name, ...extra });
const run = (state, command, ...rest) => runCommand(state, command, ...rest).state;
const estimate = (text) => text.length * 6; // half an em at 12px

test("the key map: edits, movement, undo and redo, leaving; unknown keys and ⌥ combos are left alone", () => {
	assert.equal(commandForKey(key("Backspace")), "backspace");
	assert.equal(commandForKey(key("Delete")), "delete");
	assert.equal(commandForKey(key("Enter")), "enter");
	assert.equal(commandForKey(key("Enter", { shiftKey: true })), "enter");
	assert.equal(commandForKey(key("Escape")), "leave");
	assert.equal(commandForKey(key("z", { metaKey: true })), "undo");
	assert.equal(commandForKey(key("Z", { metaKey: true, shiftKey: true })), "redo");
	assert.equal(commandForKey(key("z", { ctrlKey: true })), "undo");
	assert.equal(commandForKey(key("y", { ctrlKey: true })), "redo");
	assert.equal(commandForKey(key("ArrowLeft")), "left");
	assert.equal(commandForKey(key("ArrowUp")), "up");
	assert.equal(commandForKey(key("a")), null, "typed characters arrive through the textarea's input event");
	assert.equal(commandForKey(key("c", { metaKey: true })), null);
	assert.equal(commandForKey(key("Backspace", { altKey: true })), null);
	assert.equal(commandForKey(key("ArrowLeft", { shiftKey: true })), "left", "⇧ is passed to runCommand as `extend`");
});

test("typing inserts at the caret and takes the style before it", () => {
	const runs = [{ text: "ab", weight: 700 }, { text: "cd", fill: "red" }];
	let state = startState(runs, 2);
	state = insertText(state, "X");
	assert.deepEqual(snapshot(state), { text: "abXcd", runs: [{ text: "abX", weight: 700 }, { text: "cd", fill: "red" }] });
	// At the start it takes the first run's style.
	state = insertText(select(state, 0), "Z");
	assert.deepEqual(snapshot(state).runs[0], { text: "ZabX", weight: 700 });
	// Unstyled text stays unstyled: runs is [].
	assert.deepEqual(snapshot(insertText(startState("hi"), "!")), { text: "hi!", runs: [] });
	assert.deepEqual(snapshot(startState("")), { text: "", runs: [] });
});

test("typing replaces a selection; a newline in typed text splits the paragraph", () => {
	let state = select(startState("hello world"), 0, 5);
	state = insertText(state, "bye");
	assert.equal(snapshot(state).text, "bye world");
	state = insertText(select(state, 3), "a\nb");
	assert.equal(snapshot(state).text, "byea\nb world");
	assert.equal(selectionOffsets(state).head, 6);
});

test("Backspace and Delete remove a character, a selection, or join paragraphs; at the text's ends they do nothing", () => {
	let state = startState("ab\ncd", 3); // start of the second paragraph
	state = run(state, "backspace");
	assert.equal(snapshot(state).text, "abcd");
	assert.equal(selectionOffsets(state).head, 2);
	state = run(state, "backspace");
	assert.equal(snapshot(state).text, "acd");
	state = run(select(state, 0), "backspace");
	assert.equal(snapshot(state).text, "acd", "nothing before the first character");
	state = run(state, "delete");
	assert.equal(snapshot(state).text, "cd");
	state = run(select(startState("ab\ncd"), 2), "delete");
	assert.equal(snapshot(state).text, "abcd");
	assert.equal(snapshot(run(select(startState("abc"), 3), "delete")).text, "abc");
	assert.equal(snapshot(run(select(startState("abcdef"), 1, 4), "backspace")).text, "aef");
});

test("Backspace removes a surrogate pair whole", () => {
	const state = startState("a😀");
	assert.equal(snapshot(run(state, "backspace")).text, "a");
	assert.equal(snapshot(run(select(state, 1), "delete")).text, "a");
});

test("Enter splits the paragraph and keeps the style on both sides", () => {
	let state = startState([{ text: "abcd", weight: 700 }], 2);
	state = run(state, "enter");
	assert.deepEqual(snapshot(state), { text: "ab\ncd", runs: [{ text: "ab\ncd", weight: 700 }] });
	assert.equal(selectionOffsets(state).head, 3);
	// At the end, typing in the new paragraph carries the style.
	state = insertText(run(startState([{ text: "ab", weight: 700 }]), "enter"), "c");
	assert.deepEqual(snapshot(state).runs, [{ text: "ab\nc", weight: 700 }]);
});

test("left and right move by a character and collapse a selection; they stop at the ends", () => {
	let state = startState("abc", 1);
	assert.equal(selectionOffsets(run(state, "left")).head, 0);
	assert.equal(selectionOffsets(run(run(state, "left"), "left")).head, 0);
	assert.equal(selectionOffsets(run(state, "right")).head, 2);
	assert.equal(selectionOffsets(run(select(startState("abc"), 3), "right")).head, 3);
	assert.equal(selectionOffsets(run(select(state, 0, 3), "left")).head, 0);
	assert.equal(selectionOffsets(run(select(state, 0, 3), "right")).head, 3);
	assert.equal(textLength(startState("ab\ncd")), 5);
});

test("undo and redo step through the typing (changes made together are one step) and restore the runs", () => {
	const runs = [{ text: "ab", weight: 700 }];
	const original = snapshot(startState(runs));
	let state = insertText(startState(runs), "cd");
	const typed = snapshot(state);
	assert.equal(typed.text, "abcd");
	state = run(state, "undo");
	assert.deepEqual(snapshot(state), original, "styles restored too");
	state = run(state, "redo");
	assert.deepEqual(snapshot(state), typed);
	// Undo with nothing to undo does nothing.
	assert.deepEqual(snapshot(run(startState(runs), "undo")), original);
});

test("a session that ends as it began compares equal; a styled change does not", () => {
	const a = snapshot(startState([{ text: "ab", weight: 700 }]));
	assert.equal(sameSnapshot(a, snapshot(startState([{ text: "a", weight: 700 }, { text: "b", weight: 700 }]))), true);
	assert.equal(sameSnapshot(a, snapshot(startState([{ text: "ab", weight: 400 }]))), false);
	assert.equal(sameSnapshot(a, snapshot(startState([{ text: "ab" }]))), false);
});

const layoutFor = (mark, ascent) => {
	const measure = (text) => estimate(text);
	if (ascent) measure.ascent = ascent;
	return layoutText({ x: 10, y: 20, fontSize: 12, leading: 14, ...mark }, measure);
};

test("the caret's box sits on the baseline, as tall as the font size before it", () => {
	const layout = layoutFor({ width: 200, height: 100, text: "ab" });
	const at = caretBox(layout, 1);
	assert.equal(at.x, 10 + 6);
	assert.equal(at.baseline, layout.lines[0].baseline);
	assert.equal(at.height, 12);
	assert.ok(Math.abs(at.top + 0.8 * 12 - at.baseline) < 1e-9, "estimated ascent 0.8em");
	// Mixed sizes: the caret takes the size of the text before it, at a run boundary too.
	const mixed = layoutFor({ width: 300, height: 100, text: "abcd", runs: [{ text: "ab", fontSize: 30 }, { text: "cd" }] });
	assert.equal(caretBox(mixed, 2).height, 30);
	assert.equal(caretBox(mixed, 3).height, 12);
	assert.equal(caretBox(mixed, 0).height, 30, "at the start: the first run's size");
	// With a measured ascent, the top follows it.
	const measured = layoutFor({ width: 200, height: 100, text: "ab" }, () => 9);
	assert.equal(caretBox(measured, 0).top, caretBox(measured, 0).baseline - 9);
});

test("the caret is placed below the box when the text overflows (the layout is unbounded)", () => {
	const mark = { width: 20, height: 14, text: "aaaa bbbb cccc" };
	const bounded = layoutFor(mark);
	const unbounded = layoutFor({ ...mark, height: Infinity });
	assert.ok(unbounded.lines.length > bounded.lines.length);
	assert.equal(caretBox(unbounded, 14).baseline, unbounded.lines.at(-1).baseline);
});

test("up and down keep the x they started at; Home and End go to the ends of the line", () => {
	const layout = layoutFor({ width: 40, height: Infinity, text: "aaaa\nbb\ncccccc" });
	// Offsets: "aaaa" 0-4, "bb" 5-7, "cccccc" 8-14. Caret after "aaa" (x = 10 + 18).
	assert.equal(verticalOffset(layout, 3, 1), 7, "the shorter line: its end");
	assert.equal(verticalOffset(layout, 3, 1, 10 + 18), 7);
	assert.equal(verticalOffset(layout, 7, 1, 10 + 18), 11, "goal x brings it back out on the longer line");
	assert.equal(verticalOffset(layout, 3, -1), null);
	assert.equal(verticalOffset(layout, 11, 1), null);
	assert.equal(lineEdge(layout, 6, "home"), 5);
	assert.equal(lineEdge(layout, 6, "end"), 7);
	const state = startState("aaaa\nbb\ncccccc", 3);
	const down = runCommand(state, "down", layout, null);
	assert.equal(selectionOffsets(down.state).head, 7);
	assert.equal(down.vertical, true);
	assert.equal(selectionOffsets(runCommand(state, "end", layout).state).head, 4);
});

test("the key map: ⌥ word, ⌘ line and text ends, ⌘A", () => {
	assert.equal(commandForKey(key("ArrowLeft", { altKey: true })), "wordLeft");
	assert.equal(commandForKey(key("ArrowRight", { altKey: true, shiftKey: true })), "wordRight");
	assert.equal(commandForKey(key("ArrowLeft", { metaKey: true })), "home");
	assert.equal(commandForKey(key("ArrowRight", { metaKey: true })), "end");
	assert.equal(commandForKey(key("ArrowUp", { metaKey: true })), "textStart");
	assert.equal(commandForKey(key("ArrowDown", { metaKey: true })), "textEnd");
	assert.equal(commandForKey(key("a", { metaKey: true })), "selectAll");
	assert.equal(commandForKey(key("A", { ctrlKey: true })), "selectAll");
	assert.equal(commandForKey(key("ArrowLeft", { ctrlKey: true })), "wordLeft");
	assert.equal(commandForKey(key("Home", { shiftKey: true })), "home");
});

test("word boundaries: letters and digits are words, the rest is not; across spaces, punctuation, newlines", () => {
	const text = "hello, big_world 42\nné x";
	assert.equal(wordAfter(text, 0), 5);
	assert.equal(wordAfter(text, 5), 16, "skips \", \" then the word (underscore is a word character)");
	assert.equal(wordAfter(text, 16), 19);
	assert.equal(wordAfter(text, 19), 22, "over the newline into the next paragraph's word");
	assert.equal(wordAfter(text, text.length), text.length);
	assert.equal(wordBefore(text, 16), 7);
	assert.equal(wordBefore(text, 7), 0);
	assert.equal(wordBefore(text, 0), 0);
	assert.equal(wordBefore(text, 22), 20);
	assert.equal(wordBefore(text, 20), 17, "back over the newline");
	assert.equal(wordAfter("a😀b", 1), 4, "an emoji is not a word character, a letter after it is");
});

test("double-click selects a word (or a run of spaces or punctuation), triple-click a paragraph", () => {
	const text = "hello, world\nsecond line";
	assert.deepEqual(wordRange(text, 2), [0, 5]);
	assert.deepEqual(wordRange(text, 0), [0, 5]);
	assert.deepEqual(wordRange(text, 5), [5, 7], "the comma and the space");
	assert.deepEqual(wordRange(text, 12), [7, 12], "at a paragraph's end: the word before");
	assert.deepEqual(wordRange(text, 13), [13, 19]);
	assert.deepEqual(wordRange("", 0), [0, 0]);
	assert.deepEqual(wordRange("a\n\nb", 2), [2, 2], "an empty paragraph");
	assert.deepEqual(paragraphRange(text, 3), [0, 12]);
	assert.deepEqual(paragraphRange(text, 12), [0, 12]);
	assert.deepEqual(paragraphRange(text, 13), [13, 24]);
	assert.deepEqual(paragraphRange("a\n\nb", 2), [2, 2]);
});

test("⇧ extends from the anchor; plain movement collapses; ⌥ and ⌘ move the head", () => {
	const state = startState("one two three", 4);
	const extended = runCommand(state, "right", null, null, true).state;
	assert.deepEqual(selectionOffsets(extended), { anchor: 4, head: 5 });
	const further = runCommand(runCommand(extended, "wordRight", null, null, true).state, "left", null, null, true).state;
	assert.deepEqual(selectionOffsets(further), { anchor: 4, head: 6 }, "the word end is 7, then ← is one back");
	assert.deepEqual(selectionOffsets(runCommand(state, "wordRight").state), { anchor: 7, head: 7 });
	assert.deepEqual(selectionOffsets(runCommand(state, "wordLeft").state), { anchor: 0, head: 0 });
	assert.deepEqual(selectionOffsets(runCommand(state, "textEnd", null, null, true).state), { anchor: 4, head: 13 });
	assert.deepEqual(selectionOffsets(runCommand(state, "textStart", null, null, true).state), { anchor: 4, head: 0 });
	assert.deepEqual(selectionOffsets(runCommand(state, "selectAll").state), { anchor: 0, head: 13 });
	// A selection collapses to its edge on ← and →, and ⇧← shrinks it.
	const selected = select(state, 2, 8);
	assert.equal(selectionOffsets(runCommand(selected, "left").state).head, 2);
	assert.equal(selectionOffsets(runCommand(selected, "right").state).head, 8);
	assert.deepEqual(selectionOffsets(runCommand(selected, "left", null, null, true).state), { anchor: 2, head: 7 });
	// ← steps over a surrogate pair whole.
	assert.equal(selectionOffsets(runCommand(startState("a😀"), "left").state).head, 1);
});

test("⌘←/→ go to the ends of the visual line; ⇧ extends; ↑ on the first line goes to the start, ↓ on the last to the end", () => {
	const layout = layoutFor({ width: 40, height: Infinity, text: "aaaa bbbb cccc" }); // wraps at each word: 0-4, 5-9, 10-14
	let state = startState("aaaa bbbb cccc", 7);
	assert.equal(selectionOffsets(runCommand(state, "home", layout).state).head, 5);
	assert.equal(selectionOffsets(runCommand(state, "end", layout).state).head, 9);
	assert.deepEqual(selectionOffsets(runCommand(state, "end", layout, null, true).state), { anchor: 7, head: 9 });
	assert.equal(selectionOffsets(runCommand(select(state, 2), "up", layout).state).head, 0);
	assert.equal(selectionOffsets(runCommand(select(state, 12), "down", layout).state).head, 14);
	assert.deepEqual(selectionOffsets(runCommand(state, "up", layout, null, true).state).anchor, 7);
});

test("typing over a selection replaces it; Backspace and Delete delete it", () => {
	assert.equal(snapshot(insertText(select(startState("hello"), 1, 4), "X")).text, "hXo");
	assert.equal(snapshot(run(select(startState("hello"), 1, 4), "delete")).text, "ho");
	assert.equal(snapshot(run(select(startState("hello"), 4, 1), "backspace")).text, "ho", "a backwards selection too");
	assert.equal(snapshot(run(runCommand(startState("ab\ncd", 1), "textEnd", null, null, true).state, "backspace")).text, "a", "across a paragraph break");
});

test("selection rectangles: one per line, on the glyphs; wrapped lines, mixed sizes, selected newlines", () => {
	const layout = layoutFor({ width: 40, height: Infinity, text: "aaaa bbbb cccc" });
	const rects = selectionRects(layout, 2, 12);
	assert.equal(rects.length, 3);
	assert.equal(rects[0].x, 10 + 12);
	assert.equal(rects[0].width, 12);
	assert.ok(Math.abs(rects[0].top - (layout.lines[0].baseline - 9.6)) < 1e-9);
	assert.ok(Math.abs(rects[0].height - 12.6) < 1e-9, "ascent plus a quarter em of descent");
	assert.equal(rects[1].x, 10);
	assert.equal(rects[1].width, 24, "the whole second line");
	assert.equal(rects[2].width, 12, "the first two characters of the third");
	assert.deepEqual(selectionRects(layout, 3, 3), []);
	// Mixed sizes: the taller line's highlight is taller, and a line's height comes from its tallest segment.
	const mixed = layoutFor({ width: 300, height: Infinity, text: "ab\ncd", runs: [{ text: "ab\n", fontSize: 30 }, { text: "cd" }] });
	const [big, small] = selectionRects(mixed, 0, 5);
	assert.ok(Math.abs(big.height - 31.5) < 1e-9);
	assert.ok(Math.abs(small.height - 12.6) < 1e-9);
	assert.ok(big.top + big.height < small.top + small.height + 40);
	// A selected newline adds a space's width; an empty line shows as that width alone.
	const lines = layoutFor({ width: 300, height: Infinity, text: "ab\n\ncd" });
	const crossing = selectionRects(lines, 1, 4);
	assert.equal(crossing.length, 2, "the third line is touched only at its start: nothing to draw");
	assert.equal(crossing[0].width, 6 + 6, "the b and the newline");
	assert.equal(crossing[1].width, 6, "the empty line");
	// Centred text: rectangles follow the glyphs.
	const centred = layoutFor({ width: 100, height: Infinity, text: "abcd", align: "center", x: 50 });
	assert.equal(selectionRects(centred, 0, 4)[0].x, centred.lines[0].x);
});

test("overflow: the lines the Frame drops are those the bounded layout lacks", () => {
	const mark = { width: 20, height: 14, text: "aaaa bbbb cccc" };
	const bounded = layoutFor(mark);
	const unbounded = layoutFor({ ...mark, height: Infinity });
	const dropped = overflowLines(bounded, unbounded);
	assert.equal(dropped.length, unbounded.lines.length - bounded.lines.length);
	assert.ok(dropped.length > 0);
	assert.equal(dropped[0], unbounded.lines[bounded.lines.length]);
	assert.deepEqual(overflowLines(layoutFor({ ...mark, height: 1000 }), unbounded), []);
});

test("offsetAt: points left of, right of, above and below the text", () => {
	const layout = layoutFor({ width: 40, height: Infinity, text: "aaaa\nbb\ncccccc" });
	assert.equal(offsetAt(layout, { x: -50, y: layout.lines[1].baseline }), 5, "left of a line: its start");
	assert.equal(offsetAt(layout, { x: 500, y: layout.lines[1].baseline }), 7, "right of a line: its end");
	assert.equal(offsetAt(layout, { x: 22, y: -100 }), 2, "above: the first line, by x");
	assert.equal(offsetAt(layout, { x: 22, y: 1000 }), 10, "below: the last line, by x");
	assert.equal(offsetAt(layout, { x: -5, y: -5 }), 0);
	assert.equal(offsetAt(layout, { x: 999, y: 999 }), 14);
});

test("composition: in-progress text shows over the selection or at the caret; the base state is untouched", () => {
	const base = select(startState("hello world"), 0, 5);
	const { state, range } = composeOver(base, "かん");
	assert.equal(snapshot(state).text, "かん world");
	assert.deepEqual(range, { from: 0, to: 2 });
	assert.equal(selectionOffsets(state).head, 2);
	assert.equal(snapshot(base).text, "hello world");
	const caret = composeOver(startState("ab", 1), "XY");
	assert.equal(snapshot(caret.state).text, "aXYb");
	assert.deepEqual(caret.range, { from: 1, to: 3 });
	// Each update starts from the base, so a shorter text replaces a longer one.
	assert.equal(snapshot(composeOver(base, "か").state).text, "か world");
	assert.deepEqual(composeOver(base, ""), { state: base, range: null });
});

test("composition ends as one undo step; an empty or cancelled one restores the base", () => {
	const base = select(startState("hello world"), 0, 5);
	const done = commitComposition(base, "漢字");
	assert.equal(snapshot(done).text, "漢字 world");
	assert.equal(snapshot(run(done, "undo")).text, "hello world", "a single undo undoes the whole composition");
	assert.equal(commitComposition(base, ""), base);
	assert.equal(snapshot(run(done, "undo")).text, "hello world");
});

test("insertReplacementText replaces the character before the caret (whole surrogate pairs); a selection is replaced as typed", () => {
	assert.equal(snapshot(replacePrevious(startState("cafe", 4), "é")).text, "café");
	assert.equal(snapshot(replacePrevious(startState("a😀", 3), "b")).text, "ab");
	assert.equal(snapshot(replacePrevious(startState("abc", 0), "x")).text, "xabc");
	assert.equal(snapshot(replacePrevious(select(startState("abc"), 0, 2), "x")).text, "xc");
});

// ---- Styling the selection (ticket 08).
import { applyStyle, toggleStyle, selectionStyles } from "../app/text-editor/editing.js";

test("⌘B and ⌘I are the bold and italic commands", () => {
	assert.equal(commandForKey(key("b", { metaKey: true })), "bold");
	assert.equal(commandForKey(key("B", { ctrlKey: true })), "bold");
	assert.equal(commandForKey(key("i", { metaKey: true })), "italic");
	assert.equal(commandForKey(key("i", { metaKey: true, altKey: true })), null);
});

test("⌘B toggles weight 700 over the selection and back to no override", () => {
	let state = select(startState("hello world"), 0, 5);
	state = run(state, "bold");
	assert.deepEqual(snapshot(state).runs, [{ text: "hello", weight: 700 }, { text: " world" }]);
	assert.deepEqual(selectionStyles(state).weight, [700]);
	state = run(state, "bold");
	assert.deepEqual(snapshot(state).runs, [], "no override left: runs merge back to plain text");
	// A mixed selection is not "all bold": the toggle bolds it all.
	state = run(select(run(select(startState("hello world"), 0, 5), "bold"), 0, 11), "bold");
	assert.deepEqual(snapshot(state).runs, [{ text: "hello world", weight: 700 }]);
});

test("⌘I toggles italic; with the node's own value being italic it falls back to normal", () => {
	let state = select(startState("ab"), 0, 2);
	state = runCommand(state, "italic").state;
	assert.deepEqual(snapshot(state).runs, [{ text: "ab", fontStyle: "italic" }]);
	state = runCommand(state, "italic").state;
	assert.deepEqual(snapshot(state).runs, []);
	// Node is italic: nothing set means italic, so the toggle writes "normal".
	state = runCommand(select(startState("ab"), 0, 2), "italic", null, null, false, { fontStyle: "italic" }).state;
	assert.deepEqual(snapshot(state).runs, [{ text: "ab", fontStyle: "normal" }]);
});

test("a collapsed caret stores the style for the next typed text", () => {
	let state = select(startState("ab"), 1);
	state = run(state, "bold");
	assert.deepEqual(selectionStyles(state).weight, [700]);
	state = insertText(state, "X");
	assert.deepEqual(snapshot(state).runs, [{ text: "a" }, { text: "X", weight: 700 }, { text: "b" }]);
	// Toggling off at a caret inside bold text types unbold.
	let bold = run(select(startState("ab"), 0, 2), "bold");
	bold = run(select(bold, 1), "bold");
	bold = insertText(bold, "X");
	assert.deepEqual(snapshot(bold).runs, [{ text: "a", weight: 700 }, { text: "X" }, { text: "b", weight: 700 }]);
});

test("selectionStyles lists distinct values, undefined where no run sets the field", () => {
	let state = select(startState("abcd"), 0, 2);
	state = applyStyle(state, "fontSize", 20, 12);
	state = select(state, 0, 4);
	assert.deepEqual(selectionStyles(state).fontSize, [20, undefined]);
	assert.deepEqual(selectionStyles(state).fill, [undefined]);
	assert.deepEqual(selectionStyles(select(state, 3)).fontSize, [undefined]);
});

test("applyStyle styles the whole range; a value equal to the node's removes the override", () => {
	let state = select(startState("hello"), 0, 5);
	state = applyStyle(state, "fill", "red", "black");
	assert.deepEqual(snapshot(state).runs, [{ text: "hello", fill: "red" }]);
	state = applyStyle(state, "fill", "blue", "black");
	assert.deepEqual(snapshot(state).runs, [{ text: "hello", fill: "blue" }]);
	state = applyStyle(state, "fill", "black", "black");
	assert.deepEqual(snapshot(state).runs, []);
	state = applyStyle(select(state, 1, 3), "fontSize", 30, 12);
	assert.deepEqual(snapshot(state).runs, [{ text: "h" }, { text: "el", fontSize: 30 }, { text: "lo" }]);
	state = applyStyle(state, "fontSize", 12, 12);
	assert.deepEqual(snapshot(state).runs, []);
	// At a caret, a value equal to the node's stores "no override" for the next text.
	let caret = applyStyle(select(startState("ab"), 1), "fontSize", 30, 12);
	caret = insertText(applyStyle(caret, "fontSize", 12, 12), "X");
	assert.deepEqual(snapshot(caret).runs, []);
});

test("styling is undoable through the editor's history", () => {
	let state = select(startState("hello"), 0, 5);
	state = run(state, "bold");
	state = run(state, "undo");
	assert.deepEqual(snapshot(state).runs, []);
});

test("clipboard: copy slices the selection's runs as stored; an empty selection copies nothing", () => {
	const state = select(startState([{ text: "ab", weight: 700 }, { text: "cd" }, { text: "ef", fill: "red" }]), 1, 5);
	assert.deepEqual(selectionClip(state), { runs: [{ text: "b", weight: 700 }, { text: "cd" }, { text: "e", fill: "red" }], text: "bcde" });
	assert.equal(selectionClip(select(state, 2)), null);
	assert.deepEqual(sliceRuns(state, 5, 1), sliceRuns(state, 1, 5), "order of the offsets does not matter");
});

test("clipboard: copy from one doc pastes with styles into another, over its selection, in one undo step", () => {
	const source = select(startState([{ text: "ab", weight: 700 }, { text: "\ncd", fill: "red" }]), 1, 4);
	const { runs } = selectionClip(source);
	const target = select(startState("0123"), 1, 3);
	const next = insertRuns(target, runs, {});
	// (a newline takes the style of the text before it, as docToRuns documents)
	assert.deepEqual(snapshot(next).runs, [{ text: "0" }, { text: "b\n", weight: 700 }, { text: "c", fill: "red" }, { text: "3" }]);
	assert.equal(snapshot(next).text, "0b\nc3");
	assert.equal(snapshot(next).text.split("\n").length, 2, "the newline splits a paragraph");
	assert.equal(selectionOffsets(next).head, 4, "the caret ends after the pasted text");
	assert.equal(snapshot(run(next, "undo")).text, "0123", "one transaction");
});

test("clipboard: pasted properties equal to the node's own become no override", () => {
	const next = insertRuns(startState("x", 0), [{ text: "a", weight: 400, fill: "red" }, { text: "b", weight: 700 }], { weight: 400 });
	assert.deepEqual(snapshot(next).runs, [{ text: "a", fill: "red" }, { text: "b", weight: 700 }, { text: "x" }]);
	assert.deepEqual(snapshot(insertRuns(startState("x", 0), [{ text: "a", weight: 400 }], { weight: 400 })).runs, [], "nothing styled: no runs");
});

test("clipboard: an empty or all-empty paste changes nothing", () => {
	const state = startState("abc");
	assert.equal(insertRuns(state, [], {}), state);
	assert.equal(insertRuns(state, [{ text: "" }], {}), state);
});
