// The one Command list the command bar, the static Radial Menu and the keyboard shortcuts are all derived from (plan §2B).
// Includes v1's 8-wedge compass DEFAULT_ARRANGEMENT and nested Ring resolver (core/radial-menu.js). Pure.

const mod = (key) => `mod+${key}`;

const BASE = [
	{ id: "undo", label: "Undo", group: "Edit", shortcut: mod("z"), radial: true },
	{ id: "redo", label: "Redo", group: "Edit", shortcut: mod("shift+z") },
	{ id: "copy", label: "Copy selection", group: "Edit", shortcut: mod("c"), requires: "nodes" },
	{ id: "paste", label: "Paste", group: "Edit", shortcut: mod("v") },
	{ id: "delete", label: "Delete selection", group: "Edit", shortcut: "backspace", radial: true, requires: "any" },
	{ id: "duplicate", label: "Duplicate selection", group: "Edit", shortcut: mod("d"), radial: true, requires: "nodes" },
	{ id: "select-all", label: "Select all shown nodes", group: "Edit", shortcut: mod("a") },
	{ id: "group", label: "Group selection", group: "Edit", shortcut: mod("g"), radial: true, requires: "nodes" },
	{ id: "pull-out", label: "Take selection out of its Container", group: "Edit", shortcut: mod("shift+g"), requires: "nodes" },
	{ id: "connect", label: "Connect two selected nodes", group: "Structure", shortcut: "shift+c", radial: true, requires: "pair" },
	{ id: "swap", label: "Swap the two selected nodes", group: "Structure", shortcut: mod("i"), radial: true, requires: "pair" },
	{ id: "merge", label: "Merge the first selected node into the second", group: "Structure", shortcut: mod("m"), radial: true, requires: "pair" },
	{ id: "connect-matching", label: "Connect ports of the same name, left node into right", group: "Structure", shortcut: mod("alt+c"), radial: true, requires: "pair" },
	{ id: "pass-through", label: "Pass through (skip) the selection", group: "Structure", radial: true, requires: "nodes" },
	{ id: "fold", label: "Fold or open the selected nodes", group: "Structure", requires: "nodes" },
	{ id: "mode-graph", label: "Graph mode", group: "Modes", shortcut: "g", radial: true },
	{ id: "mode-tune", label: "Tune mode", group: "Modes", shortcut: "t", radial: true },
	{ id: "spotlight", label: "Spotlight the selected Frame", group: "View", shortcut: "shift+f", radial: true, requires: "frame-or-spotlight" },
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
].map((command) => ({ kind: "Action", ...command }));

const isAvailable = (command, context) => {
	if (!context || !command.requires) return true;
	const nodes = context.nodes ?? [];
	const edges = context.edges ?? [];
	switch (command.requires) {
		case "any": return nodes.length > 0 || edges.length > 0;
		case "nodes": return nodes.length > 0;
		case "pair": return nodes.length === 2;
		case "frame-or-spotlight": return nodes.length > 0 || Boolean(context.spotlight);
		default: return true;
	}
};

// The Command list for a Document that holds (or is offered) `components` ({ "owner/name": module or manifest }):
// BASE, then one "Add <name>" for each component. `context` ({ nodes, edges, spotlight }) marks selection-dependent Actions.
export const commandList = (components = {}, context = null) => [
	...BASE.map((command) => command.requires ? { ...command, enabled: () => isAvailable(command, context) } : command),
	...Object.keys(components).sort().map((name) => ({ id: `add:${name}`, label: `Add ${name.split("/")[1]}`, group: "Add", kind: "Add", keywords: name, radial: true })),
];

// ---- v1 Radial Menu default arrangement & Ring resolver (core/radial-menu.js)

export const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const ring = (label, wedges, icon) => ({ label, ...(icon && { icon }), wedges });

// Every Ring holds at most 8 wedges; component ids match `add:core/<name>` and Action ids match BASE.
export const DEFAULT_ARRANGEMENT = ring("Radial menu", [
	{ special: "selection" },
	ring("Marks", [
		"circle", "rect", "line", "arc", "path", "text", "image",
		ring("Brush", ["draw-line", "squiggle", "ribbon", "tiny-stroke", "grain-brush"]),
	]),
	"frame",
	ring("Effects", [
		ring("Blur", ["lens-blur", "motion-blur", "glass", "refraction"]),
		ring("Colour", ["recolour", "duotone-dither", "chromatic", "blend", "ghost"]),
		ring("Texture", ["grain", "dither", "glow", "rough-edge"]),
		ring("Distort", ["swirl", "kaleidoscope", "fold", "depth"]),
	]),
	{ special: "more" },
	ring("Values", [
		"number", "slider", "slider2D", "colour", "time", "keyframes",
		ring("Text", ["string", "split", "join", "item", "replace", "case", "slice"]),
		ring("Maths", ["add", "mul", "divide", "clamp"]),
	]),
	ring("Structure", [
		"group", "repeat", "mask", "clip",
		ring("Layout", ["grid", "columns", "rows", "quad-grid"]),
		ring("Functions", ["create-function", "apply-function", "return"]),
		"accordion",
	]),
	ring("Modes", ["mode-graph", "mode-tune", "spotlight"]),
]);

const isRing = (wedge) => typeof wedge === "object" && wedge !== null && Array.isArray(wedge.wedges);

// The command that `id` names among `commands`, or undefined. Matches Action id (`mode-graph`), Add id (`add:core/circle`),
// or bare Core component name (`circle`).
export function resolveCommand(commands, id) {
	const byId = (wanted) => commands.find((command) => command.id === wanted);
	return byId(id) ?? byId(`add:${id}`) ?? byId(`add:core/${id}`) ?? byId(`core/${id}`) ?? (id.startsWith("core/") ? byId(id.slice(5)) : undefined);
}

const nameOf = (id) => id.slice(id.lastIndexOf("/") + 1).replace(/^Add /, "");
const onOffer = (command) => command.enabled?.() ?? true;
const RING_MAX = 8;

const selectionWedges = (commands) =>
	commands
		.filter((command) => command.kind === "Action" && command.enabled && command.enabled())
		.map((command) => ({ kind: "command", id: command.id, label: command.label, dimmed: false }));

function wedgeOf(wedge, commands) {
	if (isRing(wedge)) return { kind: "ring", label: wedge.label, ...(wedge.icon && { icon: wedge.icon }), dimmed: false };
	if (wedge.special === "selection") return { kind: "selection", label: "Selection", dimmed: selectionWedges(commands).length === 0 };
	if (wedge.special === "more") return { kind: "more", label: "More", dimmed: false };
	const command = resolveCommand(commands, wedge);
	if (!command) return { kind: "command", id: wedge, label: nameOf(wedge), dimmed: true };
	return { kind: "command", id: command.id, label: command.kind === "Add" ? nameOf(command.id) : command.label, dimmed: !onOffer(command) };
}

const commandIdsOf = (wedges, commands) =>
	wedges.flatMap((wedge) => (isRing(wedge) ? commandIdsOf(wedge.wedges, commands) : typeof wedge === "string" ? [resolveCommand(commands, wedge)?.id ?? wedge] : []));

const fitted = (wedges, restIds) =>
	wedges.length <= RING_MAX ? wedges : [...wedges.slice(0, RING_MAX - 1), { kind: "more", label: "More…", rest: restIds(), dimmed: false }];

// The Ring to show at `path` (wedge indexes from the first Ring): { label, wedges: [{ kind, id?, label, icon?, dimmed, rest? }] },
// or null when the path leaves the tree.
export function ringAt(arrangement, path, commands) {
	let current = arrangement;
	for (const [depth, index] of path.entries()) {
		current = current.wedges[index];
		if (current?.special === "selection") {
			const wedges = selectionWedges(commands);
			return depth === path.length - 1 && wedges.length ? { label: "Selection", wedges: fitted(wedges, () => wedges.slice(RING_MAX - 1).map((wedge) => wedge.id)) } : null;
		}
		if (!isRing(current)) return null;
	}
	const wedges = current.wedges.map((wedge) => wedgeOf(wedge, commands));
	return { label: current.label, wedges: fitted(wedges, () => commandIdsOf(current.wedges.slice(RING_MAX - 1), commands)) };
}

// Root ring helper preserving radialMenu(commands) entry point.
export const radialMenu = (commands) => ringAt(DEFAULT_ARRANGEMENT, [], commands);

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

// The command bar's list for a typed `query` (v1's filterCommands, Adds first).
export function rankCommands(commands, query = "") {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	const text = (command) => `${command.label} ${command.keywords ?? ""}`.toLowerCase();
	const name = (command) => (command.kind === "Add" ? command.id.slice(4).split("/").at(-1).toLowerCase() : command.label.toLowerCase());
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
