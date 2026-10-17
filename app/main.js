// The browser client: connects to the Document named in the URL (/d/<name>), evaluates it
// and shows it on a Board.

import h from "solid-js/h";
import { render } from "solid-js/web";
import { Show, createMemo } from "solid-js";
import { evaluate } from "/core/evaluate.js";
import { loadComponents } from "./components.js";
import { connect } from "./channel.js";
import { Board } from "./board.js";

const name = decodeURIComponent(location.pathname.split("/")[2]);
// One viewer per tab: the id lives in sessionStorage, so a reload keeps it (and its view state).
const viewer = sessionStorage.getItem("viewer") ?? `tab-${crypto.randomUUID().slice(0, 8)}`;
sessionStorage.setItem("viewer", viewer);

const components = await loadComponents();
const { document, transact, snapshot, view, setView } = connect(name, viewer);

addEventListener("keydown", (event) => {
	if ((event.metaKey || event.ctrlKey) && event.key === "s") {
		event.preventDefault();
		snapshot();
	}
});

render(() => {
	const results = createMemo(() => (document() ? evaluate(document(), components) : {}));
	const ready = () => document() && view() !== undefined;
	return h(Show, { when: ready }, () => Board({ document, components, results, transact, view, setView }));
}, globalThis.document.body);
