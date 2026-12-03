// The connect bar (⇧C, two nodes selected, ported from v1 app/connect-bar.js): left node's outputs vs right node's
// inputs, for making several connections between them at once.
import h from "solid-js/h";
import { createEffect, createSignal, For, Show } from "solid-js";
import { el } from "./ui/el.js";

export function ConnectBar({ nodes, close, connect }) {
	const [side, setSide] = createSignal("from");
	const [active, setActive] = createSignal({ from: 0, to: 0 });
	const [from, setFrom] = createSignal(null);
	const [pairs, setPairs] = createSignal([]);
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

	const numbers = (which, index) => pairs().map((pair, n) => (pair[which === "from" ? 0 : 1] === index ? n + 1 : null)).filter(Boolean);
	const mismatched = (input) => {
		const output = from() === null ? undefined : rows("from")[from()];
		return Boolean(output?.kind && input.kind && output.kind !== input.kind);
	};
	const column = (which, label) =>
		el(
			"div.connect-column",
			{ classList: () => ({ current: side() === which }) },
			h("div.connect-heading", label),
			h(
				"ul.connect-list",
				h(For, { each: () => rows(which), fallback: h("li.command-empty", which === "from" ? "No outputs" : "No inputs") }, (port, index) =>
					el(
						"li.connect-port",
						{
							classList: () => ({
								active: side() === which && index() === active()[which],
								picked: which === "from" && index() === from(),
								mismatched: which === "to" && mismatched(port),
								connected: Boolean(port.connected),
							}),
							"on:click": () => pick(which, index()),
						},
						h("span.command-label", port.name ?? "any"),
						h("span.connect-numbers", () => numbers(which, index()).join(" ")),
						port.kind && h("span.command-kind", port.kind),
					),
				),
			),
		);

	return el(Show, { when: nodes }, () =>
		el(
			"div.command-backdrop",
			{ "on:pointerdown": (event) => (event.stopPropagation(), close()) },
			el(
				"div.connect-bar",
				{ ref: (node) => (element = node), tabIndex: 0, "on:keydown": onKeyDown, "on:pointerdown": (event) => event.stopPropagation(), "on:wheel": (event) => event.stopPropagation() },
				h("div.connect-columns", column("from", () => nodes()?.from.label), column("to", () => nodes()?.to.label)),
				h("ol.connect-pairs", h(For, { each: pairs }, ([a, b]) => h("li", `${rows("from")[a]?.name} → ${rows("to")[b]?.name ?? "any"}`))),
				h("div.command-hint", "↑ ↓ choose · ⏎ pick · ⌫ drop the last · ⌘⏎ connect all · esc close"),
			),
		),
	);
}
