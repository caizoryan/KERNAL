// fold's Display: the fold-line editor.
import h from "solid-js/h";
import { FoldLines } from "../fold-lines.js";

export function FoldDisplay({ data, edit, view, setView }) {
	return h("div.controls", [FoldLines({ value: () => data().lines, edit: (value, live) => edit("lines", value, live), data, view, setView })]);
}
