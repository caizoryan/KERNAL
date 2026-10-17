// The browser client: connects to the Document named in the URL (/d/<name>), evaluates it
// and shows it on a Board.

import h from "solid-js/h";
import { render } from "solid-js/web";
import { Show, createEffect, createSignal } from "solid-js";
import { createEvaluator } from "/core/evaluate.js";
import { loadComponents } from "./components.js";
import { connect } from "./channel.js";
import { Board } from "./board.js";
import { Activity } from "./activity.js";
import { clock } from "./clock.js";
import { Transport } from "./transport.js";

const name = decodeURIComponent(location.pathname.split("/")[2]);
// One viewer per tab: the id lives in sessionStorage, so a reload keeps it (and its view state).
const viewer = sessionStorage.getItem("viewer") ?? `tab-${crypto.randomUUID().slice(0, 8)}`;
sessionStorage.setItem("viewer", viewer);

const { components, failures } = await loadComponents();
const { document, recent, transact, preview, undo, redo, snapshot, view, setView } = connect(name, viewer);

addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey)) return;
	const key = event.key.toLowerCase();
	if (key === "s") {
		event.preventDefault();
		snapshot();
	} else if (key === "z" && !isTextField(event.target)) {
		// Text fields keep their own undo while focused; elsewhere ⌘Z / ⇧⌘Z go to the Log.
		event.preventDefault();
		event.shiftKey ? redo() : undo();
	}
});

const isTextField = (element) => element.matches?.("input, textarea, [contenteditable]");

render(() => {
	const [results, setResults] = createSignal({});
	const evaluator = createEvaluator(components, { failures, onResults: setResults });
	createEffect(() => document() && evaluator.update(document()));
	createEffect(() => evaluator.setTime(clock.time()));
	const ready = () => document() && view() !== undefined;
	return h(Show, { when: ready }, () => [
		Board({ document, components, results, transact, preview, view, setView }),
		Activity({ recent, author: viewer }),
		Transport(),
	]);
}, globalThis.document.body);
