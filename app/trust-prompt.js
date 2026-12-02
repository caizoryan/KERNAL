// The question put to a person before other people's component code runs (ADR 0023), in a <ui-alert-dialog>.
// `makers` is [{ account, components }]. Resolves true to trust them and run their code, false to decline.

import h from "solid-js/h";
import { el } from "./ui/el.js";
import { render } from "solid-js/web";

export function askToTrust(makers) {
	return new Promise((resolve) => {
		const host = document.createElement("div");
		document.body.append(host);
		let answered = false;
		const answer = (value) => {
			if (answered) return;
			answered = true;
			resolve(value);
			setTimeout(() => (dispose(), host.remove()), 300); // after the dialog's close animation
		};
		const dispose = render(
			() =>
				el(
					"ui-alert-dialog",
					{ open: true, dismissible: false, onopenchange: (event) => event.detail?.open === false && answer(false) },
					h(
						"ui-alert-dialog-content.trust-prompt",
						h("ui-alert-dialog-title", "Run code made by other people?"),
						h("ui-alert-dialog-description", "Components are code. Once it runs it can do anything your Account can. If you decline, their nodes are shown as not run and the rest of the Document still works."),
						h("ul", makers.map(({ account, components }) => h("li", `${account} made ${components.length} component${components.length === 1 ? "" : "s"} in this Document`))),
						h(
							"div.actions",
							h("ui-alert-dialog-close", { action: "cancel" }, h("ui-button", { variant: "outline", "on:click": () => answer(false) }, "Don't run")),
							h("ui-alert-dialog-close", { action: "confirm" }, h("ui-button", { "on:click": () => answer(true) }, makers.length === 1 ? `Trust ${makers[0].account}` : "Trust them")),
						),
					),
				),
			host,
		);
	});
}
