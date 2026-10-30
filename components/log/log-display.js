// log's Display: each wired value as text, one block per wire. Scrolls on its own, so the wheel
// stays with it instead of panning the Board.
import h from "solid-js/h";
import { format } from "./format.js";

export function LogDisplay({ result }) {
	const values = () => result()?.inputs?.value ?? [];
	return h("div.log-preview", { onWheel: (event) => event.stopPropagation() }, () =>
		values().length ? values().map((value) => h("pre.log-entry", format(value))()) : h("p.log-empty", "wire something in")(),
	)();
}
