// The update prompt (ticket 18): when an editor opens a Document and their Library holds a version
// descending from one the Document holds, a small panel offers the update. "Not now" is remembered
// for the Document (on the server, per Account). People with view are never offered anything: the
// server answers an empty list. Where there are no versions the answer is 404.

import h from "solid-js/h";
import { For, Show, createResource, createSignal } from "solid-js";
import { versionLabel } from "./version-label.js";

export function UpdateOffers({ documentId, allowEdit = () => true, fetchJson = (url, init) => fetch(url, init).then((response) => (response.ok ? response.json() : [])).catch(() => []) }) {
	const base = `/api/documents/${documentId}`;
	const [found] = createResource(() => fetchJson(`${base}/component-offers`));
	const [gone, setGone] = createSignal([]);
	const shown = () => (found() ?? []).filter((offer) => !gone().includes(offer.component));
	const send = (path, body) => fetchJson(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	const hide = (component) => setGone([...gone(), component]);
	return h(
		Show,
		{ when: () => shown().length > 0 },
		() =>
			h(
				"ul.update-offers",
				{ "aria-label": "Component updates" },
				h(For, { each: shown }, (offer) =>
					h(
						"li",
						h("span", `${offer.component} has a newer version (${versionLabel(offer)}).`),
						h("button", { onClick: () => allowEdit() && send(`${base}/components/${offer.component}`, { version: offer.to, mode: "update" }).then(() => hide(offer.component)) }, "Update"),
						h("button", { onClick: () => send(`${base}/component-offers/not-now`, { components: [offer.component] }).then(() => hide(offer.component)) }, "Not now"),
					),
				),
			),
	);
}
