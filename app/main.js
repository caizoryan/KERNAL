// The browser client: connects to the Document named in the URL (/d/<name>), evaluates it
// and shows it on a Board.

import h from "solid-js/h";
import { render } from "solid-js/web";
import { Show, createEffect, createSignal } from "solid-js";
import { createEvaluator } from "/core/evaluate.js";
import { loadComponents, withIcon } from "./components.js";
import { createVersionedComponents } from "./versioned-components.js";
import { withHeldComponents } from "/core/component-versions.js";
import { connect } from "./channel.js";
import { Board } from "./board.js";
import { Activity } from "./activity.js";
import { Presence } from "./presence.js";
import { UpdateOffers } from "./update-offers.js";
import { clock } from "./clock.js";
import { Transport } from "./transport.js";
import { inspectBrowser } from "./agent.js";

const name = decodeURIComponent(location.pathname.split("/")[2]);
// One viewer per tab: the id lives in sessionStorage, so a reload keeps it (and its view state).
const viewer =
	new URLSearchParams(location.search).get("headless") ?? sessionStorage.getItem("viewer") ?? `tab-${crypto.randomUUID().slice(0, 8)}`;
sessionStorage.setItem("viewer", viewer);

// Under the Worker, components are versions: `owner/name` keyed, each Document running the version it
// holds (ADR 0018). The Node server has no versions (404): components keep their bare names.
const versionLoader = createVersionedComponents({
	fetchJson: async (url) => {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`${url}: ${response.status}`);
		return response.json();
	},
	importModule: (url) => import(url),
	decorate: (module, url) => withIcon(module, new URL(url, location.origin)),
});
const offered = await versionLoader.latest().catch(() => null); // { "core/add": id } or null
const versioned = offered !== null;
const { components, failures } = versioned ? await versionLoader.load(offered) : await loadComponents();
// With accounts (the cloud) the server authors this tab's edits as its Account's username.
const username = await fetch("/api/account")
	.then((response) => (response.ok ? response.json() : null))
	.then((account) => (account?.mode === "cloud" ? account.username : null))
	.catch(() => null);
const channel = connect(name, viewer, username);
const { document, recent, connected, transact, preview, undo, redo, snapshot, view, setView } = channel;
addEventListener("resize", () => {
	if (view() !== undefined) setView({ ...view(), viewport: { width: innerWidth, height: innerHeight } });
});

addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey)) return;
	const key = event.key.toLowerCase();
	if (key === "s") {
		event.preventDefault();
		snapshot();
	} else if (key === "z" && !isTextField(event.target)) {
		// Text fields keep their own undo while focused; elsewhere ⌘Z / ⇧⌘Z go to the Log.
		event.preventDefault();
		event.shiftKey ? redo() : undo();
	}
});

// A node placed by owner/name makes the Document hold that component's newest version, in the same Transaction.
const place = versioned
	? (transactionName, operations, options) => transact(transactionName, withHeldComponents(document(), { operations }, offered).operations, options)
	: transact;

const isTextField = (element) => element.matches?.("input, textarea, [contenteditable]");

render(() => {
	const [results, setResults] = createSignal({});
	const evaluator = createEvaluator(components, { failures, onResults: setResults });
	const [generation, setGeneration] = createSignal(1);
	let reloading = null;
	// Versioned (Worker): `components` holds, for each owner/name, the version the Document holds,
	// else the newest on offer (so it can be added). Loaded by version URL, so nothing is re-imported
	// unless the Document swaps or updates a version.
	const [versionsReady, setVersionsReady] = createSignal(!versioned);
	let loadedIds = { ...offered };
	let syncing = Promise.resolve();
	const syncVersions = () =>
		(syncing = syncing.then(async () => {
			const wanted = { ...offered, ...document()?.components };
			const changed = Object.fromEntries(Object.entries(wanted).filter(([name, id]) => loadedIds[name] !== id));
			if (Object.keys(changed).length > 0) {
				const loaded = await versionLoader.load(changed);
				preview(null);
				for (const name of Object.keys(changed)) {
					delete components[name];
					delete failures[name];
				}
				Object.assign(components, loaded.components);
				Object.assign(failures, loaded.failures);
				loadedIds = { ...loadedIds, ...changed };
				evaluator.reload(components, failures);
				setGeneration((value) => value + 1);
			}
			if (document()) setVersionsReady(true); // not before the Document is here: its held versions are what it runs
		}));
	const reload = () =>
		(reloading ??= (async () => {
			if (versioned) {
				Object.assign(offered, await versionLoader.latest());
				await syncVersions();
				return { components: Object.keys(components), failures: { ...failures } };
			}
			const loaded = await loadComponents(`${Date.now()}-${crypto.randomUUID()}`);
			preview(null);
			for (const key of Object.keys(components)) delete components[key];
			Object.assign(components, loaded.components);
			evaluator.reload(components, loaded.failures);
			setGeneration((value) => value + 1);
			await Promise.resolve();
			return { components: Object.keys(components), failures: loaded.failures };
		})().finally(() => {
			reloading = null;
		}));
	channel.onRequest(inspectBrowser({ channel, components, results, reload }));
	// Only the managed headless client exposes the view setter used for restoring a viewer's view.
	if (new URLSearchParams(location.search).has("headless")) window.__publisherSetView = setView;
	if (versioned) createEffect(() => (document()?.components, syncVersions()));
	createEffect(() => document() && versionsReady() && evaluator.update(document()));
	createEffect(() => evaluator.setTime(clock.time()));
	const ready = () => document() && view() !== undefined && versionsReady();
	createEffect(() => {
		window.__publisherReady = Boolean(ready());
	});
	return h(Show, { when: () => (ready() ? generation() : 0), keyed: true }, () => [
		Board({ document, components, results, transact: place, preview, view, setView, undo, redo, people: channel.people, username }),
		Presence({ people: channel.people, username }),
		versioned ? UpdateOffers({ documentId: name }) : null,
		Activity({ recent, connected, author: viewer, username }),
		Transport(),
	]);
}, globalThis.document.body);
