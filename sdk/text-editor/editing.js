// The text editor's pure logic (ADR 0030, ticket 05): keys to commands, ProseMirror state to Runs, and the
// caret's geometry from a text layout. DOM-free; the hidden textarea, caret element and commit live in
// session.js. Loaded only when editing starts.
import { Slice } from "../../vendor/prosemirror/prosemirror-model.js";
import { EditorState, TextSelection } from "../../vendor/prosemirror/prosemirror-state.js";
import { deleteSelection, joinBackward, joinForward, splitBlockKeepMarks } from "../../vendor/prosemirror/prosemirror-commands.js";
import { history, undo, redo } from "../../vendor/prosemirror/prosemirror-history.js";
import { schema, RUN_PROPS, runsToDoc, docToRuns, posToOffset, offsetToPos } from "./model.js";
import { advance, caretAt, offsetAt } from "../text-layout.js";

// A fresh editor state for Runs (or a plain string), the caret at `offset` (default: the end).
export function startState(runsOrText, offset = Infinity) {
	const doc = runsToDoc(runsOrText);
	return EditorState.create({ schema, doc, selection: TextSelection.create(doc, offsetToPos(doc, offset)), plugins: [history()] });
}

// What the node stores: the plain text and the Runs (`[]` when nothing is styled, as an unstyled node keeps only text).
export function snapshot(state) {
	const runs = docToRuns(state.doc);
	return { text: runs.map((run) => run.text).join(""), runs: runs.some((run) => Object.keys(run).length > 1) ? runs : [] };
}

export const sameSnapshot = (a, b) => a.text === b.text && JSON.stringify(a.runs) === JSON.stringify(b.runs);

// The selection as offsets into the plain text.
export const selectionOffsets = (state) => ({ anchor: posToOffset(state.doc, state.selection.anchor), head: posToOffset(state.doc, state.selection.head) });

export const textLength = (state) => posToOffset(state.doc, state.doc.content.size);

export function select(state, anchor, head = anchor) {
	const { doc } = state;
	return state.apply(state.tr.setSelection(TextSelection.create(doc, offsetToPos(doc, anchor), offsetToPos(doc, head))));
}

// ---- Keys. `commandForKey` is the whole keyboard map, as data: a command name or null. ⇧ never changes the
// command; it is passed to `runCommand` as `extend` (movement commands then move the head and keep the anchor).
const ARROWS = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
export function commandForKey({ key, metaKey = false, ctrlKey = false, shiftKey = false, altKey = false }) {
	if (metaKey || ctrlKey) {
		const k = key.toLowerCase();
		if (k === "a" && !altKey) return "selectAll";
		if (k === "b" && !altKey && !shiftKey) return "bold";
		if (k === "i" && !altKey && !shiftKey) return "italic";
		if (k === "z") return shiftKey ? "redo" : "undo";
		if (metaKey) return altKey ? null : ({ ArrowLeft: "home", ArrowRight: "end", ArrowUp: "textStart", ArrowDown: "textEnd" }[key] ?? null);
		if (k === "y") return "redo";
		return { ArrowLeft: "wordLeft", ArrowRight: "wordRight" }[key] ?? null;
	}
	if (altKey) return { ArrowLeft: "wordLeft", ArrowRight: "wordRight" }[key] ?? null;
	if (key === "Escape") return "leave";
	if (key === "Enter") return "enter";
	return { Backspace: "backspace", Delete: "delete", ...ARROWS, Home: "home", End: "end" }[key] ?? null;
}

// ---- Styles (ticket 08). A style is a mark with a `value` attr; each property has at most one value over a range.

// The values each style property takes over the selection (or at a collapsed caret: the stored marks, else the marks
// the next typed text would take): { weight: [...], ... }, distinct and in order of appearance. `undefined` stands
// for "not set by a run" (the node's own field shows there).
export function selectionStyles(state) {
	const out = Object.fromEntries(RUN_PROPS.map((prop) => [prop, []]));
	const add = (prop, marks) => {
		const value = marks.find((mark) => mark.type.name === prop)?.attrs.value;
		if (!out[prop].includes(value)) out[prop].push(value);
	};
	const { from, to, empty, $from } = state.selection;
	if (empty) {
		const marks = state.storedMarks ?? $from.marks();
		for (const prop of RUN_PROPS) add(prop, marks);
	} else state.doc.nodesBetween(from, to, (node) => void (node.isText && RUN_PROPS.forEach((prop) => add(prop, node.marks))));
	for (const prop of RUN_PROPS) if (!out[prop].length) out[prop].push(undefined);
	return out;
}

// Styles `field` with `value` over the selection; at a caret, the next typed text (stored marks). A value equal to `base`
// (the node's own) or null removes the mark instead, so the Runs merge back. Returns the next state.
export function applyStyle(state, field, value, base) {
	const type = schema.marks[field];
	if (!type) return state;
	const mark = value === null || value === undefined || value === base ? null : type.create({ value });
	const { from, to, empty, $from } = state.selection;
	if (empty) {
		const rest = (state.storedMarks ?? $from.marks()).filter((other) => other.type !== type);
		return state.apply(state.tr.setStoredMarks(mark ? mark.addToSet(rest) : rest));
	}
	const tr = state.tr.removeMark(from, to, type);
	return state.apply(mark ? tr.addMark(from, to, mark) : tr);
}

// ⌥ + arrows: each styled piece of a selection moves its own value of `field` (or `base`, the node's) by `delta`, so
// mixed leading or letter spacing step together and keep their differences. A value back at `base` is no override.
export function nudgeStyle(state, field, delta, base, { min = -Infinity } = {}) {
	const type = schema.marks[field];
	const { from, to, empty } = state.selection;
	if (!type || empty) return state;
	let tr = state.tr;
	state.doc.nodesBetween(from, to, (node, pos) => {
		if (!node.isText) return;
		const a = Math.max(from, pos);
		const b = Math.min(to, pos + node.nodeSize);
		const current = node.marks.find((mark) => mark.type === type)?.attrs.value ?? base;
		const next = Math.max(min, Math.round((current + delta) * 100) / 100);
		tr = tr.removeMark(a, b, type);
		if (next !== base) tr = tr.addMark(a, b, type.create({ value: next }));
	});
	return state.apply(tr);
}

// ⌘B and ⌘I: when the whole selection (or the caret) already has `on`, take it off (back to the node's own value, or
// `fallback` when the node's own is `on`), else put it on.
export function toggleStyle(state, field, on, fallback, base) {
	const values = selectionStyles(state)[field].map((value) => value ?? base);
	const allOn = values.every((value) => value === on);
	return applyStyle(state, field, allOn ? (base === on ? fallback : base) : on, base);
}

// ---- Words and paragraphs (Unicode-aware: letters, digits and "_" are word characters; everything else is not).
const isWordChar = (c) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);
const charBefore = (text, at) => (at > 0 ? text.slice(at - unitsBefore(text, at), at) : undefined);
const charAfter = (text, at) => (at < text.length ? text.slice(at, at + unitsAfter(text, at)) : undefined);

// The offset ⌥← goes to: back over non-word characters, then over the word.
export function wordBefore(text, at) {
	while (at > 0 && !isWordChar(charBefore(text, at))) at -= charBefore(text, at).length;
	while (at > 0 && isWordChar(charBefore(text, at))) at -= charBefore(text, at).length;
	return at;
}

// The offset ⌥→ goes to: forward over non-word characters, then over the word.
export function wordAfter(text, at) {
	while (at < text.length && !isWordChar(charAfter(text, at))) at += charAfter(text, at).length;
	while (at < text.length && isWordChar(charAfter(text, at))) at += charAfter(text, at).length;
	return at;
}

// What a double-click at `at` selects: the word around the character after it (else before it); on a space or punctuation,
// the run of such characters. Stays within the paragraph; [at, at] for a bare newline or an empty text.
export function wordRange(text, at) {
	const [start, end] = paragraphRange(text, at);
	const after = at < end ? charAfter(text, at) : undefined;
	const near = after ?? (at > start ? charBefore(text, at) : undefined);
	if (near === undefined) return [at, at];
	const kind = isWordChar(near);
	const matches = (c) => c !== undefined && c !== "\n" && isWordChar(c) === kind;
	let from = after === undefined ? at - near.length : at;
	let to = from + near.length;
	while (from > start && matches(charBefore(text, from))) from -= charBefore(text, from).length;
	while (to < end && matches(charAfter(text, to))) to += charAfter(text, to).length;
	return [from, to];
}

// What a triple-click at `at` selects: its paragraph, without the newline.
export function paragraphRange(text, at) {
	const from = text.lastIndexOf("\n", at - 1) + 1;
	const next = text.indexOf("\n", at);
	return [from, next < 0 ? text.length : next];
}

// Runs a ProseMirror command against a state: the next state, or the same one when it didn't apply.
const apply = (state, command) => {
	let next = state;
	command(state, (tr) => (next = state.apply(tr)));
	return next;
};

// How many UTF-16 units a delete takes: a surrogate pair goes whole.
const unitsBefore = (text, at) => (at >= 2 && /[\uDC00-\uDFFF]/.test(text[at - 1]) && /[\uD800-\uDBFF]/.test(text[at - 2]) ? 2 : 1);
const unitsAfter = (text, at) => (/[\uD800-\uDBFF]/.test(text[at] ?? "") && /[\uDC00-\uDFFF]/.test(text[at + 1] ?? "") ? 2 : 1);

const backspace = (state, dispatch) => {
	if (!state.selection.empty) return deleteSelection(state, dispatch);
	const { $from } = state.selection;
	if ($from.parentOffset === 0) return joinBackward(state, dispatch);
	dispatch?.(state.tr.delete($from.pos - unitsBefore($from.parent.textContent, $from.parentOffset), $from.pos));
	return true;
};

const forwardDelete = (state, dispatch) => {
	if (!state.selection.empty) return deleteSelection(state, dispatch);
	const { $from } = state.selection;
	if ($from.parentOffset === $from.parent.content.size) return joinForward(state, dispatch);
	dispatch?.(state.tr.delete($from.pos, $from.pos + unitsAfter($from.parent.textContent, $from.parentOffset)));
	return true;
};

// Typed or pasted text replaces the selection and takes the style before the caret (ProseMirror's marks at the cursor);
// a newline splits the paragraph, keeping the style.
export function insertText(state, text) {
	let next = state;
	String(text).replace(/\r\n?/g, "\n").split("\n").forEach((piece, i) => {
		if (i) next = apply(next, splitBlockKeepMarks);
		if (piece) next = next.apply(next.tr.insertText(piece));
	});
	return next;
}

// ---- Clipboard (ticket 09).

// The Runs of the text between offsets `from` and `to`, as stored (each run keeps only its own style keys).
export function sliceRuns(state, from, to) {
	const lo = Math.max(0, Math.min(from, to));
	const hi = Math.max(from, to);
	const out = [];
	let at = 0;
	for (const run of docToRuns(state.doc)) {
		const a = Math.max(lo, at);
		const b = Math.min(hi, at + run.text.length);
		if (b > a) out.push({ ...run, text: run.text.slice(a - at, b - at) });
		at += run.text.length;
	}
	return out;
}

// The selection's runs and plain text, for copy and cut: null when the selection is empty.
export function selectionClip(state) {
	const { anchor, head } = selectionOffsets(state);
	if (anchor === head) return null;
	const runs = sliceRuns(state, anchor, head);
	return { runs, text: runs.map((run) => run.text).join("") };
}

// Pasted `runs` replace the selection as one transaction. A property equal to `base` (the node's own value) is dropped,
// so it is no override; "\n" in a run splits the paragraph; styles are kept. The caret ends after the pasted text.
export function insertRuns(state, runs, base = {}) {
	const clean = runs.map((run) => {
		const out = { text: String(run.text).replace(/\r\n?/g, "\n") };
		for (const prop of RUN_PROPS) if (run[prop] !== undefined && run[prop] !== null && run[prop] !== base[prop]) out[prop] = run[prop];
		return out;
	});
	if (!clean.some((run) => run.text)) return state;
	const { content } = runsToDoc(clean);
	return state.apply(state.tr.replaceSelection(new Slice(content, 1, 1)).scrollIntoView());
}

// ---- IME composition (ticket 07). The session keeps the state from before the composition (`base`) and shows
// `composeOver(base, text)` while it runs, so nothing provisional ever reaches the history; `commitComposition`
// makes the one real transaction.

// `base` with the in-progress `text` over its selection (or at its caret): { state, range } where `range` is
// { from, to } in plain-text offsets (what to underline), or null when `text` is empty (then `state` is `base`).
export function composeOver(base, text) {
	const clean = String(text ?? "").replace(/\r\n?/g, "\n");
	if (!clean) return { state: base, range: null };
	const { anchor, head } = selectionOffsets(base);
	const from = Math.min(anchor, head);
	return { state: insertText(base, clean), range: { from, to: from + clean.length } };
}

// The end of a composition: the final text as one transaction from `base`; an empty or cancelled one gives `base` back.
export const commitComposition = (base, text) => (text ? insertText(base, text) : base);

// An input method replacing the character before the caret (`insertReplacementText`, the accent menu): with a
// selection it replaces the selection, as typing does; at the text's start it just inserts.
export function replacePrevious(state, text) {
	const { anchor, head } = selectionOffsets(state);
	if (anchor !== head || head === 0) return insertText(state, text);
	const before = state.doc.textBetween(0, state.doc.content.size, "\n").slice(0, head);
	return insertText(select(state, head - unitsBefore(before, head), head), text);
}

// The offset one line up or down from `offset`, at x `goalX` (the caret's own x when null); null at the first or last line.
export function verticalOffset(layout, offset, direction, goalX = null) {
	const here = caretAt(layout, offset);
	const line = layout.lines[here.line + direction];
	if (!line) return null;
	return offsetAt(layout, { x: goalX ?? here.x, y: line.baseline });
}

// Where Home and End go: the start of the caret's line and the end of its drawn text.
export function lineEdge(layout, offset, edge) {
	const line = layout.lines[caretAt(layout, offset).line];
	return edge === "home" ? line.start : line.start + line.text.length;
}

// Runs a command by name. `layout` (the text laid out unbounded, see session.js) is needed for up, down, home and end;
// `goalX` is the x an up or down keeps (null: the caret's own); `extend` (⇧) moves only the head of a movement.
// Returns { state, vertical }: `vertical` is true when the caret moved up or down, so its goal x stays.
// `base` is the node's own style values ({ weight, fontStyle, ... }), for ⌘B and ⌘I.
export function runCommand(state, command, layout = null, goalX = null, extend = false, base = {}) {
	const { head, anchor } = selectionOffsets(state);
	const { from, to } = state.selection;
	const length = textLength(state);
	const text = () => state.doc.textBetween(0, state.doc.content.size, "\n");
	// A movement: the caret goes to `at`, or (⇧) the head does.
	const go = (at, vertical) => ({ state: extend ? select(state, anchor, at) : select(state, at), ...(vertical && { vertical }) });
	// ← and → collapse a selection to its edge; with ⇧ they extend it.
	const step = (direction) => {
		if (!extend && anchor !== head) return { state: select(state, posToOffset(state.doc, direction < 0 ? from : to)) };
		const t = text();
		return go(direction < 0 ? head - (charBefore(t, head)?.length ?? 0) : head + (charAfter(t, head)?.length ?? 0));
	};
	switch (command) {
		case "undo":
			return { state: apply(state, undo) };
		case "redo":
			return { state: apply(state, redo) };
		case "bold":
			return { state: toggleStyle(state, "weight", 700, 400, base.weight ?? null) };
		case "italic":
			return { state: toggleStyle(state, "fontStyle", "italic", "normal", base.fontStyle ?? "normal") };
		case "backspace":
			return { state: apply(state, backspace) };
		case "delete":
			return { state: apply(state, forwardDelete) };
		case "enter":
			return { state: apply(state, splitBlockKeepMarks) };
		case "selectAll":
			return { state: select(state, 0, length) };
		case "left":
			return step(-1);
		case "right":
			return step(1);
		case "wordLeft":
			return go(wordBefore(text(), head));
		case "wordRight":
			return go(wordAfter(text(), head));
		case "textStart":
			return go(0);
		case "textEnd":
			return go(length);
		case "up":
		case "down": {
			const up = command === "up";
			const next = layout ? verticalOffset(layout, head, up ? -1 : 1, goalX) : undefined;
			// Past the first or last line the caret goes to the text's end, as in any text field.
			return go(next === undefined ? head : next ?? (up ? 0 : length), true);
		}
		case "home":
		case "end":
			return layout ? go(lineEdge(layout, head, command)) : { state };
		default:
			return { state };
	}
}

// ---- Selection and overflow geometry, from a layout (unbounded, as the session lays it out).
const ascentOf = (measure, segment) => measure.ascent?.(segment.font) ?? 0.8 * segment.fontSize;

// x of `offset` on `line` (clamped to the drawn text).
function xIn(layout, line, offset) {
	const at = Math.max(line.start, Math.min(offset, line.start + line.text.length));
	const segment = line.segments.findLast((s) => s.start <= at) ?? line.segments[0];
	const inside = Math.max(0, Math.min(at, segment.end) - segment.start);
	return segment.x + advance(layout.measure, segment.text.slice(0, inside), segment);
}

// The line's vertical extent: from the tallest ascent above the baseline to a descent of a quarter of its largest font size.
export function lineBox(layout, line) {
	const ascent = Math.max(...line.segments.map((s) => ascentOf(layout.measure, s)));
	const size = Math.max(...line.segments.map((s) => s.fontSize));
	return { top: line.baseline - ascent, height: ascent + 0.25 * size };
}

// The selection [from, to) as rectangles in the text's points, one per line it touches: [{ x, top, width, height }].
// A selected newline adds a space's width at the end of its line, so an empty line shows.
export function selectionRects(layout, from, to) {
	const rects = [];
	if (!(to > from)) return rects;
	layout.lines.forEach((line, i) => {
		const textEnd = line.start + line.text.length;
		if (to <= line.start || from > line.end) return;
		const next = layout.lines[i + 1];
		const newline = from <= line.end && to > line.end && !(next && next.start === line.end);
		const a = Math.min(Math.max(from, line.start), textEnd);
		const b = Math.min(to, textEnd);
		if (b <= a && !newline) return;
		const x = xIn(layout, line, a);
		const width = xIn(layout, line, b) - x + (newline ? layout.measure(" ", line.segments.at(-1).font) : 0);
		rects.push({ x, width, ...lineBox(layout, line) });
	});
	return rects;
}

// The lines of `unbounded` the Frame drops: those `bounded` (the same mark laid out with its real height) doesn't keep.
export function overflowLines(bounded, unbounded) {
	const kept = new Set(bounded.lines.map((line) => line.start));
	return unbounded.lines.filter((line) => !kept.has(line.start));
}

// The caret's box in the text's own points for `offset`: its x, the baseline, and a top and height from the style of the
// text before the caret (typed text takes it): the em box above the baseline, the font size tall.
export function caretBox(layout, offset) {
	const { x, baseline, line } = caretAt(layout, offset);
	const segments = layout.lines[line].segments;
	const segment = segments.findLast((s) => s.start < offset) ?? segments[0];
	const ascent = layout.measure.ascent?.(segment.font) ?? 0.8 * segment.fontSize;
	return { x, baseline, top: baseline - ascent, height: segment.fontSize };
}
