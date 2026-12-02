// The Documents page (/): the server's Documents as a grid of squares, searched by name and sorted
// by last updated, created or name, with a form to create one. Works against both servers: the Node
// server's Documents are known by their name; the Worker's by an id, with the name a label that can
// be renamed (an entry from the Worker carries `id`).
// Each square shows the Document's preview image (saved from the Board), or a pastel mosaic made
// from its name until it has one. Opening a Document is navigation to /d/<name>, never a merge.

import { ThemeSwitch } from "./theme.js"; // also opens the list in the chosen colour theme
import { shareDialog } from "./share-dialog.js";
import { groupDocuments } from "./document-groups.js";

const head = document.querySelector(".documents-head");
const switcher = ThemeSwitch();
head.append(switcher);

// The list is asked for at once, alongside who is signed in, not after: each is a round trip to the cloud.
// `previews` is { "<id>": time } of the previews that exist, for the cards' image URLs (one request, instead of one
// per card that has none), or null when the times could not be had. The cards do not wait for it.
const askDocuments = () => ({
	listed: fetch("/api/documents/details", { cache: "no-store" }).catch(() => null),
	previews: fetch("/api/documents/previews", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).catch(() => null),
});
const firstAsk = askDocuments();

// In the cloud: who is signed in, and a way out. (The local Worker has no sign-in.)
const me = await fetch("/api/account").then((response) => (response.ok ? response.json() : null)).catch(() => null);
if (me?.mode === "cloud") {
	const signOut = Object.assign(document.createElement("button"), { type: "button", className: "button", textContent: "sign out" });
	signOut.addEventListener("click", async () => {
		await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
		location.href = "/sign-in";
	});
	const who = Object.assign(document.createElement("span"), { className: "documents-account" });
	const settings = Object.assign(document.createElement("a"), { href: "/settings", className: "button", textContent: "trust" });
	who.append(Object.assign(document.createElement("a"), { href: "/account", className: "button", textContent: me.username, title: "account settings: API keys" }), settings, signOut);
	switcher.before(who);
}

// A Local server with a cloud to sync with (ADR 0022): how it is doing, and what it did that the person should know
// (a Document saved as a new one because the cloud refused its changes). Nothing is shown when it has no cloud.
const syncNotes = document.createElement("div");
syncNotes.className = "sync-notes";
head.after(syncNotes);
let syncing = false;
async function syncNow() {
	syncing = true;
	await showSync();
	const response = await fetch("/api/sync", { method: "POST" }).catch(() => null);
	syncing = false;
	if (!response?.ok) {
		await showSync();
		syncNotes.prepend(Object.assign(document.createElement("p"), { textContent: "Sync failed: the Local server could not be reached.", className: "sync-note sync-warning" }));
		return;
	}
	await Promise.all([showSync(), loadDocuments()]);
}
async function showSync() {
	const sync = await fetch("/api/sync").then((response) => (response.ok ? response.json() : null)).catch(() => null);
	syncNotes.replaceChildren();
	if (!sync?.configured) return;
	const status = Object.assign(document.createElement("p"), { className: "sync-note sync-status" });
	const syncButton = Object.assign(document.createElement("button"), { type: "button", className: "button sync-now", textContent: syncing ? "syncing…" : "Sync now", disabled: syncing });
	syncButton.addEventListener("click", syncNow);
	if (sync.state === "key refused") {
		status.textContent = "The cloud refused this server's API key: make a new one on the cloud's account page and put it in .cloud-link.env.";
		status.classList.add("sync-warning");
	} else if (sync.state === "offline") status.textContent = "Offline: changes sync when the cloud can be reached.";
	else if (sync.username) status.textContent = `Synced with the cloud as ${sync.username}.`;
	else status.textContent = "Cloud sync is set up.";
	status.append(" ", syncButton);
	syncNotes.append(status);
	for (const notice of sync.notices) {
		const note = Object.assign(document.createElement("p"), { className: "sync-note sync-warning" });
		const link = Object.assign(document.createElement("a"), { href: `/d/${notice.copy}`, textContent: "open the copy" });
		const dismiss = Object.assign(document.createElement("button"), { type: "button", textContent: "dismiss" });
		dismiss.addEventListener("click", async () => {
			await fetch(`/api/sync/notices/${notice.id}/dismiss`, { method: "POST" });
			showSync();
		});
		// A conflict is in the Library, not a Document: its message names the copy beside the file, and there is nothing to open.
		note.append(`${notice.message} `, ...(notice.kind === "conflict" ? [] : [link, " "]), dismiss);
		syncNotes.append(note);
	}
}
// The cloud has no sync of its own (/api/sync is a Local server's), so only a Local server asks, and only
// while the tab is visible: every 30 s, and once more as the person comes back to it.
if (me?.mode !== "cloud") {
	showSync();
	let poll = null;
	const watch = () => {
		if (document.hidden) return void (poll !== null && (clearInterval(poll), (poll = null)));
		if (poll === null) {
			showSync();
			poll = setInterval(showSync, 30_000);
		}
	};
	document.addEventListener("visibilitychange", watch);
	if (!document.hidden) poll = setInterval(showSync, 30_000);
}

const grid = document.querySelector(".document-grid");
const sharedGrid = document.querySelector(".documents-shared");
const sharedTitle = document.querySelector(".documents-shared-title");
const form = document.querySelector(".documents-new");
const search = document.querySelector(".documents-search");
const sort = document.querySelector(".documents-sort select");
const empty = document.querySelector(".documents-empty");
const error = document.querySelector(".documents-error");

const open = (key) => (location.href = `/d/${encodeURIComponent(key)}`);

// A small, stable hash of a name, so its mosaic is the same on every visit.
const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

// A 4 × 4 mosaic of pastel squares, picked from the name's hash: soft hues, high lightness.
function mosaic(name) {
	let seed = hash(name);
	const next = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0), seed / 2 ** 32);
	const base = next() * 360;
	const cells = [];
	for (let y = 0; y < 4; y++)
		for (let x = 0; x < 4; x++) {
			const hue = (base + (next() - 0.5) * 140 + 360) % 360;
			cells.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="hsl(${hue.toFixed(0)} ${(45 + next() * 30).toFixed(0)}% ${(80 + next() * 10).toFixed(0)}%)"/>`);
		}
	const svg = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" shape-rendering="crispEdges">${cells.join("")}</svg>`, "image/svg+xml").documentElement;
	return document.importNode(svg, true);
}

// "3 hours ago", "yesterday"…, for a recent date; the day itself for an older one.
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
function ago(iso) {
	const seconds = (Date.parse(iso) - Date.now()) / 1000;
	for (const [unit, size] of [["minute", 60], ["hour", 3600], ["day", 86400]]) {
		const next = { minute: 3600, hour: 86400, day: 7 * 86400 }[unit];
		if (Math.abs(seconds) < next) return relative.format(Math.round(seconds / size), unit);
	}
	return day.format(new Date(iso));
}
const line = (text, title) => Object.assign(document.createElement("small"), { textContent: text, title });

// Calls `then` once, when `element` is within 300px of the screen.
const near = new IntersectionObserver(
	(seen) =>
		seen.forEach(({ isIntersecting, target }) => {
			if (!isIntersecting) return;
			near.unobserve(target);
			waiting.get(target)?.();
			waiting.delete(target);
		}),
	{ rootMargin: "300px" }
);
const waiting = new Map();
function nearScreen(element, then) {
	waiting.set(element, then);
	near.observe(element);
}

// One square: the preview image once it loads, a mosaic until then (or for good).
function card(entry) {
	const { id, name, created, updated } = entry;
	const key = id ?? name;
	const card = Object.assign(document.createElement("a"), { className: "document-card", href: `/d/${encodeURIComponent(key)}` });
	const picture = mosaic(key);
	// Asked for only where one exists, at a URL that names its time (the Worker lets a browser keep that for good),
	// and only once the card is near the screen (`loading="lazy"` does not work for an image that is not on the page
	// yet). The times arrive after the card is shown; null when they could not be had: then ask anyway.
	previewTimes.then((times) => {
		const made = times?.[key];
		if (times && made === undefined) return;
		const src = `/api/documents/${encodeURIComponent(key)}/preview${made === undefined ? "" : `?v=${made}`}`;
		const image = Object.assign(new Image(), { alt: "" });
		image.addEventListener("load", () => picture.replaceWith(image));
		nearScreen(card, () => (image.src = src));
	});
	const label = document.createElement("span");
	const title = Object.assign(document.createElement("strong"), { textContent: name });
	label.append(
		title,
		line(`[u] ${ago(updated)}`, `updated ${new Date(updated).toLocaleString()}`),
		line(`[c] ${ago(created)}`, `created ${new Date(created).toLocaleString()}`)
	);
	card.append(picture, label);
	const item = document.createElement("li");
	item.append(card);
	if (id && me?.mode === "cloud" && (!entry.role || entry.role === "edit")) {
		// Whoever may add people (the Owner, or someone with edit) gets the sharing dialog.
		const share = Object.assign(document.createElement("button"), { type: "button", className: "document-share", textContent: "share", title: "who has access" });
		share.addEventListener("click", () => shareDialog(id, entry.name));
		item.append(share);
	}
	if (id && !entry.role) {
		// Only a Document with an id has a label to rename, and only its Owner may.
		const rename = Object.assign(document.createElement("button"), { type: "button", className: "document-rename", textContent: "rename", title: "rename this Document" });
		rename.addEventListener("click", async () => {
			const next = prompt("Rename Document", entry.name)?.trim();
			if (!next || next === entry.name) return;
			const response = await fetch(`/api/documents/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: next }) });
			if (!response.ok) return void (error.textContent = await response.text());
			entry.name = title.textContent = next;
			show();
		});
		item.append(rename);
		if (me?.mode === "cloud") {
			// Only the Owner deletes: into the trash, restorable for 30 days.
			const trash = Object.assign(document.createElement("button"), { type: "button", className: "document-trash", textContent: "delete", title: "move to the trash" });
			trash.addEventListener("click", async () => {
				if (!confirm(`Move "${entry.name}" to the trash? You can restore it for 30 days.`)) return;
				const response = await fetch(`/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
				if (!response.ok) return void (error.textContent = await response.text());
				documents.splice(documents.indexOf(entry), 1);
				items.delete(entry);
				show();
				showTrash();
			});
			item.append(trash);
		}
	}
	return item;
}

// The list, loaded again after a sync: a failed list (a server error is plain text) says so on the page instead of throwing on parse.
const documents = [];
let shared = [];
const items = new Map();
let listError;
// The preview times of the latest ask: a card made now attaches its image when they arrive.
let previewTimes = firstAsk.previews;
async function loadDocuments({ listed, previews } = askDocuments()) {
	previewTimes = previews;
	listed = await listed;
	listError?.remove();
	if (!listed?.ok) {
		listError = Object.assign(document.createElement("p"), { className: "documents-error", textContent: `Could not list your Documents (${listed?.status ?? "offline"}): ${listed ? (await listed.text()).slice(0, 200) : "the server did not answer"}` });
		document.body.append(listError);
		return;
	}
	documents.splice(0, documents.length, ...(await listed.json()));
	items.clear();
	for (const entry of [...documents, ...shared]) items.set(entry, card(entry));
	show();
}
const orders = {
	updated: (a, b) => b.updated.localeCompare(a.updated),
	created: (a, b) => b.created.localeCompare(a.created),
	name: (a, b) => a.name.localeCompare(b.name),
};

// A Document with Branches shows them only on request: a chevron on its card opens a list beside the
// card (the card's own height, scrolling), each Branch a row linking to it, nested Branches indented.
const opened = new Set();
function branchRows(children, depth = 0) {
	return children.flatMap(({ entry, children }) => {
		const link = Object.assign(document.createElement("a"), { className: "document-branch", href: `/d/${encodeURIComponent(entry.id ?? entry.name)}` });
		link.style.setProperty("--depth", depth);
		link.append(Object.assign(document.createElement("strong"), { textContent: entry.name }), line(ago(entry.updated), `updated ${new Date(entry.updated).toLocaleString()}`));
		const row = document.createElement("li");
		row.append(link);
		return [row, ...branchRows(children, depth + 1)];
	});
}
function renderGroup({ entry, children }) {
	const item = items.get(entry);
	const key = entry.id ?? entry.name;
	item.querySelector(":scope > .document-branches")?.remove();
	item.querySelector(":scope > .document-branch-toggle")?.remove();
	const count = (groups) => groups.reduce((sum, group) => sum + 1 + count(group.children), 0);
	const open = children.length > 0 && opened.has(key);
	item.classList.toggle("has-branches", open);
	if (!children.length) return item;
	const toggle = Object.assign(document.createElement("button"), { type: "button", className: "document-branch-toggle", title: open ? "hide Branches" : "show Branches" });
	toggle.setAttribute("aria-expanded", String(open));
	toggle.append(String(count(children)), Object.assign(document.createElement("span"), { className: "document-branch-chevron" }));
	toggle.addEventListener("click", () => {
		if (opened.has(key)) opened.delete(key);
		else opened.add(key);
		renderGroup({ entry, children });
	});
	item.append(toggle);
	if (open) {
		const list = Object.assign(document.createElement("ul"), { className: "document-branches" });
		list.setAttribute("aria-label", `Branches of ${entry.name}`);
		list.append(...branchRows(children));
		item.append(list);
	}
	return item;
}

// Every word typed must appear in the name. Shared roots keep their newest-first order.
function show() {
	const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
	const matches = ({ name }) => words.every((word) => name.toLowerCase().includes(word));
	const shown = groupDocuments([...documents.filter(matches).sort(orders[sort.value]), ...shared.filter(matches)]);
	grid.replaceChildren(...shown.filter(({ entry }) => !entry.role).map(renderGroup));
	sharedGrid.replaceChildren(...shown.filter(({ entry }) => entry.role).map(renderGroup));
	sharedGrid.hidden = sharedTitle.hidden = sharedGrid.children.length === 0;
	empty.hidden = shown.length > 0;
}
try {
	if (localStorage.getItem("documents-sort") in orders) sort.value = localStorage.getItem("documents-sort");
} catch {}
sort.addEventListener("change", () => {
	try {
		localStorage.setItem("documents-sort", sort.value);
	} catch {}
	show();
});
search.addEventListener("input", show);
// Shared with me and the trash are asked for now too, not after my own Documents are drawn.
const sharedAsked = me?.mode === "cloud" ? fetch("/api/documents/shared").then((response) => (response.ok ? response.json() : [])).catch(() => []) : null;
showTrash();
await loadDocuments(firstAsk);

if (sharedAsked) {
	shared = await sharedAsked;
	for (const entry of shared) items.set(entry, card(entry));
	show();
}

// The trash (cloud): what I deleted in the last 30 days, each restorable.
async function showTrash() {
	if (me?.mode !== "cloud") return;
	const trashed = await fetch("/api/documents/trash", { cache: "no-store" }).then((response) => (response.ok ? response.json() : [])).catch(() => []);
	const list = document.querySelector(".documents-trash");
	list.replaceChildren(
		...trashed.map((entry) => {
			const restore = Object.assign(document.createElement("button"), { type: "button", textContent: "restore" });
			restore.addEventListener("click", async () => {
				const response = await fetch(`/api/documents/${encodeURIComponent(entry.id)}/restore`, { method: "POST" });
				if (!response.ok) return void (error.textContent = await response.text());
				location.reload();
			});
			const item = document.createElement("li");
			item.append(Object.assign(document.createElement("strong"), { textContent: entry.name }), line(`gone ${day.format(new Date(entry.expires))}`, `deleted ${new Date(entry.deleted).toLocaleString()}`), restore);
			return item;
		})
	);
	list.hidden = document.querySelector(".documents-trash-title").hidden = trashed.length === 0;
}

form.addEventListener("submit", async (event) => {
	event.preventDefault();
	const name = new FormData(form).get("name");
	const response = await fetch("/api/documents", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ name }),
	});
	if (!response.ok) return void (error.textContent = await response.text());
	// The Worker answers with { id }.
	const created = await response.json();
	open(typeof created === "string" ? created : created.id);
});
