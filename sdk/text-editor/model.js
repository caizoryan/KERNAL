// The text editor's ProseMirror schema and its conversions to and from Runs (ADR 0030, spec decision 13).
// Imports the vendored model only; never loaded by renderers, only when editing starts.
import { Schema } from "../../vendor/prosemirror/prosemirror-model.js";

// The Run style properties, one mark each. A mark's `value` attr is the Run property's value; marks of the same
// type exclude each other (ProseMirror's default), so a range has at most one value per property.
export const RUN_PROPS = ["weight", "fontStyle", "fill", "fontFamily", "fontSize", "leading", "letterSpacing"];

const marks = {};
for (const name of RUN_PROPS) marks[name] = { attrs: { value: { default: null } } };

export const schema = new Schema({
	nodes: {
		doc: { content: "paragraph+" },
		paragraph: { content: "text*", group: "block", toDOM: () => ["p", 0] },
		text: { group: "inline" },
	},
	marks,
});

// A Run list (see core/runs.js) or a plain string -> doc. Paragraphs split on "\n"; an empty text is one empty
// paragraph. A run's text may span newlines; each piece keeps the run's style.
export function runsToDoc(runsOrText) {
	const runs = typeof runsOrText === "string" ? [{ text: runsOrText }] : Array.isArray(runsOrText) ? runsOrText : [];
	const paragraphs = [[]];
	for (const run of runs) {
		const text = String(run?.text ?? "");
		const marked = RUN_PROPS.filter((p) => run[p] !== undefined && run[p] !== null).map((p) => schema.marks[p].create({ value: run[p] }));
		text.split("\n").forEach((piece, i) => {
			if (i > 0) paragraphs.push([]);
			if (piece) paragraphs[paragraphs.length - 1].push(schema.text(piece, marked));
		});
	}
	return schema.node("doc", null, paragraphs.map((nodes) => schema.node("paragraph", null, nodes)));
}

const sameStyle = (a, b) => RUN_PROPS.every((p) => a[p] === b[p]);

// doc -> normalised Runs: identical neighbours merged, empty runs dropped, `{ text }` for unstyled text (no
// undefined keys). The "\n" between paragraphs lives in run text and takes the style of the text before it (the
// preceding run, which may itself be a newline's); before any text it is unstyled. So a style change that falls
// exactly on a newline moves to the next character; every other Runs value round-trips exactly.
export function docToRuns(doc) {
	const out = [];
	const push = (text, style) => {
		if (!text) return;
		const last = out[out.length - 1];
		if (last && sameStyle(last.style, style)) last.text += text;
		else out.push({ text, style });
	};
	doc.forEach((paragraph, _o, index) => {
		if (index > 0) push("\n", out.length ? out[out.length - 1].style : {});
		paragraph.forEach((node) => {
			const style = {};
			for (const mark of node.marks) style[mark.type.name] = mark.attrs.value;
			push(node.text, style);
		});
	});
	return out.map(({ text, style }) => {
		const run = { text };
		for (const p of RUN_PROPS) if (style[p] !== undefined) run[p] = style[p];
		return run;
	});
}

// Plain-text length of a paragraph node.
const lengthOf = (paragraph) => paragraph.content.size;

// ProseMirror position -> offset in the plain text (paragraph boundary = one "\n"). A position between
// paragraphs (not inside one) maps to the start of the paragraph after it, or the end of the text.
export function posToOffset(doc, pos) {
	const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
	const index = $pos.index(0);
	let offset = 0;
	for (let i = 0; i < index && i < doc.childCount; i++) offset += lengthOf(doc.child(i)) + 1;
	if ($pos.depth === 0) return index >= doc.childCount ? offset - 1 : offset;
	return offset + $pos.parentOffset;
}

// Offset in the plain text -> ProseMirror position inside a paragraph (clamped to the text).
export function offsetToPos(doc, offset) {
	let rest = Math.max(0, Math.floor(offset));
	let pos = 0;
	for (let i = 0; i < doc.childCount; i++) {
		const length = lengthOf(doc.child(i));
		if (rest <= length || i === doc.childCount - 1) return pos + 1 + Math.min(rest, length);
		rest -= length + 1;
		pos += length + 2;
	}
	return 1;
}
