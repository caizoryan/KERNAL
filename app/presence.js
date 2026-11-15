// Who else has this Document open: a name and a colour dot for each, top right. The colour is the one
// their selection is drawn in on the Board. Only in the cloud (a signed-in username); local mode has no one else.

import h from "solid-js/h";
import { For, Show } from "solid-js";
import { presenceColour, whoIsHere } from "/core/presence.js";

export function Presence({ people, username }) {
	const others = () => (username ? whoIsHere(people(), username) : []);
	return h(
		Show,
		{ when: () => others().length > 0 },
		() =>
			h(
				"ul.presence",
				{ "aria-label": "Also here" },
				h(For, { each: others }, (name) => h("li", h("span.presence-dot", { style: { background: presenceColour(name) } }), name)),
			),
	);
}
