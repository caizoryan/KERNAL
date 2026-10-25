// The connect bar (⇧C, two nodes selected): the first node's outputs on the left, the second's
// inputs on the right, for making several connections between them at once. ↑ ↓ choose; ⏎ on the
// left picks an output and moves the cursor right, ⏎ on the right joins the picked output to that
// input and moves back left, so the next connection can be picked. ⌫ drops the last connection
// picked, ⌘⏎ makes every picked connection and closes, esc closes making none. Clicking a row
// picks it like ⏎.
// `nodes` is an accessor for null (closed) or { from: { label, outputs }, to: { label, inputs } },
// each port { name, kind, connected? }; `connect` is given the picked [output, input] pairs.

import h from "solid-js/h";
import { For, Show, createEffect, createSignal } from "solid-js";

export function ConnectBar({ nodes, close, connect }) {
	const [side, setSide] = createSignal("from");
	const [active, setActive] = createSignal({ from: 0, to: 0 });
	const [from, setFrom] = createSignal(null); // the picked output's row, waiting for its input
	const [pairs, setPairs] = createSignal([]); // [output row, input row] for each picked connection
	const rows = (which) => (which === "from" ? nodes()?.from.outputs : nodes()?.to.inputs) ?? [];
	let element;
	createEffect(() => {
		if (!nodes()) return;
		setSide("from");
		setActive({ from: 0, to: 0 });
		setFrom(null);
		setPairs([]);
		queueMicrotask(() => element?.focus());
	});

	const pick = (which, index) => {
		setActive({ ...active(), [which]: index });
		if (which === "from") {
			setFrom(index);
			return setSide("to");
		}
		if (from() === null) return;
		const pair = [from(), index];
		if (!pairs().some(([a, b]) => a === pair[0] && b === pair[1])) setPairs([...pairs(), pair]);
		setFrom(null);
		setSide("from");
	};
	const confirm = () => {
		if (!pairs().length) return;
		connect(pairs().map(([a, b]) => [rows("from")[a].name, rows("to")[b].name]));
		close();
	};
	const step = (by) => {
		const count = rows(side()).length;
		if (count) setActive({ ...active(), [side()]: (active()[side()] + by + count) % count });
	};
	const onKeyDown = (event) => {
		event.stopPropagation();
		if (event.key === "Escape") close();
		else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) confirm();
		else if (event.key === "Enter") rows(side()).length && pick(side(), active()[side()]);
		else if (event.key === "ArrowDown") step(1);
		else if (event.key === "ArrowUp") step(-1);
		else if (event.key === "Backspace") setPairs(pairs().slice(0, -1));
		else return;
		event.preventDefault();
	};

	// The connections a row is part of, numbered in the order they were picked.
	const numbers = (which, index) =>
		pairs()
			.map((pair, n) => (pair[which === "from" ? 0 : 1] === index ? n + 1 : null))
			.filter(Boolean);
	// An input whose kind differs from the picked output's still connects, but shows dimmed.
	const mismatched = (input) => {
		const output = from() === null ? undefined : rows("from")[from()];
		return Boolean(output?.kind && input.kind && output.kind !== input.kind);
	};
	const column = (which, label) =>
		h(
			"div.connect-column",
			{ classList: () => ({ current: side() === which }) },
			h("div.connect-heading", label),
			h(
				"ul.command-list",
				h(For, { each: () => rows(which), fallback: h("li.command-empty", which === "from" ? "No outputs" : "No inputs") }, (port, index) =>
					h(
						"li.command.connect-port",
						{
							classList: () => ({
								active: side() === which && index() === active()[which],
								picked: which === "from" && index() === from(),
								mismatched: which === "to" && mismatched(port),
								connected: Boolean(port.connected),
							}),
							onClick: () => pick(which, index()),
						},
						h("span.command-label", port.name ?? "any"),
						h("span.connect-numbers", () => numbers(which, index()).join(" ")),
						port.kind && h("span.command-kind", port.kind)
					)
				)
			)
		);

	return h(Show, { when: nodes }, () =>
		h(
			"div.command-backdrop",
			{ onPointerDown: (event) => (event.stopPropagation(), close()) },
			h(
				"div.command-bar.connect-bar",
				{ ref: (el) => (element = el), tabIndex: 0, onKeyDown, onPointerDown: (event) => event.stopPropagation(), onWheel: (event) => event.stopPropagation() },
				h("div.connect-columns", column("from", () => nodes()?.from.label), column("to", () => nodes()?.to.label)),
				h(
					"ol.connect-pairs",
					h(For, { each: pairs }, ([a, b]) => h("li", `${rows("from")[a]?.name} → ${rows("to")[b]?.name ?? "any"}`))
				),
				h("div.command-hint", "↑ ↓ choose · ⏎ pick · ⌫ drop the last · ⌘⏎ connect all · esc close")
			)
		)
	);
}
