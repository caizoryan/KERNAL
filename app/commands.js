// The one Command list the command bar, the static Radial Menu and the keyboard shortcuts are all derived from (plan §2B).
// A Command is data: { id, label, group, shortcut?, radial? }. What it does lives in app/editor.js, keyed by id. Pure.

const mod = (key) => `mod+${key}`;

// The commands that need no Document. `radial` puts one on the Radial Menu, under its group.
const BASE = ([
	{ id: "undo", label: "Undo", group: "Edit", shortcut: mod("z"), radial: true },
	{ id: "delete", label: "Delete selection", group: "Edit", shortcut: "backspace", radial: true },
	{ id: "duplicate", label: "Duplicate selection", group: "Edit", shortcut: mod("d"), radial: true },
	{ id: "select-all", label: "Select all", group: "Edit", shortcut: mod("a") },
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
