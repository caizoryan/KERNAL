// The app shell's management pages. Form changes go through the shared API client.
import h from "solid-js/h";
import { createResource, createSignal, For, Show } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { api } from "./ui/api.js";
import { el } from "./ui/el.js";
import { button, input, submit, select } from "./ui/forms.js";
import { choose, current, THEMES, ThemeSwitch } from "./theme.js";
import { groupDocuments } from "./document-groups.js";
import { ShareDialog } from "./sharing.js";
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

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
function ago(iso) {
	const seconds = (Date.parse(iso) - Date.now()) / 1000;
	if (!Number.isFinite(seconds)) return "";
	for (const [unit, size, next] of [["minute", 60, 3600], ["hour", 3600, 86400], ["day", 86400, 7 * 86400]]) {
		if (Math.abs(seconds) < next) return relative.format(Math.round(seconds / size), unit);
	}
	return day.format(new Date(iso));
}

// A 4 × 4 mosaic of pastel squares deterministic from the Document id (v1 app/documents.js).
function Mosaic(key = "") {
	let seed = [...String(key)].reduce((acc, ch) => Math.imul(acc ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
	const next = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0), seed / 2 ** 32);
	const base = next() * 360;
	const cells = [];
	for (let y = 0; y < 4; y++) {
		for (let x = 0; x < 4; x++) {
			const hue = (base + (next() - 0.5) * 140 + 360) % 360;
			cells.push(h("rect", { x, y, width: 1, height: 1, fill: `hsl(${hue.toFixed(0)} ${(45 + next() * 30).toFixed(0)}% ${(80 + next() * 10).toFixed(0)}%)` }));
		}
	}
	return h("svg", { viewBox: "0 0 4 4", "shape-rendering": "crispEdges", "aria-hidden": "true" }, ...cells);
}

const branchCount = (groups) => groups.reduce((sum, group) => sum + 1 + branchCount(group.children), 0);

function branchRows(children, depth = 0) {
	return children.flatMap(({ entry, children: nested }) => [
		el(
			"li",
			h(
				"a.document-branch",
				{ href: docUrl(entry.id), style: { "--depth": depth } },
				h("strong", entry.name),
				h("small", { title: `updated ${new Date(entry.updated).toLocaleString()}` }, ago(entry.updated)),
			),
		),
		...branchRows(nested, depth + 1),
	]);
}

function DocumentCard(group, reload, { shared = false } = {}) {
	const doc = group.entry;
	const children = group.children;
	const [renaming, setRenaming] = createSignal(false);
	const [draftName, setDraftName] = createSignal(doc.name);
	const [sharing, setSharing] = createSignal(false);
	const [confirmed, confirmTrash] = createSignal(false);
	const [branchesOpen, setBranchesOpen] = createSignal(false);
	const [imgError, setImgError] = createSignal(false);
	const rename = action(async (data) => {
		await api(`/api/documents/${doc.id}`, { method: "PATCH", body: { name: field(data, "name") } });
		setRenaming(false);
		reload();
	});
	const trash = action(async () => {
		await api(`/api/documents/${doc.id}`, { method: "DELETE" });
		reload();
	});
	return el(
		"li",
		{ classList: () => ({ "has-branches": children.length > 0 && branchesOpen() }) },
		h(
			"a.document-card",
			{ href: docUrl(doc.id) },
			() => (doc.previewedAt && !imgError()
				? h("img", { loading: "lazy", alt: "", src: `/api/documents/${doc.id}/preview?v=${encodeURIComponent(doc.previewedAt)}`, "on:error": () => setImgError(true) })
				: Mosaic(doc.id)),
			h(
				"span",
				h("strong", doc.name),
				h("small", { title: `updated ${new Date(doc.updated).toLocaleString()}` }, [shared ? `${doc.owner} · ${doc.role} · ` : "", ago(doc.updated)]),
			),
		),
		children.length > 0
			? h(
					"button.document-branch-toggle",
					{
						type: "button",
						title: () => (branchesOpen() ? "hide Branches" : "show Branches"),
						"aria-expanded": () => String(branchesOpen()),
						"on:click": () => setBranchesOpen(!branchesOpen()),
					},
					String(branchCount(children)),
					h("span.document-branch-chevron"),
				)
			: null,
		h(Show, { when: () => children.length > 0 && branchesOpen() }, () =>
			el("ul.document-branches", { "aria-label": `Branches of ${doc.name}` }, ...branchRows(children)),
		),
		doc.role !== "view"
			? h("button.document-share", { type: "button", title: "who has access", "on:click": () => setSharing(true) }, "share")
			: null,
		doc.role === "owner"
			? h("button.document-rename", { type: "button", title: "rename this Document", "on:click": () => (setDraftName(doc.name), setRenaming(true)) }, "rename")
			: null,
		doc.role === "owner"
			? h("button.document-trash", { type: "button", title: "move to the trash", "on:click": () => confirmTrash(true) }, "delete")
			: null,
		ShareDialog({ id: doc.id, open: sharing, setOpen: setSharing }),
		el(
			"ui-dialog",
			{ open: renaming, "on:openchange": (event) => setRenaming(event.detail.open) },
			h(
				"ui-dialog-content",
				h("ui-dialog-title", "Rename Document"),
				form(
					rename,
					input("name", "Document name", { value: draftName, maxlength: 160 }),
					h("div.page-actions", button("Cancel", { "on:click": () => setRenaming(false) }), submit("Save", rename.pending)),
				),
			),
		),
		el(
			"ui-alert-dialog",
			{ open: confirmed, "on:openchange": (event) => confirmTrash(event.detail.open) },
			h(
				"ui-alert-dialog-content",
				h("ui-alert-dialog-title", "Move Document to Trash?"),
				h("ui-alert-dialog-description", `${doc.name} can be restored for 30 days.`),
				h(
					"div.page-actions",
					h("ui-alert-dialog-close", { action: "cancel" }, button("Cancel")),
					h("ui-alert-dialog-close", { action: "confirm" }, button("Move to Trash", { "on:click": () => trash.run(), disabled: trash.pending }, "destructive")),
				),
			),
		),
	);
}

const SORT_KEY = "documents-sort";
const readSort = () => {
	try {
		const saved = localStorage.getItem(SORT_KEY);
		return ["updated", "created", "name"].includes(saved) ? saved : "updated";
	} catch {
		return "updated";
	}
};

export function DocumentsPage({ account, mode } = {}) {
	const [documents, { refetch: reloadDocuments }] = createResource(() => api("/api/documents").then((body) => body.documents));
	const [sync] = createResource(() => api("/api/sync"));
	const [trash, { refetch: reloadTrash }] = createResource(() => api("/api/documents/trash").then((body) => body.documents));
	const [query, setQuery] = createSignal("");
	const [sortBy, setSortBy] = createSignal(readSort());
	const matching = () => {
		const words = query().trim().toLowerCase().split(/\s+/).filter(Boolean);
		return (documents() ?? []).filter((doc) => words.every((w) => (doc.name ?? "").toLowerCase().includes(w)));
	};
	const sortedOwned = () =>
		[...matching().filter(({ role }) => role === "owner")].sort((a, b) => {
			if (sortBy() === "name") return (a.name ?? "").localeCompare(b.name ?? "");
			if (sortBy() === "created") return String(b.created ?? "").localeCompare(String(a.created ?? ""));
			return String(b.updated ?? "").localeCompare(String(a.updated ?? ""));
		});
	const ownedRoots = () => groupDocuments(sortedOwned());
	const sharedRoots = () => groupDocuments(matching().filter(({ role }) => role !== "owner"));
	const create = action(async (data) => go(docUrl((await api("/api/documents", { body: { name: field(data, "name") } })).id)));
	const reload = () => {
		reloadDocuments();
		reloadTrash();
	};
	const restore = action(async (id) => {
		await api(`/api/documents/${id}/restore`, { body: {} });
		reload();
	});
	const signOut = action(async () => {
		await api("/api/auth/sign-out", { body: {} });
		go("/sign-in");
	});
	return el(
		"main.documents",
		h(
			"header.documents-head",
			h("h1", h("a.button", { href: "/" }, "Documents")),
			h("a.button", { href: "/docs" }, "Docs ↗"),
			mode === "cloud"
				? el(
						"span.documents-account",
						h("a.button", { href: "/account", title: "account settings: API keys" }, account?.name ?? "account"),
						h("a.button", { href: "/settings" }, "trust"),
						h("button.button", { type: "button", disabled: signOut.pending, "on:click": () => signOut.run() }, "sign out"),
					)
				: h("a.button", { href: "/settings" }, "trust"),
			ThemeSwitch(),
		),
		h(Show, { when: () => sync()?.configured }, () =>
			el(
				"div.sync-notes",
				h("p.sync-note", "Cloud sync is set up. ", SyncButton({ done: reload })),
			),
		),
		el(
			"div.documents-bar",
			h("input.documents-search", { type: "search", placeholder: "search", "aria-label": "Search Documents", value: query, "on:input": (e) => setQuery(e.currentTarget.value) }),
			h(
				"label.documents-sort",
				"sort by ",
				h(
					"select",
					{
						value: sortBy,
						"on:change": (e) => {
							const next = e.currentTarget.value;
							setSortBy(next);
							try {
								localStorage.setItem(SORT_KEY, next);
							} catch {}
						},
					},
					h("option", { value: "updated" }, "last updated"),
					h("option", { value: "created" }, "created"),
					h("option", { value: "name" }, "name"),
				),
			),
			h(
				"form.documents-new",
				{
					"on:submit": (event) => {
						event.preventDefault();
						create.run(new FormData(event.currentTarget), event.currentTarget);
					},
				},
				h("input", { name: "name", placeholder: "new Document name", maxlength: 160, required: true }),
				h("button", { type: "submit", disabled: create.pending }, "Create"),
			),
		),
		h("ul.document-grid", h(For, { each: ownedRoots }, (group) => DocumentCard(group, reload))),
		h(Show, { when: () => sharedRoots().length > 0 }, () => [
			h("h2.documents-shared-title", "Shared with me"),
			el("ul.document-grid.documents-shared", h(For, { each: sharedRoots }, (group) => DocumentCard(group, reload, { shared: true }))),
		]),
		h(Show, { when: () => (trash() ?? []).length > 0 }, () => [
			h("h2.documents-trash-title", "Trash"),
			el(
				"ul.documents-trash",
				h(For, { each: trash }, (doc) =>
					el("li", h("strong", doc.name), h("small", `gone ${day.format(new Date(doc.expires))}`), h("button", { type: "button", disabled: restore.pending, "on:click": () => restore.run(doc.id) }, "restore")),
				),
			),
		]),
		h(Show, { when: () => !documents.loading && ownedRoots().length === 0 && sharedRoots().length === 0 }, () =>
			h("p.documents-empty", "No Documents match."),
		),
	);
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
