// The Radial menu's arrangement and the Ring it shows (see .scratch/radial-menu/spec.md). Pure: no browser imports.
//
// An arrangement is a tree. A Ring is { label, icon?, wedges: [...] }; a wedge is one of:
//   - a Command id string ("connect", "circle")
//   - a nested Ring (an object with `wedges`)
//   - { special: "selection" } or { special: "more" }
// The first Ring has 8 wedges in compass order starting at N, clockwise.
//
// Component ids: the arrangement names Core components by bare name ("circle"). A Document's component
// keys are `core/circle` once components carry owners, or bare `circle` before. An id is therefore
// resolved against the keys actually in the command list: exact match first, then `core/<id>`, then the
// bare name of a `core/` id. So the one default works in both forms, and a stored `core/circle` too.

export const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const ring = (label, wedges, icon) => ({ label, ...(icon && { icon }), wedges });

// Every Ring holds at most 8 wedges; ids are Core components (or Action ids) that exist in components/.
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
		ring("Variables", ["create-variable", "read-variable"]),
		ring("Functions", ["create-function", "apply-function", "return"]),
		"accordion",
	]),
	ring("Modes", ["mode-normal", "mode-view", "mode-tune"]),
]);

const isRing = (wedge) => typeof wedge === "object" && wedge !== null && Array.isArray(wedge.wedges);

// The command that `id` names among `commands`, or undefined.
export function resolveCommand(commands, id) {
	const byId = (wanted) => commands.find((command) => command.id === wanted);
	return byId(id) ?? byId(`core/${id}`) ?? (id.startsWith("core/") ? byId(id.slice(5)) : undefined);
}

const nameOf = (id) => id.slice(id.lastIndexOf("/") + 1);
const onOffer = (command) => command.enabled?.() ?? true;

// A Ring shows at most 8 wedges; past that it shows 7 and a More… wedge carrying the rest's Command ids.
const RING_MAX = 8;

// The Actions on offer for the selection: those that declare `enabled` (the selection-dependent ones) and
// currently pass it, in command-list order. Ticket 07 reorders per Account.
const selectionWedges = (commands) =>
	commands
		.filter((command) => command.kind === "Action" && command.enabled && command.enabled())
		.map((command) => ({ kind: "command", id: command.id, label: command.label, dimmed: false }));

function wedgeOf(wedge, commands) {
	if (isRing(wedge)) return { kind: "ring", label: wedge.label, ...(wedge.icon && { icon: wedge.icon }), dimmed: false };
	if (wedge.special === "selection") return { kind: "selection", label: "Selection", dimmed: selectionWedges(commands).length === 0 };
	if (wedge.special === "more") return { kind: "more", label: "More", dimmed: false };
	const command = resolveCommand(commands, wedge);
	// An unknown id stays, dimmed: the arrangement keeps its shape.
	if (!command) return { kind: "command", id: wedge, label: nameOf(wedge), dimmed: true };
	return { kind: "command", id: command.id, label: command.kind === "Add" ? nameOf(command.label) : command.label, dimmed: !onOffer(command) };
}

// The Command ids under arrangement wedges, nested Rings flattened in order; specials hold no Command id.
const commandIdsOf = (wedges, commands) =>
	wedges.flatMap((wedge) => (isRing(wedge) ? commandIdsOf(wedge.wedges, commands) : typeof wedge === "string" ? [resolveCommand(commands, wedge)?.id ?? wedge] : []));

// Fits resolved wedges to the cap. `restIds` gives the Command ids of the wedges from index 7 on.
const fitted = (wedges, restIds) =>
	wedges.length <= RING_MAX ? wedges : [...wedges.slice(0, RING_MAX - 1), { kind: "more", label: "More…", rest: restIds(), dimmed: false }];

// The Ring to show at `path` (wedge indexes from the first Ring): { label, wedges: [{ kind, id?, label, icon?, dimmed }] },
// or null when the path leaves the tree.
export function ringAt(arrangement, path, commands) {
	let current = arrangement;
	for (const [depth, index] of path.entries()) {
		current = current.wedges[index];
		if (current?.special === "selection") {
			// Its Ring is built from the commands; its wedges are Commands, so it must be the path's last step.
			const wedges = selectionWedges(commands);
			return depth === path.length - 1 && wedges.length ? { label: "Selection", wedges: fitted(wedges, () => wedges.slice(RING_MAX - 1).map((wedge) => wedge.id)) } : null;
		}
		if (!isRing(current)) return null;
	}
	const wedges = current.wedges.map((wedge) => wedgeOf(wedge, commands));
	return { label: current.label, wedges: fitted(wedges, () => commandIdsOf(current.wedges.slice(RING_MAX - 1), commands)) };
}
