// Presence, DOM-free: who else has a Document open and what they have selected. The room sends
// `people` ({ username, selection }); the Board only reads them, so nothing here touches anyone's
// own View state. A person's colour comes from their username alone, so it is the same on every
// screen and every visit.

// Hues away from the Board's own selection red and related blue.
const COLOURS = ["#d9822b", "#2f9e6e", "#8a5cc2", "#c2478b", "#2a9db5", "#b8a21f", "#6b7fd7", "#a0522d"];

export function presenceColour(username) {
	let hash = 2166136261; // FNV-1a, finished with a mix so short names spread over the palette
	for (const character of String(username)) hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
	hash = Math.imul(hash ^ (hash >>> 15), 2246822507) >>> 0;
	return COLOURS[((hash ^ (hash >>> 13)) >>> 0) % COLOURS.length];
}

// The names of everyone here but me, in alphabetical order.
export const whoIsHere = (people, me) => [...new Set(people.map((person) => person.username))].filter((name) => name !== me).sort();

// What to draw: each other person's selected nodes, edges and ties in their colour; nobody with an empty selection.
export const otherSelections = (people, me) =>
	people
		.filter((person) => person.username !== me)
		.map(({ username, selection }) => ({ username, colour: presenceColour(username), nodes: selection.nodes ?? [], edges: selection.edges ?? [], ties: selection.ties ?? [] }))
		.filter((person) => person.nodes.length + person.edges.length + person.ties.length > 0);
