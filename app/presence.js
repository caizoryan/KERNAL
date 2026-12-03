// Collaboration presence, remote selection rings, live cursors, and Follow UI (ported from v1 core/presence.js,
// core/cursors.js, and app/presence.js).
import h from "solid-js/h";
import { For, Show } from "solid-js";
import { el } from "./ui/el.js";

const COLOURS = ["#d9822b", "#2f9e6e", "#8a5cc2", "#c2478b", "#2a9db5", "#b8a21f", "#6b7fd7", "#a0522d"];

export function presenceColour(name) {
	let hash = 2166136261;
	for (const character of String(name ?? "")) hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
	hash = Math.imul(hash ^ (hash >>> 15), 2246822507) >>> 0;
	return COLOURS[((hash ^ (hash >>> 13)) >>> 0) % COLOURS.length];
}

export const whoIsHere = (people = [], me) => [...new Set(people.map((person) => person.name ?? person.username).filter(Boolean))].filter((name) => name !== me).sort();

export const otherSelections = (people = [], me) =>
	people
		.filter((person) => (person.name ?? person.username) !== me && (person.account ?? person.id) !== me)
		.map((person) => {
			const name = person.name ?? person.username ?? "guest";
			const sel = person.selection ?? {};
			return { account: person.account, name, colour: presenceColour(name), nodes: sel.nodes ?? [], edges: sel.edges ?? [] };
		})
		.filter((person) => person.nodes.length + person.edges.length > 0);

export const otherCursors = (cursors = {}, { viewer, me } = {}) =>
	Object.entries(cursors)
		.filter(([id, cursor]) => id !== viewer && !(me && (cursor.name === me || cursor.account === me)))
		.map(([id, cursor]) => ({ viewer: id, name: cursor.name ?? "guest", at: cursor.at }));

export function Presence({ people, account, following = () => null, setFollowing = () => {} }) {
	const me = () => account?.name;
	const entries = () => {
		const map = new Map();
		for (const person of people() ?? []) {
			if (!person.name || person.name === me() || person.account === account?.id) continue;
			if (!map.has(person.account)) map.set(person.account, { account: person.account, name: person.name });
		}
		return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
	};
	return el(Show, { when: () => entries().length > 0 }, () =>
		el(
			"ul.presence",
			{ "aria-label": "Also here" },
			h(For, { each: entries }, (person) =>
				el(
					"li",
					h(
						"button.presence-person",
						{
							type: "button",
							classList: () => ({ following: following() === person.account }),
							"aria-pressed": () => String(following() === person.account),
							title: () => (following() === person.account ? `Following ${person.name}: click to stop (or Esc)` : `${person.name}: click to follow their view`),
							"on:click": () => setFollowing(following() === person.account ? null : person.account),
						},
						h("span.presence-dot", { style: { background: presenceColour(person.name) } }),
						person.name,
						h(Show, { when: () => following() === person.account }, () => h("span.presence-following", "following")),
					),
				),
			),
		),
	);
}
