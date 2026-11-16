// Who else has this Document open: a name and a colour dot for each, top centre (clear of the Inspector,
// top right). The colour is the one their selection is drawn in on the Board. Click someone to follow
// their pan and zoom; click again (or Esc, or move your own view) to stop. Only in the cloud (a signed-in
// username); local mode has no one else.

import h from "solid-js/h";
import { For, Show } from "solid-js";
import { presenceColour, whoIsHere } from "/core/presence.js";

export function Presence({ people, username, following = () => null, setFollowing = () => {} }) {
	const others = () => (username ? whoIsHere(people(), username) : []);
	return h(
		Show,
		{ when: () => others().length > 0 },
		() =>
			h(
				"ul.presence",
				{ "aria-label": "Also here" },
				h(For, { each: others }, (name) =>
					h(
						"li",
						h(
							"button.presence-person",
							{
								classList: () => ({ following: following() === name }),
								"aria-pressed": () => following() === name,
								title: () => (following() === name ? `Following ${name}: click to stop (or Esc)` : `${name}: click to follow their view`),
								onClick: () => setFollowing(following() === name ? null : name),
							},
							h("span.presence-dot", { style: { background: presenceColour(name) } }),
							name,
							h(Show, { when: () => following() === name }, () => h("span.presence-following", "following"))
						)
					)
				)
			)
	);
}
