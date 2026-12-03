// The app shell's management pages. Form changes go through the shared API client.
import h from "solid-js/h";
import { createResource, createSignal, For, Show } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { api } from "./ui/api.js";
import { el } from "./ui/el.js";
import { button, input, submit, select } from "./ui/forms.js";
import { choose, current, THEMES } from "./theme.js";
import { SyncButton } from "./sync-button.js";

const title = "Local Publisher";
const go = (path) => location.assign(path);
const error = (message) => toast({ title: message, type: "error" });
const date = (at) => new Date(at).toLocaleDateString();
const docUrl = (id) => `/d/${encodeURIComponent(id)}`;
const field = (data, name) => String(data.get(name) ?? "");

function action(run) {
	const [pending, setPending] = createSignal(false);
	return {
		pending,
		async run(...args) {
			if (pending()) return;
			setPending(true);
			try { return await run(...args); }
			catch (failure) { error(failure.message); }
			finally { setPending(false); }
		},
	};
}

function form(action, ...children) {
	return h("form.page-form", { "on:submit": (event) => {
		event.preventDefault();
		action.run(new FormData(event.currentTarget), event.currentTarget);
	} }, ...children);
}

function Layout(page, heading, ...children) {
	const links = [["/documents", "Documents"], ["/settings", "Settings"], ["/docs", "Docs"], ["/account", "Account"]];
	return el("main.page",
		h("header.page-header", h("a.page-home", { href: "/documents" }, title),
			h("nav", { "aria-label": "Main" }, ...links.map(([href, label]) => h("a", { href, "aria-current": page === href ? "page" : undefined }, label)))),
		h("h1", heading), ...children);
}

function DocumentCard(doc, reload) {
	const [renaming, setRenaming] = createSignal(false);
	const rename = action(async (data) => {
		await api(`/api/documents/${doc.id}`, { method: "PATCH", body: { name: field(data, "name") } });
		setRenaming(false);
		reload();
	});
	const trash = action(async () => {
		await api(`/api/documents/${doc.id}`, { method: "DELETE" });
		reload();
	});
	const [confirmed, confirmTrash] = createSignal(false);
	return el("article.document-card",
		h("a.document-card-link", { href: docUrl(doc.id) },
			h("div.document-thumbnail", doc.previewedAt && h("img", { loading: "lazy", alt: "", src: `/api/documents/${doc.id}/preview?v=${encodeURIComponent(doc.previewedAt)}` })),
			h("strong", doc.name),
			h("span.page-muted", [doc.role !== "owner" ? `${doc.owner} · ${doc.role} · ` : "", date(doc.updated)])),
		el(Show, { when: renaming, fallback: h("div.page-actions",
			doc.role !== "view" && button("Rename", { "on:click": () => setRenaming(true) }),
			doc.role === "owner" && button("Move to Trash", { "on:click": () => confirmTrash(true) }),
		) }, () => form(rename, input("name", "Document name", { value: doc.name, maxlength: 160 }), submit("Save name", rename.pending), button("Cancel", { "on:click": () => setRenaming(false) }))),
		el("ui-alert-dialog", { open: confirmed, "on:openchange": (event) => confirmTrash(event.detail.open) },
			h("ui-alert-dialog-content",
				h("ui-alert-dialog-title", "Move Document to Trash?"),
				h("ui-alert-dialog-description", `${doc.name} can be restored for 30 days.`),
				h("div.page-actions",
					h("ui-alert-dialog-close", { action: "cancel" }, button("Cancel")),
					h("ui-alert-dialog-close", { action: "confirm" }, button("Move to Trash", { "on:click": () => trash.run(), disabled: trash.pending }, "destructive"))))));
}

export function DocumentsPage() {
	const [documents, { refetch: reloadDocuments }] = createResource(() => api("/api/documents").then((body) => body.documents));
	const [sync] = createResource(() => api("/api/sync"));
	const [trash, { refetch: reloadTrash }] = createResource(() => api("/api/documents/trash").then((body) => body.documents));
	const create = action(async (data) => go(docUrl((await api("/api/documents", { body: { name: field(data, "name") } })).id)));
	const reload = () => { reloadDocuments(); reloadTrash(); };
	const restore = action(async (id) => {
		await api(`/api/documents/${id}/restore`, { body: {} });
		reload();
	});
	return Layout("/documents", "Documents",
		h(Show, { when: () => sync()?.configured }, () => el("div.page-actions", SyncButton({ done: reload }))),
		form(create, input("name", "New Document", { placeholder: "Untitled", maxlength: 160 }), submit("Create Document", create.pending)),
		h("h2", "Owned by you"),
		h("div.document-grid", h(For, { each: () => documents()?.filter(({ role }) => role === "owner"), fallback: h("p.page-muted", () => documents.loading ? "Loading Documents…" : "No Documents yet.") }, (doc) => DocumentCard(doc, reload))),
		h("h2", "Shared with you"),
		h("div.document-grid", h(For, { each: () => documents()?.filter(({ role }) => role !== "owner"), fallback: h("p.page-muted", "No shared Documents.") }, (doc) => DocumentCard(doc, reload))),
		h("ui-collapsible", h("ui-collapsible-trigger", h("button", { type: "button" }, "Trash")),
			h("ui-collapsible-content", h("ul.page-list", h(For, { each: trash, fallback: h("li.page-muted", "Trash is empty.") }, (doc) =>
				el("li", h("span", doc.name, h("small.page-muted", `Restorable until ${date(doc.expires)}`)), button("Restore", { "on:click": () => restore.run(doc.id), disabled: restore.pending })))))));
}

export function AccountPage({ account, email, mode }) {
	const [key, showKey] = createSignal(null);
	const [keys, { refetch }] = createResource(() => mode === "cloud", () => api("/api/keys").then((body) => body.keys));
	const make = action(async (data, host) => {
		showKey((await api("/api/keys", { body: { name: field(data, "name") } })).key);
		host.reset();
		refetch();
	});
	const revoke = action(async (id) => {
		await api(`/api/keys/${id}`, { method: "DELETE" });
		refetch();
	});
	const signOut = action(async () => {
		await api("/api/auth/sign-out", { body: {} });
		go("/sign-in");
	});
	return Layout("/account", "Account",
		h("p", account.name), email && h("p.page-muted", email),
		mode === "cloud" && button("Sign out", { "on:click": () => signOut.run(), disabled: signOut.pending }),
		mode === "cloud" && h("section", h("h2", "API keys"),
			form(make, input("name", "Key name", { maxlength: 60 }), submit("Create key", make.pending)),
			h(Show, { when: key }, (secret) => el("div.key-result", h("p", "Copy this key now. It is shown once."),
				h("code", secret), h("div.page-actions", button("Copy key", { "on:click": () => navigator.clipboard.writeText(secret()).then(() => toast({ title: "Key copied" }), () => error("Could not copy key")) }), button("Done", { "on:click": () => showKey(null) })))),
			h("ul.page-list", h(For, { each: keys, fallback: h("li.page-muted", "No API keys.") }, (item) =>
				el("li", h("span", item.name, h("small.page-muted", `${item.prefix} · ${date(item.created)}`)), button("Revoke", { "on:click": () => revoke.run(item.id), disabled: revoke.pending }))))));
}

export function SettingsPage() {
	const [theme, setTheme] = createSignal(current());
	const [trusted, { refetch }] = createResource(() => api("/api/trust").then((body) => body.trusted));
	const revoke = action(async (name) => {
		await api(`/api/trust/${encodeURIComponent(name)}`, { method: "DELETE" });
		refetch();
	});
	return Layout("/settings", "Settings",
		h("h2", "Appearance"),
		select("theme", "Colour theme", THEMES.map((name) => [name, name]), theme, (name) => { setTheme(name); choose(name); }),
		h("h2", "Trusted Accounts"),
		h("ul.page-list", h(For, { each: trusted, fallback: h("li.page-muted", "No Accounts trusted.") }, (name) =>
			el("li", h("span", name), button("Remove Trust", { "on:click": () => revoke.run(name), disabled: revoke.pending })))));
}

// The return path is always on this origin, even when a URL contains escapes or a backslash.
export function returnPath() {
	try {
		const dest = new URL(new URLSearchParams(location.search).get("next") ?? "/documents", location.origin);
		if (dest.origin === location.origin && dest.pathname !== "/sign-in") return dest.pathname + dest.search + dest.hash;
	} catch {}
	return "/documents";
}

export function SignInPage({ signedIn, methods }) {
	const next = returnPath();
	const [sentTo, setSentTo] = createSignal(null);
	const [devLink, setDevLink] = createSignal(null);
	const email = action(async (data) => {
		const address = field(data, "email");
		const callbackURL = `/sign-in?next=${encodeURIComponent(next)}`;
		await api("/api/auth/sign-in/magic-link", { body: { email: address, callbackURL } });
		setSentTo(address);
		const message = await api(`/api/dev/last-link?email=${encodeURIComponent(address)}`).catch(() => null);
		setDevLink(message?.url ?? null);
	});
	const social = action(async (provider) => {
		const callbackURL = `/sign-in?next=${encodeURIComponent(next)}`;
		go((await api("/api/auth/sign-in/social", { body: { provider, callbackURL } })).url);
	});
	const chooseName = action(async (data) => {
		await api("/api/account", { method: "PUT", body: { name: field(data, "name") } });
		go(next);
	});
	return Layout("/sign-in", signedIn ? "Choose a username" : "Sign in",
		signedIn
			? form(chooseName, input("name", "Username", { pattern: "[a-z0-9\\-]{1,39}", maxlength: 39, autocomplete: "username" }), submit("Continue", chooseName.pending))
			: h(Show, { when: sentTo, fallback: h("div.sign-in-methods",
				methods.email && form(email, input("email", "Email address", { type: "email", autocomplete: "email" }), submit("Email a sign-in link", email.pending)),
				...["github", "google"].filter((provider) => methods[provider]).map((provider) => button(provider === "github" ? "Continue with GitHub" : "Continue with Google", { "on:click": () => social.run(provider), disabled: social.pending })),
				!Object.values(methods).some(Boolean) && h("p", "Sign-in methods are unavailable.")) },
				(address) => el("section", h("p", "Check ", address, " for your sign-in link."), h(Show, { when: devLink }, (link) => el("a", { href: link }, "Open test sign-in link")))));
}

export function DocsPage() {
	const links = [
		["/docs/overview.md", "Overview"],
		["/docs/v2-plan.md", "Architecture"],
		["/docs/mcp.md", "MCP tools"],
	];
	const asked = new URLSearchParams(location.search).get("read");
	const path = links.find(([value]) => value === asked)?.[0] ?? links[0][0];
	const [article] = createResource(async () => {
		const [response, { default: markdownit }] = await Promise.all([fetch(path), import("/vendor/markdown-it/markdown-it.js")]);
		if (!response.ok) return "<p>Could not load the manual.</p>";
		return markdownit({ html: false, linkify: true }).render(await response.text());
	});
	return Layout("/docs", "Project manual",
		h("nav.doc-tabs", { "aria-label": "Manual sections" }, ...links.map(([href, label]) => h("a", { "aria-current": path === href ? "page" : undefined, href: `/docs?read=${encodeURIComponent(href)}` }, label))),
		h("article.manual", { innerHTML: () => article() ?? "" }));
}
