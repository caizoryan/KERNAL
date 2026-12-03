// Account controls shown on the Board. The sharing dialog reflects the Worker Role on every load.
import h from "solid-js/h";
import { createSignal, createResource, For, Show } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { el } from "./ui/el.js";
import { api } from "./ui/api.js";
import { button, input, select, submit } from "./ui/forms.js";
import { Icon } from "./icons.js";
import { SyncButton } from "./sync-button.js";

const roles = [["view", "Can view"], ["edit", "Can edit"]];
const links = [["off", "Off"], ...roles];
const fail = (error) => toast({ title: error.message, type: "error" });

export function ShareDialog({ id, open, setOpen }) {
	const base = `/api/documents/${id}`;
	const [people, { refetch }] = createResource(open, () => api(`${base}/people`).catch((error) => { fail(error); setOpen(false); }));
	const [role, setRole] = createSignal("view");
	const [pending, setPending] = createSignal(false);
	const [transfer, setTransfer] = createSignal(null);
	const change = async (request) => {
		if (pending()) return;
		setPending(true);
		try { await request(); await refetch(); }
		catch (error) { fail(error); }
		finally { setPending(false); }
	};
	return el("ui-dialog", { open, "on:openchange": (event) => setOpen(event.detail.open) },
		h("ui-dialog-content.share-dialog",
			h("ui-dialog-title", "Share Document"),
			h(Show, { when: people }, (summary) =>
				el("section",
					h("p", () => `Owner · ${summary().owner.name}`),
					h("ul.page-list", h(For, { each: () => summary().people, fallback: h("li.page-muted", "No other Accounts have a Role.") }, (person) =>
						el("li",
							h("span", person.name, h("small.page-muted", person.role)),
							h(Show, { when: () => summary().role === "owner" }, () => el("span.page-actions",
								select(`role-${person.id}`, `Role for ${person.name}`, roles, () => person.role, (role) => change(() => api(`${base}/roles/${person.id}`, { method: "PUT", body: { role } }))),
								button("Remove", { "aria-label": `Remove ${person.name}`, disabled: pending, "on:click": () => change(() => api(`${base}/roles/${person.id}`, { method: "PUT", body: { role: null } })) }),
								person.role === "edit" && button("Hand over", { "aria-label": `Hand over to ${person.name}`, disabled: pending, "on:click": () => setTransfer(person.name) }),
							))))),
					h("form.page-form", { "on:submit": (event) => {
						event.preventDefault();
						const host = event.currentTarget;
						const who = new FormData(host).get("who");
						change(async () => {
							await api(`${base}/people`, { body: { who, role: role() } });
							host.reset();
						});
					} }, input("who", "Username or email"), select("newRole", "New Role", roles, role, setRole), submit("Add Account", pending)),
					h("h3", "Link access"),
					h("div.page-actions",
						summary().role === "owner" ? select("link", "Link access", links, () => summary().link, (link) => change(() => api(`${base}/link`, { method: "PUT", body: { link } }))) : h("span", () => links.find(([link]) => link === summary().link)?.[1]),
						button("Copy link", { "on:click": () => navigator.clipboard.writeText(location.href).then(() => toast({ title: "Link copied" }), fail) })),
				)),
			h("ui-dialog-close", button("Done")),
		),
		el("ui-alert-dialog", { open: () => Boolean(transfer()), "on:openchange": (event) => !event.detail.open && setTransfer(null) },
			h("ui-alert-dialog-content",
				h("ui-alert-dialog-title", () => `Hand over to ${transfer()}?`),
				h("ui-alert-dialog-description", "They will own this Document. You will keep edit access."),
				h("div.page-actions",
					h("ui-alert-dialog-close", { action: "cancel" }, button("Cancel")),
					h("ui-alert-dialog-close", { action: "confirm" }, button("Hand over", { "on:click": () => {
						const to = transfer();
						if (to) change(() => api(`${base}/hand-over`, { body: { to } }));
					} }))))));
}

export function AccountChrome({ id, account, mode, cloudSync, store, preview, historyActive = () => false }) {
	const [open, setOpen] = createSignal(false);
	return el("div.account-chrome",
		h("a.tool", { href: "/documents", title: "Documents", "aria-label": "Back to Documents" }, "←"),
		cloudSync ? SyncButton() : null,
		h(Show, { when: () => !account }, () => el("a.tool", { href: `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}` }, "Sign in")),
		h(Show, { when: () => account && mode === "cloud" && store.canEdit() }, () => el("span",
			button("Share", { "on:click": () => setOpen(true) }), ShareDialog({ id, open, setOpen }))),
		h(Show, { when: () => store.canEdit() && !historyActive() }, () => el("span", h("button.tool", { type: "button", title: "Set preview", "aria-label": "Set preview", "on:click": () => preview().then(() => toast({ title: "Document preview updated" }), fail) }, Icon("camera", 14)))));
}
