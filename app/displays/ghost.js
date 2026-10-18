// ghost's Display: the paper editor, with paragraph dragging and residue words.
import h from "solid-js/h";
import { GhostLayout } from "../ghost-layout.js";

export function GhostDisplay({ data, editFields }) {
	return h("div.controls", [GhostLayout({ data, editFields })]);
}
