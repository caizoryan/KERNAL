// The browser client: connects to the Document named in the URL (/d/<name>), evaluates it
// and shows it on a Board.

import h from "solid-js/h";
import { render } from "solid-js/web";
import { Show, createEffect, createSignal } from "solid-js";
import { createEvaluator } from "/core/evaluate.js";
import { loadComponents } from "./components.js";
import { connect } from "./channel.js";
import { Board } from "./board.js";

const name = decodeURIComponent(location.pathname.split("/")[2]);
const author = `tab-${crypto.randomUUID().slice(0, 8)}`;

const { components, failures } = await loadComponents();
const { document, transact, snapshot } = connect(name, author);

addEventListener("keydown", (event) => {
	if ((event.metaKey || event.ctrlKey) && event.key === "s") {
		event.preventDefault();
		snapshot();
	}
});

render(() => {
	const [results, setResults] = createSignal({});
	const evaluator = createEvaluator(components, { failures, onResults: setResults });
	createEffect(() => document() && evaluator.update(document()));
	return h(Show, { when: document }, () => Board({ document, components, results, transact }));
}, globalThis.document.body);
