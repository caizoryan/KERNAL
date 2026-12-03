// The one Command list the command bar, the static Radial Menu and the keyboard shortcuts are all derived from (plan §2B).
// A Command is data: { id, label, group, shortcut?, radial? }. What it does lives in app/editor.js, keyed by id. Pure.

const mod = (key) => `mod+${key}`;

// The commands that need no Document. `radial` puts one on the Radial Menu, under its group.
const BASE = ([
	{ id: "undo", label: "Undo", group: "Edit", shortcut: mod("z"), radial: true },
	{ id: "redo", label: "Redo", group: "Edit", shortcut: mod("shift+z") },
	{ id: "copy", label: "Copy selection", group: "Edit", shortcut: mod("c") },
	{ id: "paste", label: "Paste", group: "Edit", shortcut: mod("v") },
	{ id: "delete", label: "Delete selection", group: "Edit", shortcut: "backspace", radial: true },
	{ id: "duplicate", label: "Duplicate selection", group: "Edit", shortcut: mod("d"), radial: true },
	{ id: "select-all", label: "Select all shown nodes", group: "Edit", shortcut: mod("a") },
	{ id: "group", label: "Group selection", group: "Edit", shortcut: mod("g"), radial: true },
	{ id: "swap", label: "Swap the two selected nodes", group: "Structure", shortcut: mod("i"), radial: true },
	{ id: "merge", label: "Merge the first selected node into the second", group: "Structure", shortcut: mod("m"), radial: true },
	{ id: "connect-matching", label: "Connect ports of the same name, left node into right", group: "Structure", shortcut: mod("alt+c"), radial: true },
	{ id: "pass-through", label: "Pass through (skip) the selection", group: "Structure", radial: true },
	{ id: "fold", label: "Fold or open the selected nodes", group: "Structure" },
	{ id: "pull-out", label: "Take selection out of its Container", group: "Edit", shortcut: mod("shift+g") },
	{ id: "mode-graph", label: "Graph mode", group: "Modes", shortcut: "g", radial: true },
	{ id: "mode-tune", label: "Tune mode", group: "Modes", shortcut: "t", radial: true },
	{ id: "spotlight", label: "Spotlight the selected node", group: "View", shortcut: "s", radial: true },
	{ id: "wires", label: "Wires: all, dim, none", group: "View", shortcut: "w", radial: true },
	{ id: "ports", label: "Show ports", group: "View", shortcut: "p", radial: true },
	{ id: "frames-only", label: "Frames only", group: "View", shortcut: "f", radial: true },
	{ id: "bare-frames", label: "Bare Frames", group: "View", shortcut: "b", radial: true },
	{ id: "focus", label: "Focus: all, linked, neighbours, selected", group: "View", shortcut: "l", radial: true },
	{ id: "toggle-inspector", label: "Inspector", group: "Panels", shortcut: "i" },
	{ id: "toggle-outline", label: "Outline", group: "Panels", shortcut: "o" },
	{ id: "reset-view", label: "Reset pan and zoom", group: "View", shortcut: "0" },
	{ id: "zoom-in", label: "Zoom in", group: "View", shortcut: mod("=") },
	{ id: "zoom-out", label: "Zoom out", group: "View", shortcut: mod("-") },
]).map((command) => ({ kind: "Action", ...command }));

// The Command list for a Document that holds (or is offered) `components` ({ "owner/name": module or manifest }):
// BASE, then one "Add <name>" for each component. `kind` is what the command bar shows beside it.
export const commandList = (components = {}) => [
	...BASE,
	...Object.keys(components).sort().map((name) => ({ id: `add:${name}`, label: `Add ${name.split("/")[1]}`, group: "Add", kind: "Add", keywords: name, radial: true })),
];

const RING_MAX = 8;

// The Radial Menu from a Command list, as v1's arrangement: a first Ring of one wedge per group of radial Commands (in list
// order), each opening a Ring of that group's Commands. A Ring holds at most 8 wedges; the command bar reaches the rest.
// { label, wedges: [{ label, wedges: [{ id, label }] }] }.
export function radialMenu(commands) {
	const groups = new Map();
	for (const command of commands) if (command.radial) groups.set(command.group, [...(groups.get(command.group) ?? []), { id: command.id, label: command.label }]);
	return { label: "Radial menu", wedges: [...groups].slice(0, RING_MAX).map(([label, wedges]) => ({ label, wedges: wedges.slice(0, RING_MAX) })) };
}

// The Command whose shortcut `event` ({ key, metaKey, ctrlKey, shiftKey, altKey }) presses, or null. "mod" is Command or Control.
export function commandFor(commands, event) {
	const key = event.key.toLowerCase().replace("delete", "backspace");
	const wanted = { mod: event.metaKey || event.ctrlKey, shift: event.shiftKey, alt: event.altKey };
	return (
		commands.find(({ shortcut }) => {
			if (!shortcut) return false;
			const parts = shortcut.split("+");
			const modifiers = parts.slice(0, -1);
			return parts.at(-1) === key && ["mod", "shift", "alt"].every((name) => modifiers.includes(name) === wanted[name]);
		}) ?? null
	);
}

// The command bar's list for a typed `query` (v1's filterCommands, Adds first): every word must appear in a Command's label or
// keywords. Adds come before actions; within each, a component named exactly the query, then labels or names starting with the
// first word, then the rest, each in list order. An empty query lists Adds then actions.
export function rankCommands(commands, query = "") {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	const text = (command) => `${command.label} ${command.keywords ?? ""}`.toLowerCase();
	const name = (command) => (command.kind === "Add" ? command.id.slice(4).split("/").at(-1).toLowerCase() : command.label.toLowerCase());
	// "add" is how every Add row reads, so as a word it only asks for Adds; the other words do the matching.
	const asksAdd = words[0] === "add";
	const terms = asksAdd ? words.slice(1) : words;
	const first = terms[0];
	const tier = (command) => {
		if (!first) return 2;
		if (command.kind === "Add" && name(command) === terms.join(" ")) return 0;
		return name(command).startsWith(first) || command.label.toLowerCase().startsWith(first) ? 1 : 2;
	};
	return commands
		.map((command, index) => ({ command, index }))
		.filter(({ command }) => (!asksAdd || command.kind === "Add") && terms.every((word) => text(command).includes(word)))
		.sort((a, b) => (a.command.kind === "Add" ? 0 : 1) - (b.command.kind === "Add" ? 0 : 1) || tier(a.command) - tier(b.command) || a.index - b.index)
		.map(({ command }) => command);
}
