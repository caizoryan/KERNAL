// The command bar (⌘K): type to find a component to add or an action to run, ↑ ↓ to choose,
// ⏎ to run it, esc to close. It only lists and runs commands; what each does is the Board's business.
// A command is { label, kind, run, enabled?, hint? }: `kind` is "Add" or "Action"; a disabled one is
// hidden. `run` is told which modifiers were held ({ shift }), so ⇧⏎ can do a variant of ⏎; `hint` is an
// optional accessor for small text (null for none) saying what the modifiers do. The active command's
// hint shows at the bottom of the bar. `placeholder` (an accessor) says what the bar is for.

import h from "solid-js/h";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";

// Every word typed must appear in the label; labels that start with the first word come first.
export function filterCommands(commands, query) {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	const matching = commands.filter((command) => words.every((word) => command.label.toLowerCase().includes(word)));
	const starts = (command) => (words.length && command.label.toLowerCase().startsWith(words[0]) ? 0 : 1);
	return matching.map((command, index) => ({ command, index })).sort((a, b) => starts(a.command) - starts(b.command) || a.index - b.index).map(({ command }) => command);
}

export function CommandBar({ open, setOpen, commands, placeholder = () => "Add a component or run an action…" }) {
	const [query, setQuery] = createSignal("");
	const [active, setActive] = createSignal(0);
	const shown = createMemo(() => filterCommands(commands().filter((command) => command.enabled?.() ?? true), query()));
	const hint = () => shown()[active()]?.hint?.();
	let input;
	createEffect(() => {
		if (!open()) return;
		setQuery("");
		setActive(0);
		queueMicrotask(() => input?.focus());
	});
	const run = (command, modifiers = {}) => {
		if (!command) return;
		setOpen(false);
		command.run(modifiers);
	};
	const onKeyDown = (event) => {
		event.stopPropagation();
		const count = shown().length;
		if (event.key === "Escape") setOpen(false);
		else if (event.key === "ArrowDown") setActive((active() + 1) % Math.max(count, 1));
		else if (event.key === "ArrowUp") setActive((active() - 1 + Math.max(count, 1)) % Math.max(count, 1));
		else if (event.key === "Enter") run(shown()[active()], { shift: event.shiftKey });
		else return;
		event.preventDefault();
	};
	return h(Show, { when: open }, () =>
		h(
			"div.command-backdrop",
			{ onPointerDown: (event) => (event.stopPropagation(), setOpen(false)) },
			h(
				"div.command-bar",
				{ onPointerDown: (event) => event.stopPropagation(), onWheel: (event) => event.stopPropagation() },
				h("input", {
					ref: (element) => (input = element),
					type: "text",
					placeholder,
					value: query,
					onInput: (event) => (setQuery(event.target.value), setActive(0)),
					onKeyDown,
				}),
				h(
					"ul.command-list",
					h(For, { each: shown, fallback: h("li.command-empty", "Nothing matches") }, (command, index) =>
						h(
							"li.command",
							{ classList: () => ({ active: index() === active() }), onPointerMove: () => setActive(index()), onClick: (event) => run(command, { shift: event.shiftKey }) },
							h("span.command-kind", command.kind),
							command.icon?.(),
							h("span.command-label", command.label)
						)
					)
				),
				h(Show, { when: hint }, () => h("div.command-hint", hint))
			)
		)
	);
}
